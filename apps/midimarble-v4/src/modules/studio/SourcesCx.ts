import { createState } from 'feature-state';
import { host, type THostPickedFile } from '@/environment';
import { createEstimate, moveSongCommands, type TEstimate } from '@/modules/building';
import { computePeaks, createImportCommands, IMPORT_RELEASE_LEAD, decodeAudioFile, detectOnsets, instruments, missingRecordings, mixToMono, parseMidiFile, parseSplitProgress, parseSplitResult, marbleNamesFromTracks, proposeMarbles, splitDoneNotice, splitFailureKind, splitFraction, splitPartDefaults, splitPartMarbles, type TMidiFile, type TMidiNote, type TProposeMarblesOptions } from '@/modules/music';
import { createId, earliestSongStart, formatTime, shownSongs, type TProject, type TSong, toSongKey } from '@/modules/project';
import type { TRecordingImport, TSplitState } from './recording-import';
import { deleteSongCommands, deleteSongNotice, deleteSongQuestion } from './song-layer';
import type { StudioCx } from './StudioCx';

// A song's first note lands here, so the marble that plays it is released at 0: the film's first frame is 0 on the timeline
const IMPORT_START = IMPORT_RELEASE_LEAD;
// What stays of a recording dragged before 0, so its clip can still be taken hold of
const KEPT_OF_RECORDING = 1;
// How often a missing recording is looked for again, so one put back counts without a restart
export const RECORDING_RECHECK_MS = 2000;
// How often a running split is asked how far it is
const SPLIT_POLL_MS = 250;

/** Owns MIDI and audio import and the derived analysis of audio sources: waveform peaks and onsets */
export class SourcesCx {
	readonly $midiImport = createState<TMidiImport | null>(null);
	/** The import sheet of a recording, with Split into Parts */
	readonly $recordingImport = createState<TRecordingImport | null>(null);
	readonly $analysis = createState<Record<string, TSourceAnalysis>>({});
	/** IDs of the open project's songs whose recording doesn't load, which `$problems` names */
	readonly $missingRecordings = createState<readonly string[]>([]);
	private readonly loading = new Set<string>();
	private recordingCheck = 0;
	private recordingTimer: ReturnType<typeof setTimeout> | undefined;
	private splitTimer: ReturnType<typeof setTimeout> | undefined;
	private splitEstimate: TEstimate | null = null;
	/** Who waits for the running split to end: an agent's import */
	private splitWaiters: ((state: TSplitState) => void)[] = [];

	constructor(private readonly studio: StudioCx) {}

	// MARK: - MIDI

	async pickMidi(replaces?: string): Promise<void> {
		const file = await host.chooseSourceFile('midi');
		if (file != null) await this.openMidi(file, replaces);
	}

	/** Opens the import sheet for a new song, or for the file of a song being replaced */
	async openMidi(file: THostPickedFile, replaces?: string): Promise<void> {
		const url = host.pickedFileUrl(file);
		if (url == null) return;
		const [isBytesOk, bytesErr, bytes] = await host.readFile(url);
		if (!isBytesOk) {
			this.studio.notifyFailed(`${file.name} couldn't be read. Choose the file again.`, bytesErr);
			return;
		}
		const [isMidiOk, midiErr, midi] = parseMidiFile(bytes, file.name);
		if (!isMidiOk) {
			this.studio.notify(midiErr.message, 'error');
			return;
		}
		this.$midiImport.set({
			file,
			midi,
			start: replaces == null ? this.nextStart() : IMPORT_START,
			...(replaces != null ? { replaces } : {}),
			...importDefaults(midi)
		});
	}

	updateMidiImport(patch: Partial<Pick<TMidiImport, 'trackIds' | 'options'>>): void {
		const current = this.$midiImport.get();
		if (current != null) this.$midiImport.set({ ...current, ...patch });
	}

	/** The instruments checked on the import sheet: each has a marble of its own, so a second marble is one check */
	chooseMidiTracks(trackIds: string[]): void {
		const current = this.$midiImport.get();
		if (current != null) this.updateMidiImport({ trackIds, options: { ...current.options, maxMarbles: Math.max(1, trackIds.length) } });
	}

	cancelMidiImport(): void {
		this.$midiImport.set(null);
	}

	async confirmMidiImport(): Promise<void> {
		const pending = this.$midiImport.get();
		const opened = this.studio.project;
		const packagePath = this.studio.$path.get();
		if (pending == null || opened == null || packagePath == null) return;
		const preview = previewMidiImport(pending);
		const [isImportedOk, importedErr, relativePath] = await host.importSource(packagePath, pending.file);
		if (!isImportedOk) {
			this.studio.notifyFailed(`${pending.file.name} couldn't be copied into the project. Check there's room on the disk, then import it again.`, importedErr);
			return;
		}
		// The copy took a while: the song goes to the project as it is now, and only if it's still the one copied into
		const project = this.stillOpen(opened.id, packagePath, pending.file.name);
		if (project == null) return;
		const replaced = project.songs.filter((item) => item.id === pending.replaces);
		const source: TSong = {
			id: createId('song'),
			kind: 'midi',
			path: relativePath,
			name: pending.file.name,
			start: preview.offset,
			...carriedOver(replaced),
			backingSound: backingSound(pending.midi),
			// The time signature is not parsed; most MIDI files are in four
			...(pending.midi.tempo != null ? { tempo: { bpm: pending.midi.tempo, beatsPerBar: 4 } } : {})
		};
		const firstTrack = pending.midi.tracks.find((track) => pending.trackIds.includes(track.id));
		const applied = this.studio.execute([
			...replaced.map((item) => ({ type: 'removeSong' as const, songId: item.id })),
			...createImportCommands(project, {
				marbles: preview.marbles,
				names: preview.names,
				backing: preview.backing,
				source,
				keepsBacking: shownSongs(project).some((item) => item.id !== pending.replaces),
				instrument: firstTrack == null ? undefined : suggestInstrument(firstTrack.program)
			})
		]);
		if (!applied) return;
		this.$midiImport.set(null);
		this.studio.$fitFirstHits.set(true);
		// The sheet said what it imports and the wall shows it, so no notice repeats it; only a song added beside another
		// starts where it can't be seen, at the playhead
		if (shownSongs(project).length > 0 && pending.replaces == null && this.studio.$playhead.get() > 0) this.studio.notify(`The song starts at the playhead, ${formatTime(this.studio.$playhead.get())}.`);
	}

	// MARK: - Recording import and Split into Parts

	/** Opens the import sheet for a new recording, where Split into Parts is offered */
	openRecording(file: THostPickedFile): void {
		this.cancelRecordingImport();
		this.$recordingImport.set({ file, split: { status: 'idle' }, chosen: [] });
	}

	/**
	 * Splits the sheet's recording into parts in the host's split helper, downloading the splitter on first use. Answers
	 * once it is done, has failed or was stopped. Film's background render holds meanwhile, as for any heavy work.
	 */
	async splitRecording(): Promise<TSplitState> {
		const pending = this.$recordingImport.get();
		const packagePath = this.studio.$path.get();
		if (pending == null || packagePath == null) return { status: 'idle' };
		if (pending.split.status === 'running' || pending.split.status === 'done') return this.waitForSplit(pending.split);
		const [isStartedOk, startedErr, jobId] = await host.startSplit(packagePath, pending.file.path);
		if (!isStartedOk) return this.endSplit(pending.file.path, { status: 'failed', kind: 'start', details: startedErr.message });
		this.splitEstimate = createEstimate();
		this.updateRecordingImport(pending.file.path, { split: { status: 'running', jobId, startedAt: Date.now(), progress: null, left: '' } });
		const ended = new Promise<TSplitState>((resolve) => this.splitWaiters.push(resolve));
		void this.pollSplit(pending.file.path, jobId);
		return ended;
	}

	/** Stop: the helper ends at once and the sheet is as before the split */
	stopSplit(): void {
		const pending = this.$recordingImport.get();
		if (pending?.split.status !== 'running') return;
		void host.stopSplit(pending.split.jobId);
		this.endSplit(pending.file.path, { status: 'idle' });
	}

	/** The parts that each get a marble */
	chooseParts(ids: string[]): void {
		const pending = this.$recordingImport.get();
		if (pending != null) this.updateRecordingImport(pending.file.path, { chosen: ids });
	}

	cancelRecordingImport(): void {
		this.stopSplit();
		this.$recordingImport.set(null);
	}

	/**
	 * Import: the recording as a song, and each chosen part as a marble whose notes are the part's strikes, tied to the
	 * recording as suggested notes are; the recording plays the music. Without a split, or with no part chosen, the song alone.
	 */
	async confirmRecordingImport(): Promise<void> {
		const pending = this.$recordingImport.get();
		if (pending == null || pending.split.status === 'running') return;
		const split = pending.split.status === 'done' ? pending.split.result : null;
		if (split == null || pending.chosen.length === 0) {
			this.$recordingImport.set(null);
			await this.importAudio(pending.file);
			return;
		}
		const before = this.studio.project;
		const packagePath = this.studio.$path.get();
		if (before == null || packagePath == null) return;
		const [isImportedOk, importedErr, relativePath] = await host.importSource(packagePath, pending.file);
		if (!isImportedOk) {
			this.studio.notifyFailed(`${pending.file.name} couldn't be copied into the project. Check there's room on the disk, then import it again.`, importedErr);
			return;
		}
		if (this.stillOpen(before.id, packagePath, pending.file.name) == null) return;
		const opened: TSong = { id: createId('song'), kind: 'audio', path: relativePath, name: pending.file.name, start: 0, backing: [] };
		if ((await this.analyze(opened)) == null) return;
		const project = this.stillOpen(before.id, packagePath, pending.file.name);
		if (project == null) return;
		const chosenNotes = split.parts.filter((part) => pending.chosen.includes(part.id)).flatMap((part) => part.notes);
		const firstBeat = chosenNotes.reduce((min, note) => Math.min(min, note.time), Number.POSITIVE_INFINITY);
		const source: TSong = { ...opened, start: this.nextStart(Number.isFinite(firstBeat) ? firstBeat : undefined) };
		const { marbles, names } = splitPartMarbles(split.parts, pending.chosen, source.start);
		const applied = this.studio.execute(createImportCommands(project, { marbles, names, source, keepsBacking: shownSongs(project).length > 0, asBeats: true }));
		if (!applied) return;
		this.$recordingImport.set(null);
		this.studio.$fitFirstHits.set(true);
		if (shownSongs(project).length > 0 && this.studio.$playhead.get() > 0) this.studio.notify(`The song starts at the playhead, ${formatTime(source.start)}.`);
	}

	private async pollSplit(filePath: string, jobId: string): Promise<void> {
		const pending = this.$recordingImport.get();
		if (pending?.file.path !== filePath || pending.split.status !== 'running' || pending.split.jobId !== jobId) return;
		// Heavy work: Film's background render holds until the split is done
		this.studio.film.live.pauseForWork();
		const [isPollOk, pollErr, poll] = await host.pollSplit(jobId);
		if (!isPollOk) {
			this.endSplit(filePath, { status: 'failed', kind: 'split', details: pollErr.message });
			return;
		}
		if (poll.resultJson != null) {
			const [isResultOk, resultErr, result] = parseSplitResult(poll.resultJson);
			if (!isResultOk) {
				this.endSplit(filePath, { status: 'failed', kind: 'split', details: resultErr.message });
				return;
			}
			this.updateRecordingImport(filePath, { chosen: splitPartDefaults(result.parts) });
			this.endSplit(filePath, { status: 'done', result, folder: poll.folder });
			this.studio.notify(splitDoneNotice(result));
			return;
		}
		if (poll.errorJson != null) {
			const error = parseObject(poll.errorJson);
			const kind = splitFailureKind(typeof error['kind'] === 'string' ? error['kind'] : 'split');
			this.endSplit(filePath, kind === 'stopped' ? { status: 'idle' } : { status: 'failed', kind, details: typeof error['message'] === 'string' ? error['message'] : '' });
			return;
		}
		const current = this.$recordingImport.get();
		if (current?.split.status !== 'running' || current.split.jobId !== jobId) return;
		const progress = poll.progressJson != null ? parseSplitProgress(poll.progressJson) : current.split.progress;
		const isSplitting = progress != null && progress.phase !== 'download';
		// Time left counts from when splitting began, so a download doesn't make it guess
		const startedAt = isSplitting && current.split.progress?.phase === 'download' ? Date.now() : current.split.startedAt;
		const left = isSplitting ? (this.splitEstimate?.update(Date.now() - startedAt, splitFraction(progress), progress.done, progress.total) ?? '') : '';
		this.updateRecordingImport(filePath, { split: { ...current.split, progress, left, startedAt } });
		this.splitTimer = setTimeout(() => void this.pollSplit(filePath, jobId), SPLIT_POLL_MS);
	}

	/** The split as it ended, said to whoever waits for it */
	private endSplit(filePath: string, state: TSplitState): TSplitState {
		clearTimeout(this.splitTimer);
		this.splitEstimate = null;
		this.updateRecordingImport(filePath, { split: state });
		const waiters = this.splitWaiters;
		this.splitWaiters = [];
		for (const resolve of waiters) resolve(state);
		return state;
	}

	private waitForSplit(state: TSplitState): Promise<TSplitState> {
		if (state.status !== 'running') return Promise.resolve(state);
		return new Promise((resolve) => this.splitWaiters.push(resolve));
	}

	private updateRecordingImport(filePath: string, patch: Partial<Omit<TRecordingImport, 'file'>>): void {
		const current = this.$recordingImport.get();
		if (current?.file.path === filePath) this.$recordingImport.set({ ...current, ...patch });
	}

	// MARK: - Audio

	async pickAudio(replaces?: string): Promise<void> {
		const file = await host.chooseSourceFile('audio');
		if (file != null) await this.importAudio(file, replaces);
	}

	/** Adds a recording as a new song. Replacing one keeps its ID and start, so the hits tied to it stay tied. */
	async importAudio(file: THostPickedFile, replaces?: string): Promise<void> {
		const before = this.studio.project;
		const packagePath = this.studio.$path.get();
		if (before == null || packagePath == null) return;
		const [isImportedOk, importedErr, relativePath] = await host.importSource(packagePath, file);
		if (!isImportedOk) {
			this.studio.notifyFailed(`${file.name} couldn't be copied into the project. Check there's room on the disk, then import it again.`, importedErr);
			return;
		}
		const copied = this.stillOpen(before.id, packagePath, file.name);
		if (copied == null) return;
		const replaced = copied.songs.find((item) => item.id === replaces);
		const opened: TSong = {
			id: replaced?.id ?? createId('song'),
			kind: 'audio',
			path: relativePath,
			name: file.name,
			start: replaced?.start ?? 0,
			...carriedOver(replaced == null ? [] : [replaced])
		};
		const analysis = await this.analyze(opened);
		if (analysis == null) return;
		// Listening took a while too: the length it sets is the project's as it is now
		const project = this.stillOpen(before.id, packagePath, file.name);
		if (project == null) return;
		const source = replaced != null ? opened : { ...opened, start: this.nextStart(analysis.onsets[0]) };
		this.studio.execute([
			{ type: 'addSong', song: source },
			{ type: 'updateProject', patch: { length: Math.max(project.length, Math.ceil(source.start + analysis.duration)) } }
		]);
		const lands = shownSongs(project).length > 0 && replaced == null && this.studio.$playhead.get() > 0 ? ` It starts at the playhead, ${formatTime(source.start)}.` : '';
		this.studio.notify(`${analysis.onsets.length} possible notes found. Add them from a marble's row menu or tap along.${lands}`);
	}

	/** The open project while it's still the one at `packagePath` a file was copied into; null, and said, once it isn't */
	private stillOpen(projectId: string, packagePath: string, fileName: string): TProject | null {
		const project = this.studio.project;
		if (project != null && project.id === projectId && this.studio.$path.get() === packagePath) return project;
		this.studio.notify(`${fileName} wasn't added, as another project opened or this one moved meanwhile. Import it again.`, 'error');
		return null;
	}

	// MARK: - Song

	/** Picks a new file of the same kind for a song; the import then replaces it */
	async replaceSong(song: TSong): Promise<void> {
		if (song.kind === 'audio') await this.pickAudio(song.id);
		else await this.pickMidi(song.id);
	}

	/**
	 * Deletes a Song layer: its file and Backing go as one undo step, the marbles keep their hits. Asks first only when
	 * Backing notes would be lost; the notice offers Undo.
	 */
	async deleteSong(songId: string): Promise<boolean> {
		const song = this.studio.project?.songs.find((item) => item.id === songId);
		if (song == null) return false;
		const question = deleteSongQuestion(song);
		if (question != null && !(await this.studio.confirm({ question, detail: 'The marbles keep their notes.', action: 'Delete' }))) return false;
		// The project may have changed while the alert was open
		const current = this.studio.project;
		const still = current?.songs.find((item) => item.id === songId);
		if (current == null || still == null) return false;
		const message = deleteSongNotice(still);
		if (!this.studio.execute(deleteSongCommands(current, songId))) return false;
		this.studio.$selection.set(this.studio.$selection.get().filter((key) => key !== toSongKey(songId)));
		this.studio.notifyEdit(message);
		return true;
	}

	/** The length stays with a move, so hits it took past the film's end say so, with what brings them back */
	private sayHitsPastEnd(): void {
		const project = this.studio.project;
		if (project == null) return;
		const past = project.marbles.flatMap((marble) => marble.hits).filter((hit) => hit.time > project.length).length;
		if (past === 0) return;
		const words = past === 1 ? '1 note now falls' : `${past} notes now fall`;
		this.studio.notifyEdit(`${words} after the film's end at ${formatTime(project.length)}.`, [{ label: 'Fit to Song', title: 'End the film just after the song', run: () => void this.studio.fitToSong() }], { isUndoFirst: true });
	}

	/**
	 * Where a new song starts: at the playhead beside other songs, like Logic. The first one starts so its first note lands
	 * at `IMPORT_START`; a recording at 0, later only by what its first beat, `firstBeat` into the file, needs for a marble to reach it.
	 */
	private nextStart(firstBeat?: number): number {
		const project = this.studio.project;
		const playhead = this.studio.$playhead.get();
		if (project != null && shownSongs(project).length > 0 && playhead > 0) return Math.round(playhead * 1000) / 1000;
		return firstBeat == null ? IMPORT_START : Math.max(0, Math.round((IMPORT_START - firstBeat) * 1000) / 1000);
	}

	/** The earliest this song can start, keeping a piece of a recording on the timeline */
	earliestStart(songId: string): number {
		const project = this.studio.project;
		const song = project?.songs.find((item) => item.id === songId);
		if (project == null || song == null) return 0;
		const duration = this.$analysis.get()[songId]?.duration;
		return Math.max(earliestSongStart(project, songId), Math.min(song.start, duration != null ? KEPT_OF_RECORDING - duration : 0));
	}

	/** Moves a song and everything tied to it as one undo step, no earlier than it can go */
	moveSong(songId: string, start: number): boolean {
		const project = this.studio.project;
		const song = project?.songs.find((item) => item.id === songId);
		if (project == null || song == null) return false;
		const to = Math.round(Math.max(this.earliestStart(songId), start) * 10000) / 10000;
		if (to === song.start || !this.studio.execute(moveSongCommands(project, this.studio.simulation.$result.get(), songId, to))) return false;
		this.sayHitsPastEnd();
		return true;
	}

	/** Loads waveform and onsets for audio sources of a reopened project */
	ensureAnalysis(project: TProject): void {
		for (const source of project.songs) {
			if (source.kind !== 'audio' || source.path == null) continue;
			if (this.$analysis.get()[source.id] != null || this.loading.has(source.id)) continue;
			void this.analyze(source);
		}
	}

	/** Finds which recordings don't load, and goes on looking while any is missing. One that comes back gets its waveform */
	async checkRecordings(): Promise<void> {
		const run = ++this.recordingCheck;
		clearTimeout(this.recordingTimer);
		const project = this.studio.project;
		const missing = project != null ? (await missingRecordings(project, this.studio.resolveSourceUrl)).map((song) => song.id) : [];
		if (run !== this.recordingCheck) return;
		const before = this.$missingRecordings.get();
		if (missing.length !== before.length || missing.some((id) => !before.includes(id))) this.$missingRecordings.set(missing);
		for (const song of project?.songs ?? []) if (before.includes(song.id) && !missing.includes(song.id) && this.$analysis.get()[song.id] == null) void this.analyze(song);
		if (missing.length > 0) this.recordingTimer = setTimeout(() => void this.checkRecordings(), RECORDING_RECHECK_MS);
	}

	/** Ends the looking when the window goes */
	stopCheckingRecordings(): void {
		this.recordingCheck++;
		clearTimeout(this.recordingTimer);
	}

	private async analyze(source: TSong): Promise<TSourceAnalysis | null> {
		const url = this.studio.resolveSourceUrl(source);
		if (url == null) return null;
		this.loading.add(source.id);
		try {
			const [isBytesOk, bytesErr, bytes] = await host.readFile(url);
			if (!isBytesOk) {
				this.studio.notifyFailed(`${source.name} couldn't be read. Put the file back, or click the file in the Song's inspector to choose another.`, bytesErr);
				return null;
			}
			const decoded = await decodeAudioFile(bytes);
			const mono = mixToMono(decoded.channels);
			const analysis: TSourceAnalysis = {
				duration: decoded.duration,
				bucketSeconds: 0.01,
				peaks: computePeaks(mono, decoded.sampleRate, 0.01),
				onsets: detectOnsets(mono, decoded.sampleRate)
			};
			this.$analysis.set({ ...this.$analysis.get(), [source.id]: analysis });
			return analysis;
		} catch (error) {
			this.studio.notifyFailed(`${source.name} isn't a recording MidiMarble can play. Click the file in the Song's inspector and pick a .wav, .mp3 or .m4a file.`, error);
			return null;
		} finally {
			this.loading.delete(source.id);
		}
	}
}

export interface TMidiImport {
	file: THostPickedFile;
	midi: TMidiFile;
	// Timeline time of the song's first note
	start?: number;
	// The song this file takes the place of
	replaces?: string;
	trackIds: string[];
	options: TProposeMarblesOptions;
}

export interface TSourceAnalysis {
	duration: number;
	bucketSeconds: number;
	peaks: Float32Array;
	// Source-relative seconds
	onsets: number[];
}

/** What a new file takes over from the songs it replaces, which outlives their files: Backing, its sound and the tempo */
function carriedOver(replaced: readonly TSong[]): Pick<TSong, 'backing' | 'backingSound' | 'tempo'> {
	const backingSound = replaced.find((song) => song.backingSound != null)?.backingSound;
	const tempo = replaced.find((song) => song.tempo != null)?.tempo;
	return { backing: replaced.flatMap((song) => song.backing), ...(backingSound != null ? { backingSound } : {}), ...(tempo != null ? { tempo } : {}) };
}

/**
 * What the import sheet opens with, and what an agent's `file.importMidi` takes: one marble for the melody, the melodic track
 * whose notes sit highest, and every other note as Backing. Checking another instrument gives it a marble of its own
 */
export function importDefaults(midi: TMidiFile): Pick<TMidiImport, 'trackIds' | 'options'> {
	const melodic = midi.tracks.filter((track) => !track.isDrums && track.notes.length > 0);
	const pitch = (track: TMidiFile['tracks'][number]): number => track.notes.reduce((sum, note) => sum + note.pitch, 0) / track.notes.length;
	const melody = melodic.reduce<TMidiFile['tracks'][number] | null>((best, track) => (best == null || pitch(track) > pitch(best) ? track : best), null) ?? midi.tracks[0];
	return { trackIds: melody != null ? [melody.id] : [], options: { strategy: 'split', maxMarbles: 1 } };
}

/**
 * What an import makes with the current settings: notes of the chosen tracks spread over marbles, and Backing for
 * the notes no marble can play and for the other melodic tracks. Drum tracks are left out, as the instrument bank
 * has no drums. Every note moves by the same offset, so the first note of the song starts at its start.
 */
export function previewMidiImport(pending: TMidiImport): TMidiImportPreview {
	const melodic = pending.midi.tracks.filter((track) => pending.trackIds.includes(track.id) || !track.isDrums);
	const first = melodic.flatMap((track) => track.notes).reduce((min, note) => Math.min(min, note.time), Number.POSITIVE_INFINITY);
	const start = pending.start ?? IMPORT_START;
	const offset = Number.isFinite(first) ? start - first : start;
	const shift = (notes: TMidiNote[]): TMidiNote[] => notes.map((note) => ({ ...note, time: note.time + offset }));
	const chosen = melodic.filter((track) => pending.trackIds.includes(track.id));
	const others = melodic.filter((track) => !pending.trackIds.includes(track.id));
	const shifted = chosen.map((track) => ({ ...track, notes: shift(track.notes) }));
	const proposal = proposeMarbles(shifted.flatMap((track) => track.notes), pending.options);
	const backing = [...proposal.backing.map((item) => item.note), ...shift(others.flatMap((track) => track.notes))].sort((a, b) => a.time - b.time || b.pitch - a.pitch);
	return { marbles: proposal.marbles, names: marbleNamesFromTracks(proposal.marbles, shifted), backing, offset };
}

export interface TMidiImportPreview {
	marbles: TMidiNote[][];
	// What the file calls each marble; null keeps "Marble 1"
	names: (string | null)[];
	backing: TMidiNote[];
	// Seconds added to every note time of the file
	offset: number;
}

function parseObject(json: string): Record<string, unknown> {
	try {
		const parsed: unknown = JSON.parse(json);
		return typeof parsed === 'object' && parsed != null ? (parsed as Record<string, unknown>) : {};
	} catch {
		return {};
	}
}

/** The song's first melodic MIDI program when the instrument bank has it, otherwise piano */
function backingSound(midi: TMidiFile): number {
	const program = midi.tracks.find((track) => !track.isDrums)?.program;
	return instruments.some((instrument) => instrument.program === program) && program != null ? program : 0;
}

// Pitched percussion suits marble strikes; other instruments keep their own sound
function suggestInstrument(program: number): number {
	return program >= 8 && program <= 15 ? program : 9;
}
