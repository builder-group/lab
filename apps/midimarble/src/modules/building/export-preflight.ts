import { cachedFollowCameraTrack, framingStretches, isInFrame, builtStretch, measureOpeningFrame, openingFrameNotes, type TCameraTrack, type TFramingStretch } from '@/modules/camera';
import { hitReach, isUnreachable, reachStatus } from './reachability';
import { hasSong, marbleSounds } from '@/modules/music';
import { type TProject, type TVec2, formatClock, formatTime, CAMERA_KEY, notesOutsideSong, shownSongs, timedSpan, toDecorKey, toHitKey, toSongKey, tieOf } from '@/modules/project';
import { BOWL_TYPE, bowlCatch, getPieceDefinition, paceAt, soundsHit, type THitResult, type TSimulationResult } from '@/modules/simulation';
import { extraStrikes, FALL_TIP, passThroughs, railReturns, rollingHits, touchingPairs } from './track-problems';
import { problemsInTimeOrder } from './hit-status';
import { decorOverlaps, isScreenText, overlapLabel, type TBlenderObject, getRenderPreset } from '@/modules/scene';

/** For a run with no Blender to ask: a worker, a script or a test */
export const NO_BLENDER_OBJECTS: readonly TBlenderObject[] = [];

/** What the problem model says until the run has caught up with the project */
export function pendingPreflight(project: TProject | null): TExportPreflight {
	return {
		state: 'pending',
		issues: [{ id: 'simulation', kind: 'simulation', severity: 'info', title: 'Checking the track…', detail: 'The run is still updating after the latest edit.', target: null }],
		summary: 'Checking the track…',
		warnings: 0,
		notes: 1,
		hitCount: project != null ? countHits(project) : 0,
		onTimeCount: 0
	};
}

/**
 * The problems of `project` given its run, like Xcode's issue navigator: hits that miss or drift, hits no platform can reach yet,
 * Blocked scenery, marbles the camera leaves out of frame while they play, stray contacts, platforms struck twice or rolled on,
 * pieces that touch, the loop and `missingRecordings`, the IDs of songs whose file doesn't load. Warnings are problems the film
 * will show; notes are worth a look. Neither blocks the export.
 * `SimulationCx.$problems` asks for the open project's, which everything on screen reads, with the run's own problems
 * found in the problems worker (`known`, from `runIssues`), so no edit checks a whole song on the main thread. Build
 * Track, Fix and Patterns ask about their trials, whose run is theirs by construction, so nothing here reads its revision.
 */
export function checkRun(project: TProject, result: TSimulationResult, blenderObjects: readonly TBlenderObject[], missingRecordings: readonly string[] = NO_MISSING_RECORDINGS, known?: readonly TPreflightIssue[]): TExportPreflight {
	// Keyed by the run's marbles, which a result moved to another revision shares: an Undo back to a known run checks nothing
	const memo = preflightMemo.get(result.marbles);
	if (memo?.project === project && memo.blenderObjects === blenderObjects && memo.missingRecordings === missingRecordings && memo.known === known) return memo.preflight;

	const names = createNames(project);
	const issues: TPreflightIssue[] = withoutBehindBreak(project, result, [
		...(known ?? runIssues(project, result)),
		...screenTextIssues(project),
		...decorIssues(project, result, names, blenderObjects),
		...songIssues(project),
		...outsideIssues(project),
		...recordingIssues(project, missingRecordings)
	]);
	issues.sort((a, b) => severityOrder[a.severity] - severityOrder[b.severity] || (a.time ?? Infinity) - (b.time ?? Infinity));

	const warnings = issues.filter((issue) => issue.severity === 'warning').length;
	const notes = issues.length - warnings;
	const hitCount = result.hits.length;
	const onTimeCount = result.hits.filter((hit) => hit.status === 'onTime').length;
	const checked: TExportPreflight = { state: 'checked', issues, summary: '', warnings, notes, hitCount, onTimeCount };
	// The sheet says what the hit summary says, with the tips after it counted as the timeline counts them
	const tipCount = tipsInTimeOrder(checked).length;
	const tips = tipCount > 0 ? `${tipCount} ${tipCount === 1 ? 'tip' : 'tips'}` : '';
	const summary = problemSummary(checked);
	const preflight = { ...checked, summary: [summary.label, summary.needsSong ? ADD_SONG_LABEL : '', tips].filter(Boolean).join(' · ') };
	preflightMemo.set(result.marbles, { project, blenderObjects, missingRecordings, known, preflight });
	return preflight;
}

// Fix judges a trial before and after, and a trial's run is checked again by whoever lands it
const preflightMemo = new WeakMap<TSimulationResult['marbles'], { project: TProject; blenderObjects: readonly TBlenderObject[]; missingRecordings: readonly string[]; known: readonly TPreflightIssue[] | undefined; preflight: TExportPreflight }>();

/**
 * The problems the run alone decides: hits, scenery, Bowls, contacts, strikes, rolls, touching pieces, passes, falls
 * and the camera's framing. On a long song they take a few hundred milliseconds, most of it the follow camera's bake,
 * so the open project's are found in a worker and handed to `checkRun`, which adds what Blender and the recordings say.
 */
export function runIssues(project: TProject, result: TSimulationResult): TPreflightIssue[] {
	const names = createNames(project);
	return [
		...hitIssues(project, result, names),
		...sceneryIssues(project, result, names),
		...bowlIssues(project, result, names),
		...contactIssues(project, result, names),
		...strikeIssues(project, result, names),
		...rollIssues(project, result, names),
		...railReturnIssues(project, result, names),
		...touchingIssues(project, result, names),
		...passIssues(project, result, names),
		...fallIssues(project, result, names),
		...restPaceIssues(project, result, names),
		...framingIssues(project, result, names),
		...openingIssues(project, result)
	];
}

/**
 * True when `runIssues` of the same run reads the same for both projects: the run's input, which carries the names
 * of marbles and pieces, what frames the camera, the Decor the opening frame looks at, and the Markers and Backing notes a
 * Shot or a Decor may be timed to. Commands copy only
 * what they change, so an unchanged section keeps its identity, and a film edit elsewhere asks the worker nothing.
 */
export function isSameProblemInput(a: TProject, b: TProject): boolean {
	return a.marbles === b.marbles && a.track.pieces === b.track.pieces && a.gravity === b.gravity && a.length === b.length && a.film.camera === b.film.camera && a.film.quality === b.film.quality && a.film.decor === b.film.decor && a.markers === b.markers && a.songs === b.songs && a.format === b.format;
}

const NO_MISSING_RECORDINGS: readonly string[] = [];

const ADD_SONG_LABEL = 'Add a Song';

/** Hits without a Song or a note play silently and export silently, which the sheet warns of */
function songIssues(project: TProject): TPreflightIssue[] {
	if (hasSong(project) || countHits(project) === 0 || project.marbles.some((marble) => marbleSounds(project, marble))) return [];
	return [{ id: 'song', kind: 'song', severity: 'warning', title: ADD_SONG_LABEL, detail: 'This project has notes but no song, so the film has no sound.', target: null }];
}

/**
 * A marble's notes that a trim left outside their song, one tip per marble and song: "3 of Melody's notes are outside the
 * song". They stay on the marble and in its run, so nothing breaks, but play no sound, so they are worth a look. The Song's
 * inspector offers Remove Notes Outside the Song, or the edge comes back over them.
 */
function outsideIssues(project: TProject): TPreflightIssue[] {
	const isOnly = shownSongs(project).length <= 1;
	return project.songs.flatMap((song) =>
		notesOutsideSong(project, song.id).map(({ marbleId, hits }) => {
			const marble = project.marbles.find((item) => item.id === marbleId)?.name ?? 'A marble';
			const count = hits.length === 1 ? `1 of ${marble}'s notes is` : `${hits.length} of ${marble}'s notes are`;
			return {
				id: `outside:${song.id}:${marbleId}`,
				kind: 'outside' as const,
				severity: 'info' as const,
				marbleId,
				title: `${count} outside ${isOnly ? 'the song' : song.name}`,
				label: OUTSIDE_SONG_LABEL,
				detail: "The song is trimmed there, so they play no sound. Remove them, or drag the song's edge out over them again.",
				time: Math.min(...hits.map((hit) => hit.time)),
				target: { ids: [toSongKey(song.id)] }
			};
		})
	);
}

/** The tip on a song whose trim leaves a marble's notes outside it */
export const OUTSIDE_SONG_LABEL = 'Outside the Song';

/** A song file that doesn't load: the film would play without it, so it comes up before the export */
function recordingIssues(project: TProject, missingRecordings: readonly string[]): TPreflightIssue[] {
	return project.songs
		.filter((song) => missingRecordings.includes(song.id))
		.map((song) => ({
			id: `recording:${song.id}`,
			kind: 'recording' as const,
			severity: 'warning' as const,
			title: `${song.name} is missing`,
			detail: "The film would play without this recording. Put the file back, or click the file in the Song's inspector to choose another.",
			target: { ids: [toSongKey(song.id)] }
		}));
}

export type TProblemWorkspace = 'track' | 'film';

/** Where a problem gets fixed: camera framing, Text and Decor in Film, everything about the run in Track */
export function problemWorkspace(issue: TPreflightIssue): TProblemWorkspace {
	return issue.kind === 'framing' || issue.kind === 'opening' || issue.kind === 'title' || issue.kind === 'decor' ? 'film' : 'track';
}

/** Each workspace's open problems, for the dot on the other workspace's switch */
export function workspaceProblems(preflight: TExportPreflight): Record<TProblemWorkspace, number> {
	const counts = { track: 0, film: 0 };
	for (const issue of preflight.issues) if (issue.severity === 'warning' && issue.kind !== 'song') counts[problemWorkspace(issue)] += 1;
	return counts;
}

/**
 * The hit summary of the timeline header, read from the preflight so it never disagrees with the export sheet,
 * Layers or the Camera track: "107 of 109 notes on time · 6 problems", or "Checking…" until the run for the current edit arrives. Problems are the warnings in time order, so the
 * summary's click and Show First Problem go to the earliest. Both workspaces' summaries and the export sheet pass no
 * workspace, so they count the same, as Xcode's issue navigator lists every file's; a workspace narrows it to that
 * workspace's problems, as the title bar's dot on the other workspace and Show First Problem's preference do.
 */
export function problemSummary(preflight: TExportPreflight, workspace?: TProblemWorkspace): TProblemSummary {
	const { hitCount: total, onTimeCount: onTime } = preflight;
	if (preflight.state === 'pending') return { state: 'pending', tone: 'neutral', label: 'Checking…', problems: [], hitProblems: 0, otherProblems: 0, needsSong: false, onTime, total };
	// A missing Song is asked for beside the summary, not counted among the problems of the run
	const problems = problemsInTimeOrder(preflight.issues.filter((issue) => issue.severity === 'warning' && issue.kind !== 'song' && (workspace == null || problemWorkspace(issue) === workspace)));
	const needsSong = preflight.issues.some((issue) => issue.kind === 'song');
	const hitProblems = problems.filter((issue) => issue.kind === 'hit').length;
	const otherProblems = problems.length - hitProblems;
	// Two tiers, like Xcode's errors and warnings: every Problem counts once, whether it is about a note or not; tips come after
	const hits = total > 0 ? `${onTime} of ${total} ${total === 1 ? 'note' : 'notes'} on time` : '';
	const count = problems.length > 0 ? `${problems.length} ${problems.length === 1 ? 'problem' : 'problems'}` : '';
	const label = [hits, count].filter(Boolean).join(' · ') || 'No notes yet';
	const tone = problems.length > 0 ? 'warn' : total > 0 && onTime === total ? 'good' : 'neutral';
	return { state: 'checked', tone, label, problems, hitProblems, otherProblems, needsSong, onTime, total };
}

/**
 * The tips, which can be ignored, in time order, from the same list as the problems: the timeline summary counts and
 * lists them after its problems, a long fall's tip as much as a piece's, and the export sheet counts the same. Open
 * notes aren't among them, as the summary counts what's built. With a workspace only that workspace's
 */
export function tipsInTimeOrder(preflight: TExportPreflight, workspace?: TProblemWorkspace): TPreflightIssue[] {
	if (preflight.state === 'pending') return [];
	return problemsInTimeOrder(preflight.issues.filter((issue) => issue.severity === 'info' && issue.kind !== 'open' && issue.kind !== 'simulation' && (workspace == null || problemWorkspace(issue) === workspace)));
}

/**
 * The pieces another marble hits outside a note, by piece ID, with those problems: "Bass hits Rail 6 of
 * Melody". Layers badges them and the inspector shows a pill and a fix, from the same list as the summary.
 */
export function struckPieces(preflight: TExportPreflight): Map<string, TPreflightIssue[]> {
	const struck = new Map<string, TPreflightIssue[]>();
	for (const issue of preflight.issues) {
		// Contacts between two marbles carry no marble; they are about the marbles, not a piece
		const id = issue.kind === 'contact' && issue.marbleId != null ? issue.target?.ids[0] : undefined;
		if (id != null) struck.set(id, [...(struck.get(id) ?? []), issue]);
	}
	return struck;
}

/**
 * The framing problem at `time`, as the Camera panel shows it after a jump to it: the one whose span holds the time.
 * Null when there is none.
 */
export function framingProblemAt(preflight: TExportPreflight, time: number): TPreflightIssue | null {
	return preflight.issues.find((issue) => issue.kind === 'framing' && issue.span != null && time >= issue.span.from - 1e-6 && time <= issue.span.to + 1e-6) ?? null;
}

/**
 * Platforms a marble strikes twice, rolls on or passes through and pieces that touch, by piece ID, with those problems: Layers badges them and the
 * inspector shows a pill and Fix, from the same list as the summary.
 */
export function pieceProblems(preflight: TExportPreflight): Map<string, TPreflightIssue[]> {
	const problems = new Map<string, TPreflightIssue[]>();
	for (const issue of preflight.issues) {
		if (issue.kind !== 'strike' && issue.kind !== 'roll' && issue.kind !== 'touching' && issue.kind !== 'passes') continue;
		for (const id of issue.target?.ids ?? []) problems.set(id, [...(problems.get(id) ?? []), issue]);
	}
	return problems;
}

export interface TProblemSummary {
	state: TExportPreflight['state'];
	tone: 'good' | 'warn' | 'neutral';
	label: string;
	/**
	 * Warnings in time order, as the problem menu lists them and Show First Problem picks the first: by their time,
	 * a framing span's start or their target's time; issues without one come last
	 */
	problems: TPreflightIssue[];
	hitProblems: number;
	otherProblems: number;
	/** Hits without a Song: the film would be silent, so the summary asks for one */
	needsSong: boolean;
	onTime: number;
	total: number;
}

export interface TExportPreflight {
	/** `pending` while the shown result belongs to an older revision or there is none yet */
	state: 'pending' | 'checked';
	/** Warnings first, then notes, each in time order */
	issues: TPreflightIssue[];
	/** One line for the sheet and the Output panel, such as "All 115 hits on time" or "3 issues" */
	summary: string;
	warnings: number;
	notes: number;
	hitCount: number;
	onTimeCount: number;
}

export type TPreflightSeverity = 'warning' | 'info';

/**
 * While pieces wait behind a break, the break is the one thing to fix: what the marble does after it, flying off, is no
 * problem of the track's, so nothing later of that marble is listed, and with no marble named nothing after the first break.
 */
function withoutBehindBreak(project: TProject, result: TSimulationResult, issues: TPreflightIssue[]): TPreflightIssue[] {
	const breaks = new Map<string, number>();
	for (const hit of result.hits) {
		if (hit.status !== 'missed' && hit.status !== 'blocked') continue;
		const marble = project.marbles.find((item) => item.id === hit.marbleId);
		const waitsFrom = marble?.hits.find((item) => item.id === marble.waitsFrom)?.time;
		const waits = waitsFrom != null && hit.targetTime >= waitsFrom - 1e-6;
		if (waits && hit.targetTime < (breaks.get(hit.marbleId) ?? Infinity)) breaks.set(hit.marbleId, hit.targetTime);
	}
	if (breaks.size === 0) return issues;
	const first = Math.min(...breaks.values());
	return issues.filter((issue) => issue.time == null || issue.time <= (issue.marbleId != null ? (breaks.get(issue.marbleId) ?? Infinity) : first));
}

export interface TPreflightIssue {
	/** Stable within one result, for React keys */
	id: string;
	/**
	 * What the issue is about: `hit` for a hit that is not on time or cannot be reached, which the hit summary
	 * counts as hits; `framing` for the camera losing a marble, drawn on the Camera track; the rest are other problems
	 */
	kind: TPreflightKind;
	severity: TPreflightSeverity;
	/** For a marble hitting another marble's piece, that marble's name: "Bass" in "Bass hits Rail 6 of Melody" */
	by?: string;
	/** The marble the issue is about: for hit, framing, pace and Blocked scenery issues, and for a marble hitting another marble's piece, the marble the piece belongs to */
	marbleId?: string;
	title: string;
	/** The title without its time, for a list that shows the time in a column of its own: "Melody out of frame for 40 notes" */
	listTitle?: string;
	detail?: string;
	/** Run time the issue happens at, if it has one */
	time?: number;
	/** A tip's or problem's words on its own layer, without its name: "Overlaps Melody's path", "Struck Twice", "Rolls", "Touching" */
	label?: string;
	/** The stretch of the run a framing issue lasts, for the Camera track */
	span?: { from: number; to: number };
	/** What Track selects and frames when the issue is clicked */
	target: TPreflightTarget | null;
}

/**
 * Decor a marble's path crosses, by selection key, with the tip: Layers badges it and the inspector shows the amber
 * words and Move Clear, from the same list as the export sheet.
 */
export function decorTips(preflight: TExportPreflight): Map<string, TPreflightIssue> {
	const tips = new Map<string, TPreflightIssue>();
	for (const issue of preflight.issues) {
		const key = issue.kind === 'decor' ? issue.target?.ids[0] : undefined;
		if (key != null) tips.set(key, issue);
	}
	return tips;
}

export interface TPreflightTarget {
	/** Selection keys: piece IDs or hit keys */
	ids: string[];
	/** Wall point to bring into view, for issues without a piece such as marble collisions */
	point?: TVec2;
	/** Playhead time to show */
	time?: number;
	/** The workspace that shows the issue; framing issues open Film with the Camera selected */
	workspace?: 'track' | 'film';
}

export type TPreflightKind = 'hit' | 'open' | 'scenery' | 'contact' | 'strike' | 'roll' | 'touching' | 'passes' | 'fall' | 'pace' | 'framing' | 'opening' | 'title' | 'decor' | 'simulation' | 'song' | 'outside' | 'recording';

const severityOrder: Record<TPreflightSeverity, number> = { warning: 0, info: 1 };

/**
 * What knocked a marble off its run on the way to its hit at `time`, in words: "Melody hits Platform 132 at 0:03.30". A
 * piece tied to nothing is no problem of its own, since marbles may strike it, so a hit it breaks has to name it. Before
 * a marble's first hit it may be riding its start rail, so that has no such cause.
 */
export function strayCause(project: TProject, result: TSimulationResult, marbleId: string, time: number): string | null {
	const before = result.hits.filter((hit) => hit.marbleId === marbleId && hit.targetTime < time - 1e-6).map((hit) => hit.targetTime);
	if (!before.length) return null;
	const since = Math.max(...before);
	const contact = result.contacts.find((item) => {
		if (item.kind !== 'piece' || item.marbleId !== marbleId || item.time < since || item.time > time) return false;
		const piece = project.track.pieces.find((other) => other.id === item.otherId);
		return piece != null && tieOf(piece) == null;
	});
	if (contact == null) return null;
	const names = createNames(project);
	return `${names.marble(marbleId)} hits ${names.piece(contact.otherId)} at ${formatTime(contact.time)}`;
}


// MARK: - Hits

function hitIssues(project: TProject, result: TSimulationResult, names: TNames): TPreflightIssue[] {
	const issues: TPreflightIssue[] = [];
	const pieces = new Map(result.pieces.map((piece) => [piece.pieceId, piece]));
	const open: THitResult[] = [];

	const numbers = new Map(project.marbles.flatMap((marble) => marble.hits.map((hit, index) => [toHitKey(marble.id, hit.id), index + 1] as const)));
	// A hit's reason starts with the piece tied to nothing that knocked the marble off on the way to it
	const because = (hit: THitResult, detail: string): string => {
		const cause = strayCause(project, result, hit.marbleId, hit.targetTime);
		return cause != null ? `${cause}. ${detail}` : detail;
	};
	for (const hit of result.hits) {
		const marble = names.marble(hit.marbleId);
		const key = toHitKey(hit.marbleId, hit.hitId);
		// "Hit 12 of Melody is Blocked", as words.md names a hit by its number on its marble
		const note = `Note ${numbers.get(key) ?? '?'}`;
		const is = (label: string): string => `${note} of ${marble} is ${label}`;
		const piece = hit.pieceId != null ? pieces.get(hit.pieceId) : undefined;
		const target: TPreflightTarget = { ids: hit.pieceId != null ? [hit.pieceId] : [key], point: hit.dot ?? undefined, time: hit.targetTime };
		const id = `hit:${hit.marbleId}:${hit.hitId}`;

		if (hit.status === 'blocked') {
			issues.push({
				id,
				kind: 'hit',
				severity: 'warning',
				marbleId: hit.marbleId,
				title: is('Blocked'),
				detail: because(hit, `${marble} already passes through this spot earlier in its run, so the platform is left out.`),
				time: hit.targetTime,
				target
			});
		} else if (hit.status === 'missed') {
			// A marble that rolls to a stop on its platform Rolls, as one that rolls along it does: "Melody rolls on Platform 3 at Note 2"
			const rolls = hit.reason === 'resting' && piece?.status !== 'unreached';
			const title = rolls ? `${marble} rolls on ${hit.pieceId != null ? names.piece(hit.pieceId) : 'its platform'} at ${note}` : is('Missed');
			issues.push({ id, kind: 'hit', severity: 'warning', marbleId: hit.marbleId, title, detail: because(hit, missDetail(hit, piece?.status, result.duration)), time: hit.targetTime, target });
		} else if (hit.status === 'drifting') {
			const ms = Math.round((hit.error ?? 0) * 1000);
			issues.push({
				id,
				kind: 'hit',
				severity: 'warning',
				marbleId: hit.marbleId,
				title: is(ms > 0 ? 'Late' : 'Early'),
				detail: `Lands ${Math.abs(ms)} ms ${ms > 0 ? 'after' : 'before'} the note.`,
				time: hit.targetTime,
				target
			});
		} else if (hit.status === 'open') {
			const reach = hitReach(project, result, hit);
			const status = isUnreachable(reach) ? reachStatus(reach, { marble, time: formatTime(hit.targetTime) }) : null;
			if (status != null) issues.push({ id, kind: 'hit', severity: 'warning', marbleId: hit.marbleId, title: `${marble} can't reach ${note}`, detail: `${status.detail}.`, time: hit.targetTime, target });
			else open.push(hit);
		}
	}

	// Open hits are grouped per marble: a sketch has many, and each row would say the same
	for (const [marbleId, hits] of groupByMarble(open, (hit) => hit.marbleId)) {
		const first = hits[0];
		if (first == null) continue;
		const count = hits.length;
		issues.push({
			id: `open:${marbleId}`,
			kind: 'open',
			severity: 'info',
			title: count === 1 ? `Open note, ${names.marble(marbleId)} at ${formatTime(first.targetTime)}` : `${count} open notes on ${names.marble(marbleId)}`,
			detail:
				count === 1
					? 'No platform plays this note yet. It still sounds in the film, with no piece.'
					: `No platforms play these notes yet, from ${formatTime(first.targetTime)}. They still sound in the film, with no pieces.`,
			time: first.targetTime,
			target: { ids: [toHitKey(marbleId, first.hitId)], time: first.targetTime }
		});
	}
	return issues;
}

function groupByMarble<T>(items: T[], marbleOf: (item: T) => string): Map<string, T[]> {
	const groups = new Map<string, T[]>();
	for (const item of items) groups.set(marbleOf(item), [...(groups.get(marbleOf(item)) ?? []), item]);
	return groups;
}

function missDetail(hit: THitResult, pieceStatus: string | undefined, duration: number): string {
	if (hit.targetTime > duration) return `The film ends at ${formatTime(duration)}, before this note. Fit to Song lengthens it.`;
	if (pieceStatus === 'unreached') return 'The marble never reaches this platform.';
	if (pieceStatus === 'held') return 'An edit before it keeps the marble from this platform. The pieces after it wait where they were until this is fixed.';
	if (hit.reason === 'resting') return 'The marble rolls to a stop on the platform instead of striking it.';
	if (hit.actualTime == null || hit.error == null) return 'The marble passes the platform without touching it.';
	const ms = Math.round(hit.error * 1000);
	return `Lands ${Math.abs(ms)} ms ${ms > 0 ? 'after' : 'before'} the note.`;
}

// MARK: - Scenery

/** Scenery that follows a marble but is left out of the run, because the marble's earlier run passes through it */
function sceneryIssues(project: TProject, result: TSimulationResult, names: TNames): TPreflightIssue[] {
	return result.pieces.flatMap((other) => {
		if (other.status !== 'blocked') return [];
		const piece = project.track.pieces.find((item) => item.id === other.pieceId);
		const link = tieOf(piece);
		// Platforms that play a note are reported with their hit
		if (link == null || soundsHit(piece?.type ?? other.type, link)) return [];
		const marble = names.marble(link.marbleId);
		const time = other.entryTime ?? other.hitTime ?? undefined;
		const type = (getPieceDefinition(other.type)?.label ?? 'piece').toLowerCase();
		return [
			{
				id: `scenery:${other.pieceId}`,
				kind: 'scenery' as const,
				severity: 'warning' as const,
				marbleId: link.marbleId,
				title: `${names.piece(other.pieceId)} of ${marble} is Blocked`,
				detail: `${marble} already passes through this spot earlier in its run, so the ${type} is left out.`,
				time,
				target: { ids: [other.pieceId], point: other.position, time }
			}
		];
	});
}

// MARK: - Bowls

/**
 * Bowls that do not catch their marble: "Melody misses the Bowl" when the marble falls past it, bounces out of it,
 * or the film ends before the marble gets there. A Blocked Bowl is reported as Blocked scenery. The inspector's
 * Fix-it places it again (Place Bowl Again).
 */
function bowlIssues(project: TProject, result: TSimulationResult, names: TNames): TPreflightIssue[] {
	return project.track.pieces.flatMap((piece) => {
		const link = tieOf(piece);
		if (piece.type !== BOWL_TYPE || link == null) return [];
		const resolvedPiece = result.pieces.find((item) => item.pieceId === piece.id);
		const caught = bowlCatch(result, piece);
		if (resolvedPiece == null || caught.status === 'caught' || caught.status === 'blocked') return [];
		const marble = names.marble(link.marbleId);
		const time = resolvedPiece.entryTime ?? resolvedPiece.hitTime ?? undefined;
		const isLate = caught.status === 'missed' && time != null && time > result.duration - 0.05;
		const detail = isLate
			? `The film ends before ${marble} reaches the Bowl. Fit to Song lengthens it.`
			: caught.status === 'escaped'
				? `${marble} lands in the Bowl and bounces out of it.`
				: `${marble} falls past the Bowl without landing in it.`;
		return [
			{
				id: `bowl:${piece.id}`,
				kind: 'scenery' as const,
				severity: 'warning' as const,
				marbleId: link.marbleId,
				title: `${marble} misses the Bowl`,
				detail,
				time,
				target: { ids: [piece.id], point: resolvedPiece.position, time }
			}
		];
	});
}

// MARK: - Contacts

/**
 * Stray contacts: marbles touching each other or another marble's pieces. Contacts with the marble's own pieces are
 * expected during the ride through a rail, tunnel or windmill, and a second strike of its own platform is
 * `strikeIssues`. Free pieces, platforms included, are environment the marbles may strike.
 */
function contactIssues(project: TProject, result: TSimulationResult, names: TNames): TPreflightIssue[] {
	const marbleOfPiece = new Map<string, string>();
	for (const piece of project.track.pieces) {
		const tie = tieOf(piece);
		if (tie != null) marbleOfPiece.set(piece.id, tie.marbleId);
	}
	for (const hit of result.hits) {
		if (hit.pieceId != null) marbleOfPiece.set(hit.pieceId, hit.marbleId);
	}

	const groups = new Map<string, { kind: 'marble' | 'piece'; marbleId: string; otherId: string; first: TVec2; time: number; count: number }>();
	for (const contact of result.contacts) {
		if (contact.time > result.duration) continue;
		let kind: 'marble' | 'piece';
		if (contact.kind === 'marble') {
			// Every collision is reported once per marble; keep the pair once
			if (contact.marbleId > contact.otherId) continue;
			kind = 'marble';
		} else {
			const pieceMarble = marbleOfPiece.get(contact.otherId);
			// Free pieces are environment; only another marble's attached pieces are stray
			if (pieceMarble == null || pieceMarble === contact.marbleId) continue;
			kind = 'piece';
		}
		const key = `${contact.marbleId}:${contact.otherId}`;
		const group = groups.get(key);
		if (group != null) group.count++;
		else groups.set(key, { kind, marbleId: contact.marbleId, otherId: contact.otherId, first: contact.position, time: contact.time, count: 1 });
	}

	return [...groups.values()].map((group) => {
		const marble = names.piece(group.marbleId);
		const other = names.piece(group.otherId);
		const times = group.count > 1 ? `${group.count} times from ${formatTime(group.time)}` : `at ${formatTime(group.time)}`;
		const id = `contact:${group.marbleId}:${group.otherId}`;
		if (group.kind === 'marble') {
			return {
				id,
				kind: 'contact' as const,
				severity: 'warning' as const,
				title: `${marble} collides with ${other}`,
				detail: `The marbles touch ${times}.`,
				time: group.time,
				target: { ids: [group.marbleId, group.otherId], point: group.first, time: group.time }
			};
		}
		return {
			id,
			kind: 'contact' as const,
			severity: 'warning' as const,
			marbleId: marbleOfPiece.get(group.otherId),
			by: marble,
			title: `${marble} hits ${other} of ${names.marble(marbleOfPiece.get(group.otherId) ?? '')}`,
			detail: `Strikes it ${times}, without a note.`,
			time: group.time,
			target: { ids: [group.otherId], point: group.first, time: group.time }
		};
	});
}

// MARK: - What's physically wrong with the run

/** How many times, in words: "twice", "three times", up to ten, then in digits */
function timesWords(times: number): string {
	if (times === 2) return 'twice';
	const words = ['three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'][times - 3];
	return `${words ?? times} times`;
}

/**
 * A marble striking its own platform outside the note: "Melody strikes Platform 12 twice". It sounds like nothing in the
 * film but reads as a mistake, so it counts as a problem. Rests and rolls after the last note and rides on a rail
 * or in a Bowl don't count (`extraStrikes`).
 */
function strikeIssues(project: TProject, result: TSimulationResult, names: TNames): TPreflightIssue[] {
	return extraStrikes(project, result).map((strike) => {
		return {
			id: `strike:${strike.pieceId}`,
			kind: 'strike' as const,
			severity: 'warning' as const,
			marbleId: strike.marbleId,
			title: `${names.marble(strike.marbleId)} strikes ${names.piece(strike.pieceId)} ${timesWords(strike.times)}`,
			label: strike.times === 2 ? 'Struck Twice' : `Struck ${strike.times} Times`,
			detail: `Strikes it ${timesWords(strike.times)} from ${formatTime(strike.time)}, with one note.`,
			time: strike.time,
			target: { ids: [strike.pieceId], point: strike.position, time: strike.time }
		};
	});
}

/**
 * A marble that stays on its platform instead of bouncing off it: "Melody rolls on Platform 12". A platform is for
 * bouncing. Rails and the Bowl are exempt, and so is a marble's last note (`rollingHits`).
 */
function rollIssues(project: TProject, result: TSimulationResult, names: TNames): TPreflightIssue[] {
	return rollingHits(project, result).map((roll) => ({
		id: `roll:${roll.pieceId}`,
		kind: 'roll' as const,
		severity: 'warning' as const,
		marbleId: roll.marbleId,
		title: `${names.marble(roll.marbleId)} rolls on ${names.piece(roll.pieceId)}`,
		label: 'Rolls',
		detail: `Stays on it from ${formatTime(roll.time)} instead of bouncing off.`,
		time: roll.time,
		target: { ids: [roll.pieceId], point: roll.position, time: roll.time }
	}));
}

/**
 * A marble that bounces off a note's platform back onto the rail it just left: "Melody bounces back onto Rail 12". The
 * note's platform sends it there, so it comes first in the target, for Fix (`railReturns`). Shown on both pieces but
 * outside the count, so it blocks nothing: Build Entire Track doesn't avoid it yet, and a Pattern or Fix would refuse it.
 */
function railReturnIssues(project: TProject, result: TSimulationResult, names: TNames): TPreflightIssue[] {
	return railReturns(project, result).map((back) => ({
		id: `return:${back.pieceId}`,
		kind: 'strike' as const,
		severity: 'info' as const,
		marbleId: back.marbleId,
		title: `${names.marble(back.marbleId)} bounces back onto ${names.piece(back.pieceId)}`,
		label: 'Back on Rail',
		detail: `After its note on ${names.piece(back.notePieceId)} it lands on the rail again at ${formatTime(back.time)}.`,
		time: back.time,
		target: { ids: [back.notePieceId, back.pieceId], point: back.position, time: back.time }
	}));
}

/** Two pieces closer than the least gap in the wall plane, where skins hang below their hitboxes */
function touchingIssues(project: TProject, result: TSimulationResult, names: TNames): TPreflightIssue[] {
	return touchingPairs(project, result).map((pair) => ({
		id: `touching:${pair.a}:${pair.b}`,
		kind: 'touching' as const,
		severity: 'warning' as const,
		title: `${names.piece(pair.a)} touches ${names.piece(pair.b)}`,
		label: 'Touching',
		detail: pair.gap <= 0 ? 'They overlap on the wall.' : `${(pair.gap * 100).toFixed(1)} cm apart on the wall, where skins reach below the hitbox.`,
		time: pair.time,
		target: { ids: [pair.b, pair.a], point: pair.point, time: pair.time }
	}));
}

/** A marble's path through the body of a piece's skin, which has no hitbox there */
function passIssues(project: TProject, result: TSimulationResult, names: TNames): TPreflightIssue[] {
	return passThroughs(project, result).map((pass) => ({
		id: `passes:${pass.marbleId}:${pass.pieceId}`,
		kind: 'passes' as const,
		severity: 'warning' as const,
		marbleId: pass.marbleId,
		title: `${names.marble(pass.marbleId)} passes through ${names.piece(pass.pieceId)}`,
		label: 'Passes Through',
		detail: `At ${formatTime(pass.time)} the marble goes through the piece’s skin, below the top the marble bounces on.`,
		time: pass.time,
		target: { ids: [pass.pieceId], point: pass.position, time: pass.time }
	}));
}

/** A long free fall between two notes: a tip, since every hit still plays and the film just goes empty for a moment */
function fallIssues(project: TProject, result: TSimulationResult, names: TNames): TPreflightIssue[] {
	const issues: TPreflightIssue[] = [];
	for (const marble of project.marbles) {
		const hits = result.hits.filter((hit) => hit.marbleId === marble.id && hit.dot != null).sort((a, b) => a.targetTime - b.targetTime);
		for (let index = 1; index < hits.length; index++) {
			const from = hits[index - 1];
			const to = hits[index];
			// A note still open has no piece yet, so the marble's fall there says nothing about the track
			if (from?.dot == null || to?.dot == null || to.status === 'open') continue;
			const fall = from.dot.y - to.dot.y;
			if (fall < FALL_TIP) continue;
			const isBridged = project.track.pieces.some((piece) => tieOf(piece)?.marbleId === marble.id && tieOf(piece)?.hitId === from.hitId && !soundsHit(piece.type ?? '', tieOf(piece)));
			if (isBridged) continue;
			issues.push({
				id: `fall:${marble.id}:${from.hitId}`,
				kind: 'fall',
				severity: 'info',
				marbleId: marble.id,
				title: `${names.marble(marble.id)} falls ${fall < 1 ? `${Math.round(fall * 100)} cm` : `${fall.toFixed(1)} m`} at ${formatClock(from.targetTime)}: a Curved Rail fills that gap`,
				label: 'Long Fall',
				time: from.targetTime,
				target: { ids: [from.pieceId ?? '', marble.id].filter(Boolean), point: from.dot, time: from.targetTime }
			});
		}
	}
	return issues;
}

/**
 * A rest whose rail ends with the note after it further from the shared pace than its limit: "Melody ends 0.37 m under
 * the pace after the rest at 0:57". A tip, since every note still plays; Build Entire Track takes the gap piece that ends
 * closest where none keeps the limit. One marble keeps no shared pace.
 */
function restPaceIssues(project: TProject, result: TSimulationResult, names: TNames): TPreflightIssue[] {
	const { pace } = result;
	if (pace == null || project.marbles.length <= 1) return [];
	const issues: TPreflightIssue[] = [];
	for (const piece of project.track.pieces) {
		const tie = tieOf(piece);
		if (tie == null || (piece.type !== 'rail' && piece.type !== 'tunnel') || soundsHit(piece.type, tie)) continue;
		const hits = project.marbles.find((marble) => marble.id === tie.marbleId)?.hits ?? [];
		const next = hits[hits.findIndex((hit) => hit.id === tie.hitId) + 1];
		const from = result.hits.find((hit) => hit.marbleId === tie.marbleId && hit.hitId === tie.hitId);
		const to = next != null ? result.hits.find((hit) => hit.marbleId === tie.marbleId && hit.hitId === next.id) : undefined;
		if (from == null || to?.dot == null || to.status === 'open') continue;
		const error = to.dot.y - paceAt(pace, to.targetTime);
		if (Math.abs(error) <= pace.limit) continue;
		const off = `${Math.abs(error).toFixed(2)} m ${error < 0 ? 'under' : 'over'} the pace`;
		issues.push({
			id: `pace:${piece.id}`,
			kind: 'pace',
			severity: 'info',
			marbleId: tie.marbleId,
			title: `${names.marble(tie.marbleId)} ends ${off} after the rest at ${formatClock(from.targetTime)}`,
			label: 'Off Pace',
			detail: `No piece for this rest ends within ${pace.limit.toFixed(2)} m of the height the marbles share, so ${names.piece(piece.id)} lands its next note ${off}.`,
			time: from.targetTime,
			target: { ids: [piece.id], point: to.dot, time: from.targetTime }
		});
	}
	return issues;
}

// MARK: - Framing

/** A marble out of frame this many seconds while it plays is a mistake in the film; a shorter miss only a tip */
const LONG_OUT = 1.5;

/**
 * Marbles the automatic camera leaves out of frame while they play, from the same camera track the app's look
 * draws and the film bakes: "Bass out of frame from 0:12.00 for 6 notes". A manual camera lives in Blender, which the
 * app cannot see, so it has none.
 */
function framingIssues(project: TProject, result: TSimulationResult, names: TNames): TPreflightIssue[] {
	const framing = checkFraming(project, result);
	if (framing == null) return [];
	const counts = new Map<string, number>();
	return framing.stretches.flatMap((found, index) => {
		const stretch = builtStretch(found, result.hits);
		if (stretch == null) return [];
		const marble = names.marble(stretch.marbleId);
		const number = (counts.get(stretch.marbleId) ?? 0) + 1;
		counts.set(stretch.marbleId, number);
		const hits = `${stretch.notes.length} ${stretch.notes.length === 1 ? 'note' : 'notes'}`;
		const seconds = (stretch.to - stretch.from).toFixed(1);
		const followed = framing.followed[index] ?? [];
		const others = followed.length ? ` The camera follows ${followed.map((marbleId) => names.marble(marbleId)).join(' and ')} there.` : '';
		return {
			id: `frame:${stretch.marbleId}:${number}`,
			kind: 'framing' as const,
			// A short miss is a tip: the film still reads
			severity: stretch.to - stretch.from >= LONG_OUT ? ('warning' as const) : ('info' as const),
			marbleId: stretch.marbleId,
			title: `${marble} out of frame from ${formatTime(stretch.from)} for ${hits}`,
			listTitle: `${marble} out of frame for ${hits}`,
			detail: `Out of frame for ${seconds} s while it plays, until ${formatTime(stretch.to)}.${others}`,
			time: stretch.from,
			span: { from: stretch.from, to: stretch.to },
			target: cameraTarget(stretch.from)
		};
	});
}

/**
 * What the film's first frame falls short of, in one tip: only facts that can be measured on it, and a person may keep it
 * as it is. A manual camera lives in Blender, which the app cannot see, so it has none.
 */
function openingIssues(project: TProject, result: TSimulationResult): TPreflightIssue[] {
	if (!project.film.camera.auto) return [];
	const track = cachedFollowCameraTrack(project, result, getRenderPreset(project.film.quality).fps);
	const opening = track != null ? measureOpeningFrame(project, result, track) : null;
	if (opening == null) return [];
	const notes = openingFrameNotes(opening);
	if (!notes.length) return [];
	return [
		{
			id: 'opening',
			kind: 'opening',
			severity: 'info',
			title: notes.length === 1 ? 'The first frame has one thing to look at' : `The first frame has ${notes.length} things to look at`,
			detail: `${notes.join(' ')} Keep it if that's what you want.`,
			time: opening.time,
			target: cameraTarget(opening.time)
		}
	];
}

interface TFraming {
	stretches: TFramingStretch[];
	/** Per stretch, the marbles of the marbles in frame at its middle */
	followed: string[][];
}

/** Framing per run and camera settings */
const framings = new WeakMap<TSimulationResult['marbles'], Map<string, TFraming | null>>();

export function checkFraming(project: TProject, result: TSimulationResult): TFraming | null {
	if (!project.film.camera.auto) return null;
	// `renderFps`: the film's frame rate, which the app's look's camera uses too
	const { fps } = getRenderPreset(project.film.quality);
	const key = `${fps}:${JSON.stringify(project.film.camera)}:${project.format.width}x${project.format.height}:${result.duration}`;
	let byKey = framings.get(result.marbles);
	if (byKey == null) {
		byKey = new Map();
		framings.set(result.marbles, byKey);
	}
	const cached = byKey.get(key);
	if (cached !== undefined) return cached;
	const track = cachedFollowCameraTrack(project, result, fps);
	const framing = track != null ? measureFraming(project, result, track, fps) : null;
	if (byKey.size >= 8) byKey.delete(byKey.keys().next().value as string);
	byKey.set(key, framing);
	return framing;
}

function measureFraming(project: TProject, result: TSimulationResult, track: TCameraTrack, fps: number): TFraming {
	const stretches = framingStretches(result, track);
	const followed = stretches.map((stretch) => {
		const time = (stretch.from + stretch.to) / 2;
		const frame = Math.min(track.frameCount - 1, Math.round(time * fps));
		return result.marbles.filter((marble) => marble.marbleId !== stretch.marbleId && marble.samples.length && isInFrame(track, frame, marble, time)).map((marble) => marble.marbleId);
	});
	return { stretches, followed };
}

// MARK: - Text

/** A letter's width over its height in the film's built-in font, about; a Text wider than the frame by this is cut off whatever the font */
const LETTER_WIDTH = 0.55;

/** A Text on the screen wider than the frame on any of its lines. One on the wall is cut off only by where the camera looks, which a person sees */
function screenTextIssues(project: TProject): TPreflightIssue[] {
	const aspect = project.format.width / project.format.height;
	return project.film.decor.flatMap((item) => {
		if (!isScreenText(item) || item.hidden === true) return [];
		const longest = Math.max(...item.text.body.split('\n').map((line) => line.length));
		if (longest * LETTER_WIDTH * item.text.size <= aspect) return [];
		const time = timedSpan(project, item).start;
		return [
			{
				id: `title:${item.id}`,
				kind: 'title' as const,
				severity: 'warning' as const,
				title: `“${item.text.body.split('\n')[0]}” is cut off`,
				detail: 'The Text is wider than the frame. A shorter line or a smaller Size fits it.',
				time,
				target: { ids: [toDecorKey(item.id)], time, workspace: 'film' as const }
			}
		];
	});
}

// MARK: - Decor

/** Decor a marble's path crosses: a tip, since Decor has no hitbox and can never change a hit */
function decorIssues(project: TProject, result: TSimulationResult, names: TNames, blenderObjects: readonly TBlenderObject[]): TPreflightIssue[] {
	return decorOverlaps(project, result, blenderObjects).map((overlap) => {
		const first = overlap.marbles[0];
		const label = overlapLabel(overlap.marbles.map((item) => names.marble(item.marbleId)));
		return {
			id: `decor:${overlap.key}`,
			kind: 'decor' as const,
			severity: 'info' as const,
			title: `${overlap.name}: ${label.charAt(0).toLowerCase()}${label.slice(1)}`,
			detail: `The marble passes over it${first != null ? ` at ${formatTime(first.time)}` : ''}. Decor has no hitbox, so the note stays the same.`,
			label,
			time: first?.time,
			target: { ids: [overlap.key], point: first?.point, time: first?.time, workspace: 'film' as const }
		};
	});
}

// MARK: - Names

interface TNames {
	marble: (id: string) => string;
	piece: (id: string) => string;
}

/**
 * A piece's name as Layers and the timeline show it, which every problem uses too, as Xcode's issues name what the
 * navigator shows: a live Pattern of one piece, a Curved Rail or a Switchback, by its Pattern's name, which is its row and
 * its block; any other piece by its own
 */
export function layerName(project: TProject, pieceId: string): string | undefined {
	const group = project.track.groups.find((item) => item.pattern != null && item.pieceIds.length === 1 && item.pieceIds[0] === pieceId);
	if (group != null) return group.name;
	const piece = project.track.pieces.find((item) => item.id === pieceId);
	return piece == null ? undefined : (piece.name ?? getPieceDefinition(piece.type)?.label ?? piece.type);
}

function createNames(project: TProject): TNames {
	const marbles = new Map(project.marbles.map((marble) => [marble.id, marble.name]));
	const pieces = new Map<string, string>([
		...marbles,
		...project.track.pieces.map((piece): [string, string] => [piece.id, layerName(project, piece.id) ?? piece.type])
	]);
	return { marble: (id) => marbles.get(id) ?? 'Marble', piece: (id) => pieces.get(id) ?? id };
}

/** Framing issues open Film at their time with the Camera selected */
function cameraTarget(time: number): TPreflightTarget {
	return { ids: [CAMERA_KEY], time, workspace: 'film' };
}

function countHits(project: TProject): number {
	return project.marbles.reduce((sum, marble) => sum + marble.hits.length, 0);
}
