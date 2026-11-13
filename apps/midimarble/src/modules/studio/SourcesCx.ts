import { createState } from 'feature-state';
import { host, type THostPickedFile } from '@/environment';
import { createEstimate, moveSongCommands, trimSongCommands, type TEstimate } from '@/modules/building';
import {
	canSplitSong,
	computePeaks,
	createImportCommands,
	IMPORT_RELEASE_LEAD,
	decodeAudioFile,
	lastHitTime,
	notesPastEnd,
	detectOnsets,
	hasParts,
	instruments,
	missingRecordings,
	mixToMono,
	parseMidiFile,
	parseSplitProgress,
	parseSplitResult,
	marbleNamesFromTracks,
	partNoteKeys,
	proposeMarbles,
	removePartsCommands,
	removePartsNotice,
	splitBarFraction,
	splitDoneNotice,
	splitFailureKind,
	splitFailureWords,
	splitFraction,
	splitProgressWords,
	splitSongCommands,
	type TMidiFile,
	type TMidiNote,
	type TProposeMarblesOptions,
	type TSplitFailure,
	type TSplitProgress,
	type TSplitResult
} from '@/modules/music';
import { createId, earliestSongStart, formatTime, notesOutsideSong, shownSongs, type TProject, type TSong, type TSongPart, toHitKey, toSongKey } from '@/modules/project';
import { deleteHitCommands, handPartNotes } from '@/modules/track';
import { deleteSongCommands, deleteSongNotice, deleteSongQuestion } from './song-layer';
import type { StudioCx, TNoticeAction } from './StudioCx';
import { $expandedSongs } from './timeline/timeline-state';

// A song's first note lands here, so the marble that plays it is released at 0: the film's first frame is 0 on the timeline
const IMPORT_START = IMPORT_RELEASE_LEAD;
// What stays of a recording dragged before 0, so its clip can still be taken hold of
const KEPT_OF_RECORDING = 1;
/** The fix a song's Outside the Song tip offers */
export const REMOVE_OUTSIDE_LABEL = 'Remove Notes Outside the Song';
// How often a missing recording is looked for again, so one put back counts without a restart
export const RECORDING_RECHECK_MS = 2000;
// How often a running split is asked how far it is
const SPLIT_POLL_MS = 250;
// Seconds of sound per waveform bar
const PEAK_SECONDS = 0.01;

/**
 * Owns MIDI and audio import, Split into Parts on a recording, and the derived analysis of audio sources: waveform peaks
 * and onsets
 */
export class SourcesCx {
	readonly $midiImport = createState<TMidiImport | null>(null);
	readonly $analysis = createState<Record<string, TSourceAnalysis>>({});
	/** Waveforms of split parts, by their file, loaded while their lanes show */
	readonly $partPeaks = createState<Record<string, TSourceAnalysis>>({});
	/** The song being split into parts; one at a time */
	readonly $split = createState<TRunningSplit | null>(null);
	/** IDs of the open project's songs whose recording doesn't load, which `$problems` names */
	readonly $missingRecordings = createState<readonly string[]>([]);
	private readonly loading = new Set<string>();
	private recordingCheck = 0;
	private recordingTimer: ReturnType<typeof setTimeout> | undefined;
	private splitTimer: ReturnType<typeof setTimeout> | undefined;
	private splitEstimate: TEstimate | null = null;
	/** Who waits for the running split to end, such as an agent's call */
	private splitWaiters: ((outcome: TSplitOutcome) => void)[] = [];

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
		// starts where it can't be seen, at the playhead, and notes past the film's end, which stays the person's, are said
		if (this.sayHitsPastEnd()) return;
		if (shownSongs(project).length > 0 && pending.replaces == null && this.studio.$playhead.get() > 0) this.studio.notify(`The song starts at the playhead, ${formatTime(this.studio.$playhead.get())}.`);
	}

	// MARK: - Split into Parts

	/**
	 * Split into Parts on a recording, like Logic's Stem Splitter on a region: the helper splits it on this Mac, downloading
	 * the splitter the first time, while a notice says how far it is with Stop. Done, the song gains its parts and their
	 * notes in its Backing as one undo step, and expands to show them. One song at a time; Film's background render holds
	 * meanwhile, as for any heavy work. Answers once it is done, has failed or was stopped.
	 */
	async splitSong(songId: string): Promise<TSplitOutcome> {
		const project = this.studio.project;
		const packagePath = this.studio.$path.get();
		const song = project?.songs.find((item) => item.id === songId);
		if (project == null || packagePath == null || song?.path == null) return { status: 'failed', kind: 'start', details: 'Split into Parts needs a recording in the project.' };
		if (!canSplitSong(song)) return { status: 'failed', kind: 'start', details: hasParts(song) ? `${song.name} is split into parts already.` : `${song.name} is a MIDI file, whose tracks are its parts already.` };
		const running = this.$split.get();
		if (running != null) return { status: 'failed', kind: 'start', details: `${running.songName} is being split. Stop it first, or wait until it's done.` };
		const noticeId = this.studio.notify(splitProgressWords(null, ''), 'info', { progress: 0, actions: [{ label: 'Stop', title: 'Stop splitting; the song stays as it is', run: () => this.stopSplit() }] });
		const [isStartedOk, startedErr, jobId] = await host.startSplit(packagePath, `${packagePath}/${song.path}`);
		if (!isStartedOk) {
			this.studio.dismissNotice(noticeId);
			const details = startedErr.message;
			this.studio.notify(splitFailureWords('start', song.name, details), 'error', { actions: [this.tryAgain(songId)] });
			return { status: 'failed', kind: 'start', details };
		}
		this.splitEstimate = createEstimate();
		this.$split.set({ songId, songName: song.name, projectId: project.id, packagePath, jobId, noticeId, startedAt: Date.now(), progress: null });
		const ended = new Promise<TSplitOutcome>((resolve) => this.splitWaiters.push(resolve));
		void this.pollSplit(jobId);
		return ended;
	}

	/** Stop: the helper ends at once and the song stays as it was */
	stopSplit(): void {
		const running = this.$split.get();
		if (running == null) return;
		void host.stopSplit(running.jobId);
		this.studio.dismissNotice(running.noticeId);
		this.endSplit({ status: 'stopped' });
	}

	/** Whether a split is running, for `songId` when given */
	isSplitting(songId?: string): boolean {
		const running = this.$split.get();
		return running != null && (songId == null || running.songId === songId);
	}

	private async pollSplit(jobId: string): Promise<void> {
		const running = this.$split.get();
		if (running?.jobId !== jobId) return;
		// Heavy work: Film's background render holds until the split is done
		this.studio.film.live.pauseForWork();
		const [isPollOk, pollErr, poll] = await host.pollSplit(jobId);
		if (this.$split.get()?.jobId !== jobId) return;
		if (!isPollOk) {
			this.failSplit(running, 'split', pollErr.message);
			return;
		}
		if (poll.resultJson != null) {
			const [isResultOk, resultErr, result] = parseSplitResult(poll.resultJson);
			if (!isResultOk) this.failSplit(running, 'split', resultErr.message);
			else this.landSplit(running, result, poll.folder);
			return;
		}
		if (poll.errorJson != null) {
			const error = parseObject(poll.errorJson);
			const kind = splitFailureKind(typeof error['kind'] === 'string' ? error['kind'] : 'split');
			if (kind === 'stopped') {
				this.studio.dismissNotice(running.noticeId);
				this.endSplit({ status: 'stopped' });
			} else {
				this.failSplit(running, kind, typeof error['message'] === 'string' ? error['message'] : '');
			}
			return;
		}
		const progress = poll.progressJson != null ? parseSplitProgress(poll.progressJson) : running.progress;
		const isSplitting = progress != null && progress.phase !== 'download';
		// Time left counts from when splitting began, so a download doesn't make it guess
		const startedAt = isSplitting && running.progress?.phase === 'download' ? Date.now() : running.startedAt;
		const left = isSplitting ? (this.splitEstimate?.update(Date.now() - startedAt, splitFraction(progress), progress.done, progress.total) ?? '') : '';
		this.$split.set({ ...running, progress, startedAt });
		this.studio.updateNotice(running.noticeId, { message: splitProgressWords(progress, left), progress: splitBarFraction(progress) });
		this.splitTimer = setTimeout(() => void this.pollSplit(jobId), SPLIT_POLL_MS);
	}

	/** The parts go to their song as one undo step, if the song is still there and still not split */
	private landSplit(running: TRunningSplit, result: TSplitResult, folder: string): void {
		this.studio.dismissNotice(running.noticeId);
		const project = this.studio.project;
		const song = project?.songs.find((item) => item.id === running.songId);
		const isSameProject = project?.id === running.projectId && this.studio.$path.get() === running.packagePath;
		if (!isSameProject || song == null || !canSplitSong(song)) {
			if (isSameProject) this.studio.notify(`${running.songName} was split, but it changed meanwhile. Split it again; it takes a moment now.`);
			this.endSplit({ status: 'failed', kind: 'split', details: 'The song changed while it was split.' });
			return;
		}
		if (!this.studio.execute(splitSongCommands(song, result, folder), { label: 'Split into Parts' })) {
			this.endSplit({ status: 'failed', kind: 'split', details: "The parts couldn't be added to the song." });
			return;
		}
		$expandedSongs.set([...new Set([...$expandedSongs.get(), song.id])]);
		// The song is what changed, and a note left selected would take the notice into its bar
		this.studio.$selection.set([toSongKey(song.id)]);
		this.studio.notifyEdit(splitDoneNotice(result));
		this.endSplit({ status: 'done', result });
	}

	private failSplit(running: TRunningSplit, kind: TSplitFailure, details: string): void {
		this.studio.dismissNotice(running.noticeId);
		this.studio.notify(splitFailureWords(kind, running.songName, details), 'error', { actions: [this.tryAgain(running.songId)], ...(details !== '' && kind !== 'start' ? { details } : {}) });
		this.endSplit({ status: 'failed', kind, details });
	}

	private tryAgain(songId: string): TNoticeAction {
		return { label: 'Try Again', title: 'Split the song into parts again', run: () => void this.splitSong(songId) };
	}

	/** The split as it ended, said to whoever waits for it */
	private endSplit(outcome: TSplitOutcome): void {
		clearTimeout(this.splitTimer);
		this.splitEstimate = null;
		this.$split.set(null);
		const waiters = this.splitWaiters;
		this.splitWaiters = [];
		for (const resolve of waiters) resolve(outcome);
	}

	/**
	 * Give Part a Marble: all the part's notes handed to a new marble, as checking an instrument on the MIDI import sheet
	 * does, moving them off the marbles that played them (handPartNotes); the part keeps its notes. An agent may name a
	 * stretch of the timeline, `from` to `to` in seconds, and an existing marble, or null for None. One undo step, the
	 * marble selected. Answers with where the notes went, or null when nothing changed.
	 */
	givePartMarble(songId: string, partId: string, options: { from?: number; to?: number; marbleId?: string | null } = {}): { marbleId: string | null } | null {
		const song = this.studio.project?.songs.find((item) => item.id === songId);
		const part = song?.parts?.find((item) => item.id === partId);
		if (song == null || part == null) return null;
		const isNew = options.marbleId === undefined;
		const given = handPartNotes(this.studio, partNoteKeys(song, part, options.from, options.to), isNew ? 'new' : (options.marbleId ?? null), isNew ? 'Give Part a Marble' : undefined);
		if (given?.marbleId != null) this.studio.$selection.set([given.marbleId]);
		return given;
	}

	/**
	 * Remove Parts: the song keeps its recording and loses its parts with their notes as one undo step; marbles keep the
	 * notes they were given. The parts' files stay in the package, as a deleted song's file does, so Undo brings them back
	 * and splitting the same recording again answers at once.
	 */
	removeParts(songId: string): boolean {
		const project = this.studio.project;
		const song = project?.songs.find((item) => item.id === songId);
		if (project == null || song == null || !hasParts(song)) return false;
		const kept = project.marbles.reduce((sum, marble) => sum + marble.hits.filter((hit) => hit.songId === songId).length, 0);
		if (!this.studio.execute(removePartsCommands(song), { label: 'Remove Parts' })) return false;
		// The song is what changed
		this.studio.$selection.set([toSongKey(songId)]);
		this.studio.notifyEdit(removePartsNotice(song.parts.length, kept));
		return true;
	}

	/** Waveform peaks of a part's sound, loaded once while its lane shows; keyed by its file */
	async loadPartPeaks(song: TSong, part: TSongPart): Promise<void> {
		if (this.$partPeaks.get()[part.audio] != null || this.loading.has(part.audio)) return;
		const url = this.studio.resolveSourceUrl({ ...song, path: part.audio });
		if (url == null) return;
		this.loading.add(part.audio);
		try {
			const [isBytesOk, , bytes] = await host.readFile(url);
			if (!isBytesOk) return;
			const decoded = await decodeAudioFile(bytes);
			const peaks = computePeaks(mixToMono(decoded.channels), decoded.sampleRate, PEAK_SECONDS);
			this.$partPeaks.set({ ...this.$partPeaks.get(), [part.audio]: { duration: decoded.duration, bucketSeconds: PEAK_SECONDS, peaks, onsets: [] } });
		} catch {
			// A part that doesn't load shows its notes without a waveform
		} finally {
			this.loading.delete(part.audio);
		}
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
		// A recording sets the length only as the first song, in a project without notes: the film runs to its end. Beside
		// another song or notes the length stays the person's, and Fit to Song ends it after the notes the marbles play
		const isFirstSong = shownSongs(project).every((item) => item.id === replaced?.id) && lastHitTime(project) == null;
		const end = isFirstSong ? Math.round((source.start + analysis.duration) * 100) / 100 : null;
		const isLengthened = end != null && Math.abs(end - project.length) > 1e-6;
		this.studio.execute([
			// The song is replaced whole, so the old recording's parts, which don't fit the new one, go
			{ type: 'addSong', song: source },
			...(isLengthened ? [{ type: 'updateProject' as const, patch: { length: end } }] : [])
		]);
		const lands = shownSongs(project).length > 0 && replaced == null && this.studio.$playhead.get() > 0 ? ` It starts at the playhead, ${formatTime(source.start)}.` : '';
		const runs = isLengthened ? ` The film runs to ${formatTime(end)}, the recording's end.` : '';
		this.studio.notify(`${analysis.onsets.length} possible notes found. Add them from a marble's row menu or tap along.${lands}${runs}`);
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

	/**
	 * The length stays with a move or an import beside notes, so notes past the film's end say so, with what brings them
	 * back. Whether it said so
	 */
	private sayHitsPastEnd(): boolean {
		const project = this.studio.project;
		const past = project == null ? 0 : notesPastEnd(project);
		if (project == null || past === 0) return false;
		const words = past === 1 ? '1 note now falls' : `${past} notes now fall`;
		this.studio.notifyEdit(`${words} after the film's end at ${formatTime(project.length)}.`, [{ label: 'Fit to Song', title: 'End the film just after the song', run: () => void this.studio.fitToSong() }], { isUndoFirst: true });
		return true;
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
		const playsTo = Math.min(duration ?? Infinity, song.trimEnd ?? Infinity);
		return Math.max(earliestSongStart(project, songId), Math.min(song.start, Number.isFinite(playsTo) ? KEPT_OF_RECORDING - playsTo : 0));
	}

	/**
	 * Trims a song to the part of its file from `start` to `end`, in the file's seconds, as one undo step: an edge left out
	 * stays where it is, null is the file's own. A start trim moves the song and what is tied to it (`trimSongCommands`).
	 */
	trimSong(songId: string, trim: { start?: number | null; end?: number | null }): boolean {
		const project = this.studio.project;
		const song = project?.songs.find((item) => item.id === songId);
		if (project == null || song == null) return false;
		const asked = { start: trim.start !== undefined ? trim.start : (song.trimStart ?? null), end: trim.end !== undefined ? trim.end : (song.trimEnd ?? null) };
		const commands = trimSongCommands(project, this.studio.simulation.$result.get(), songId, asked, this.$analysis.get()[songId]?.duration);
		// Named for the trim, not for the hand-overs of a marble the start trim moves along
		return commands.length > 0 && this.studio.execute(commands, { label: 'Trim Song' });
	}

	/**
	 * Remove Notes Outside the Song: the marbles' notes a trim left outside the song go, with the platforms that play them,
	 * as Delete Note takes them, in one undo step. Backing outside stays, hidden, for the edge to bring back.
	 */
	removeNotesOutside(songId: string): boolean {
		const project = this.studio.project;
		if (project == null) return false;
		const outside = notesOutsideSong(project, songId);
		const keys = outside.flatMap((item) => item.hits.map((hit) => toHitKey(item.marbleId, hit.id)));
		if (!keys.length || !this.studio.execute(deleteHitCommands(project, this.studio.simulation.$result.get(), keys), { label: REMOVE_OUTSIDE_LABEL })) return false;
		this.studio.$selection.set(this.studio.$selection.get().filter((key) => !keys.includes(key)));
		this.studio.notifyEdit(keys.length === 1 ? 'Removed 1 note outside the song.' : `Removed ${keys.length} notes outside the song.`);
		return true;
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

/** A split on its way: which song, the helper's job and its notice */
export interface TRunningSplit {
	songId: string;
	songName: string;
	// The project and package it was started in; the parts land only there
	projectId: string;
	packagePath: string;
	jobId: string;
	noticeId: number;
	// When splitting began, after any download, for the time left
	startedAt: number;
	progress: TSplitProgress | null;
}

/** How a split ended; `start` is the host refusing to begin, in its own words */
export type TSplitOutcome = { status: 'done'; result: TSplitResult } | { status: 'stopped' } | { status: 'failed'; kind: TSplitFailure; details: string };

/**
 * What a new file takes over from the songs it replaces, which outlives their files: Backing, its sound and the tempo.
 * A split recording's parts stay behind, as they were the old file's.
 */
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
