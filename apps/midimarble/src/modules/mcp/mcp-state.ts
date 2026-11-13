import { PATTERN_KINDS, PATTERNS, patternSpan, problemSummary, type TExportPreflight } from '@/modules/building';
import { bodyLook, ownSkin, resolveTheme, imageLayer, keyLightLayer, wallLayer, wornSkinId, type TSkinned } from '@/modules/scene';
import type { TPiece, TProject, TSong, TTimed } from '@/modules/project';
import { DEFAULT_GRAVITY, isPatternGroup, isTimeAnchor, resolveTime, timedSpan, isTrimmed, notesOutsideSong, shownSongs, songPlayedPart, noteName, parseDecorKey, parseHitKey, parseLightKey, parseShotKey, toDecorKey, toHitKey, backingOf, tempoOf, tieOf } from '@/modules/project';
import type { TSimulationResult } from '@/modules/simulation';
import { hasSong, partNotesTakenBy, takenCount } from '@/modules/music';

// The compact words `get_state` and every edit's reply give an agent, built from the same problem model as the hit
// summary in the window.

const MAX_PROBLEMS = 20;
/** What each row of a marble's `hitList` holds; x and y are the hit's dot, null while the marble has not got there */
const HIT_COLUMNS = ['hitId', 'time', 'note', 'status', 'x', 'y', 'songId'];
const MAX_PIECES = 200;

export interface THitReport {
	/** The hit summary as the window words it: "12 of 40 hits on time" */
	hits: string;
	/** False while the run is still updating */
	isCurrent: boolean;
	problems: { title: string; detail?: string; time?: number; hit?: string }[];
	/** What every hit plays through but the film shows badly, such as a long fall */
	tips?: string[];
}

export function hitReport(preflight: TExportPreflight): THitReport {
	const summary = problemSummary(preflight);
	const tips = preflight.issues.filter((issue) => issue.kind === 'fall' || issue.kind === 'pace' || issue.kind === 'outside').slice(0, MAX_PROBLEMS).map((issue) => issue.title);
	return {
		...(tips.length > 0 ? { tips } : {}),
		hits: summary.label,
		isCurrent: summary.state !== 'pending',
		problems: summary.problems.slice(0, MAX_PROBLEMS).map((issue) => ({
			title: issue.title,
			...(issue.detail != null ? { detail: issue.detail } : {}),
			...(issue.time != null ? { time: round(issue.time) } : {})
		}))
	};
}

/**
 * A trimmed song's trim: `trim`, the part of the file it plays in the file's seconds (null at the file's own edge),
 * `plays`, where that lies on the timeline, and `notesOutside`, the marbles' notes the trim left outside, kept and
 * silent. Nothing for a song that plays its whole file.
 */
function songTrim(project: TProject, song: TSong): Record<string, unknown> {
	if (!isTrimmed(song)) return {};
	const part = songPlayedPart(project, song);
	const outside = notesOutsideSong(project, song.id).reduce((sum, item) => sum + item.hits.length, 0);
	return {
		trim: { start: song.trimStart ?? null, end: song.trimEnd ?? null },
		...(part != null && Number.isFinite(part.to) ? { plays: { from: round(song.start + part.from), to: round(song.start + part.to) } } : {}),
		...(outside > 0 ? { notesOutside: outside } : {})
	};
}

/**
 * Which notes and pieces `get_state` shows: one marble's, those from `from` seconds (on it included) to before `to`, and
 * of each marble's `hitList` the rows from `offset`, at most `limit`. Empty shows them all
 */
export interface TStateRange {
	marbleId?: string;
	from?: number;
	to?: number;
	offset?: number;
	limit?: number;
}

function isInRange(range: TStateRange, time: number): boolean {
	return time >= (range.from ?? Number.NEGATIVE_INFINITY) && time < (range.to ?? Number.POSITIVE_INFINITY);
}

function isPaged(range: TStateRange): boolean {
	return range.from != null || range.to != null || range.offset != null || range.limit != null;
}

/**
 * Every track piece in short, for placing things beside them without the notes: its place on the wall from the run,
 * its angle, a platform's length, the note it plays or follows with its time, and its Group. With a range, the pieces of
 * that marble's notes in it, and free pieces only without a time range
 */
export function piecesState(project: TProject, result: TSimulationResult | null, range: TStateRange = {}): Record<string, unknown>[] {
	const resolved = new Map(result?.pieces.map((piece) => [piece.pieceId, piece]) ?? []);
	const groupOf = new Map(project.track.groups.flatMap((group) => group.pieceIds.map((pieceId) => [pieceId, group.id] as const)));
	const timeOf = (marbleId: string, hitId: string): number | undefined => project.marbles.find((marble) => marble.id === marbleId)?.hits.find((hit) => hit.id === hitId)?.time;
	const isTimed = range.from != null || range.to != null;
	return project.track.pieces.flatMap((piece) => {
		const tie = tieOf(piece);
		const time = tie != null ? timeOf(tie.marbleId, tie.hitId) : undefined;
		if (range.marbleId != null && tie?.marbleId !== range.marbleId) return [];
		if (isTimed && (time == null || !isInRange(range, time))) return [];
		const pose = resolved.get(piece.id)?.position ?? (piece.place.kind === 'free' ? piece.place.position : null);
		const length = piece.params['length'];
		const groupId = groupOf.get(piece.id);
		return [{ id: piece.id, name: piece.name ?? null, type: piece.type, place: piece.place.kind, ...(pose != null ? { x: round(pose.x), y: round(pose.y) } : {}), angle: round(piece.angle), ...(length != null ? { length: round(length) } : {}), ...(tie != null ? { marbleId: tie.marbleId, hitId: tie.hitId } : {}), ...(time != null ? { time: round(time) } : {}), ...(groupId != null ? { groupId } : {}) }];
	});
}

/** A body's skin by id, only when it isn't its theme's: its own or its Group's */
function shownSkin(project: TProject, body: TSkinned): { skin?: string } {
	const look = bodyLook(project, body);
	const id = wornSkinId(project, body);
	return look.isThemeSkin && id === look.skin ? {} : { skin: id };
}

/** Every Decor item with its ID, for `addDecor`, `updateDecor` and `removeDecor`; one following a body or the camera names it, its x and y then from it */
/**
 * In and Out as stored, seconds or an anchor (`{ markerId, offset }`, `{ hitId, offset }`), and beside an anchor the seconds
 * it stands at now, `inSeconds` and `outSeconds`
 */
export function timingState(project: TProject, item: TTimed): Record<string, unknown> {
	const span = timedSpan(project, item);
	return {
		...(item.in != null ? { in: item.in } : {}),
		...(isTimeAnchor(item.in) ? { inSeconds: span.start } : {}),
		...(item.out != null ? { out: item.out } : {}),
		...(isTimeAnchor(item.out) ? { outSeconds: span.end } : {})
	};
}

export function decorItemsState(project: TProject): Record<string, unknown>[] {
	return project.film.decor.map((item) => ({ id: item.id, name: item.name, source: item.source, ...(item.follows != null ? { follows: item.follows } : {}), x: round(item.position.x), y: round(item.position.y), scale: item.scale, rotation: item.rotation, ...(item.text != null ? { text: item.text.body, ...(item.text.screen != null ? { place: 'screen', style: item.text.screen.style, size: item.text.size, ...(item.text.screen.plate === true ? { plate: true } : {}) } : { place: 'wall' }) } : {}), ...timingState(project, item), ...(item.hidden === true ? { hidden: true } : {}) }));
}

/** The project in short. Hit keys in `openHits` work for `select` and `placePiece`. */
export function projectState(project: TProject, result: TSimulationResult | null, view: { path: string | null; workspace: string; selection: readonly TSelectedItem[]; playhead: number; isPlaying: boolean; agentFolder: string | null; agentFolderNote?: string; themes?: { id: string; name: string; description: string | null; pack: string }[]; packs?: string[]; references: { images: number; text: string }; building?: unknown; lastBuild?: unknown; problems: TExportPreflight }, range: TStateRange = {}): Record<string, unknown> {
	const film = project.film;
	const theme = resolveTheme(film);
	const wall = wallLayer(film);
	const light = keyLightLayer(film);
	const image = imageLayer(film);
	const resolved = new Map(result?.pieces.map((piece) => [piece.pieceId, piece]) ?? []);
	const pieces = project.track.pieces;
	const countBy = (values: string[]): Record<string, number> => {
		const counts: Record<string, number> = {};
		for (const value of values) counts[value] = (counts[value] ?? 0) + 1;
		return counts;
	};
	const hits = result?.hits ?? [];
	return {
		patterns: PATTERN_KINDS.map((kind) => ({ kind, name: PATTERNS[kind].label, takes: PATTERNS[kind].takes, does: PATTERNS[kind].title })),
		project: { title: project.title, path: view.path, revision: project.revision, length: round(project.length), format: project.format },
		// Gravity: a share of Earth's gravity for every marble
		gravity: { value: project.gravity, default: DEFAULT_GRAVITY, range: [0.05, 2] },
		...(view.building != null ? { building: view.building } : {}),
		...(view.lastBuild != null ? { lastBuild: view.lastBuild } : {}),
		agentFolder: view.agentFolder,
		...(view.agentFolderNote != null ? { agentFolderNote: view.agentFolderNote } : {}),
		references: view.references,
		workspace: view.workspace,
		playhead: round(view.playhead),
		isPlaying: view.isPlaying,
		selection: view.selection,
		song: hasSong(project) ? { songs: shownSongs(project).map((song) => ({ id: song.id, name: song.name, kind: song.kind, start: song.start, ...songTrim(project, song), backingNotes: song.backing.length, ...(song.backingSound != null ? { backingSound: song.backingSound } : {}), ...songParts(project, song), ...songPhrases(project, song) })), backingNotes: backingOf(project).length, tempo: tempoOf(project) ?? null } : null,
		// Named moments in time order; one with a songId moves with that song
		markers: project.markers.map((marker) => ({ id: marker.id, name: marker.name, time: round(marker.time), ...(marker.songId != null ? { songId: marker.songId } : {}) })),
		marbles: project.marbles.flatMap((marble) => {
			if (range.marbleId != null && marble.id !== range.marbleId) return [];
			const own = hits.filter((hit) => hit.marbleId === marble.id);
			const inTime = marble.hits.filter((hit) => isInRange(range, hit.time));
			const offset = range.offset ?? 0;
			const shown = inTime.slice(offset, range.limit != null ? offset + range.limit : undefined);
			return {
				marbleId: marble.id,
				name: marble.name,
				labelColor: marble.labelColor,
				radius: marble.radius,
				...shownSkin(project, marble),
				start: marble.start.position,
				releasedAt: marble.start.time,
				...(marble.build != null ? { build: marble.build } : {}),
				hits: marble.hits.length,
				onTime: own.filter((hit) => hit.status === 'onTime').length,
				nextOpen: own.filter((hit) => hit.status === 'open').slice(0, 3).map((hit) => ({ hitId: hit.hitId, time: round(hit.targetTime), hasDot: hit.dot != null })),
				hitColumns: HIT_COLUMNS,
				hitList: shown.map((hit) => {
					const run = own.find((item) => item.hitId === hit.id);
					return [hit.id, round(hit.time), hit.pitch != null ? noteName(hit.pitch) : null, run?.status ?? 'open', run?.dot != null ? round(run.dot.x) : null, run?.dot != null ? round(run.dot.y) : null, hit.songId ?? null];
				}),
				// Which rows a paged hitList holds: from `offset`, `shown` of the `of` rows the time range leaves
				...(isPaged(range) ? { hitListPage: { offset, shown: shown.length, of: inTime.length } } : {})
			};
		}),
		...hitReport(view.problems),
		layers: {
			pieceCounts: countBy(pieces.map((piece) => piece.type ?? 'piece')),
			pieces: pieces.slice(0, MAX_PIECES).map((piece) => {
				const pose = resolved.get(piece.id);
				return {
					id: piece.id,
					name: piece.name,
					type: piece.type,
					...(pose != null ? { x: round(pose.position.x), y: round(pose.position.y) } : {}),
					...(tieOf(piece) != null ? { hitId: tieOf(piece)?.hitId } : {}),
					angle: round(piece.angle),
					params: piece.params ?? {},
					...shownSkin(project, piece)
				};
			}),
			...(pieces.length > MAX_PIECES ? { piecesLeftOut: pieces.length - MAX_PIECES } : {}),
			// Track's Groups by groupId, which flattenPattern takes, and their pieceIds, which applySkin's ids take to dress a section
			groups: project.track.groups.map((group) => {
				const marble = project.marbles.find((item) => item.id === group.marbleId);
				const span = isPatternGroup(group) && marble != null ? patternSpan(marble, group) : null;
				return {
					groupId: group.id,
					name: group.name,
					kind: group.pattern?.kind ?? 'group',
					...(group.marbleId != null ? { marbleId: group.marbleId } : {}),
					...(group.pattern != null ? { hitIds: group.pattern.hitIds } : {}),
					...(span != null ? { from: round(span.from), to: round(span.to) } : {}),
					...(ownSkin(film, { kind: 'group', id: group.id })?.assetId != null ? { skin: ownSkin(film, { kind: 'group', id: group.id })?.assetId } : {}),
					pieceIds: group.pieceIds
				};
			}),
			lights: film.lights.added.length,
			// Text is Decor, on the wall or on the screen: under decor.texts
		},
		// A shot at a note or a Marker shows its anchor as `time` and, beside it, the seconds it stands at now
		camera: { ...film.camera, shots: film.camera.shots.map((shot) => (isTimeAnchor(shot.time) ? { ...shot, seconds: resolveTime(project, shot.time) } : shot)) },
		// What the film uses, and in `own` what this project changed on top of its theme
		wall: { color: wall.color, backgroundColor: wall.backgroundColor, kind: wall.kind, own: wall.own },
		lights: { key: { color: light.color, strength: light.strength, side: light.side, height: light.height, softness: light.softness }, own: film.lights ?? {} },
		// The whole frame after the render, and in `own` what this project set on top of its theme
		image: { exposure: image.exposure, bloom: image.bloom, own: image.own },
		// What bodies and Groups wear over the theme: a body's own entry over its Group's over the theme's part
		skins: film.skins,
		theme: { id: theme.id, name: theme.name, base: theme.base, ...(theme.glowColor != null ? { glowColor: theme.glowColor } : {}), ...(theme.pack != null ? { pack: theme.pack.packName } : {}), parts: Object.fromEntries(Object.entries(theme.parts).map(([element, part]) => [element, part.skin])) },
		// Every theme of every Pack on this Mac, which applyTheme wears by id; list_commands.themes adds each Pack's look notes
		...(view.themes != null ? { themes: view.themes } : {}),
		// The Packs on this Mac: the ones the app comes with, always, and the imported ones
		...(view.packs != null ? { packs: view.packs } : {}),
		decor: {
			count: film.decor.length,
			sources: countBy(film.decor.map((item) => item.source)),
			// Text, on the wall at x and y or on the screen in a style: its key works in args.select, and updateDecor changes it
			// like any Decor
			texts: film.decor.flatMap((item) =>
				item.text != null
					? [{ key: toDecorKey(item.id), id: item.id, text: item.text.body, ...(item.text.screen != null ? { place: 'screen', style: item.text.screen.style } : { place: 'wall', x: round(item.position.x), y: round(item.position.y) }), ...timingState(project, item) }]
					: []
			),
			// Arrays, Scatters and plain Groups by groupId, which decorArray, decorScatter and flattenPattern take
			patterns: film.decorGroups.map((group) => ({ groupId: group.id, name: group.name, items: group.decorIds.length, ...(group.pattern != null ? { pattern: group.pattern } : {}) }))
		},
		quality: film.quality
	};
}

/** Bars a phrase usually holds, which a cut or a section's caption lands on */
const PHRASE_BARS = 4;
/** How early a played note may come and still belong to the bar it starts */
const BAR_LEEWAY = 0.05;

/**
 * A split recording's parts: each with how many notes it suggests, how many of them a marble plays (`taken`, a marble's
 * note tied to the song within 20 ms, of the same pitch, or none for the drums) and which marbles. None for a song not split.
 */
export function songParts(project: Pick<TProject, 'marbles'>, song: TSong): { parts: { id: string; name: string; kind: string; notes: number; taken: number; takenBy: Record<string, number> }[] } | Record<string, never> {
	if (song.parts == null || !song.parts.length) return {};
	return {
		parts: song.parts.map((part) => {
			const marbles = partNotesTakenBy(project, song, part);
			const takenBy: Record<string, number> = {};
			for (const marble of marbles) if (marble != null) takenBy[marble.id] = (takenBy[marble.id] ?? 0) + 1;
			return { id: part.id, name: part.name, kind: part.kind, notes: part.notes.length, taken: takenCount(marbles), takenBy };
		})
	};
}

/**
 * A song's phrases from its tempo, as timeline seconds: 4 bars each from the song's start, which is the MIDI file's
 * first bar line, up to its last note. `notes` counts the marbles' notes in each. None for a song without a tempo
 */
export function songPhrases(project: Pick<TProject, 'marbles'>, song: TSong): { barSeconds: number; phrases: { from: number; to: number; notes: number }[] } | Record<string, never> {
	if (song.tempo == null) return {};
	const barSeconds = (song.tempo.beatsPerBar * 60) / song.tempo.bpm;
	const played = project.marbles.flatMap((marble) => marble.hits.filter((hit) => hit.songId === song.id).map((hit) => hit.time));
	const last = Math.max(...played, ...song.backing.map((hit) => hit.time));
	const phraseSeconds = barSeconds * PHRASE_BARS;
	const phrases: { from: number; to: number; notes: number }[] = [];
	for (let from = song.start; from - BAR_LEEWAY <= last; from += phraseSeconds) {
		const to = from + phraseSeconds;
		phrases.push({ from: round(from), to: round(to), notes: played.filter((time) => time >= from - BAR_LEEWAY && time < to - BAR_LEEWAY).length });
	}
	return { barSeconds: round(barSeconds), phrases };
}

/**
 * What's selected, resolved so an agent can act on it: what the person means by "this". `key` works in `args.select`.
 * Empty means the Scene: nothing in particular.
 */
export function resolveSelection(project: TProject, result: TSimulationResult | null, selection: readonly string[]): TSelectedItem[] {
	return selection.map((key) => {
		const hit = parseHitKey(key);
		if (hit != null) return resolveHit(project, result, key, hit.marbleId, hit.hitId);
		const piece = project.track.pieces.find((item) => item.id === key);
		if (piece != null) {
			const pose = pieceInForm(result, piece);
			const link = tieOf(piece) ?? result?.hits.find((item) => item.pieceId === piece.id);
			const played = link != null ? resolveHit(project, result, toHitKey(link.marbleId, link.hitId), link.marbleId, link.hitId) : null;
			return { kind: 'piece', key, ...pose, params: piece.params ?? {}, hit: played != null ? { key: played.key, marbleId: played.marbleId, hitId: played.hitId, marble: played.marble, time: played.time, note: played.note, status: played.status } : null };
		}
		const marble = project.marbles.find((item) => item.id === key);
		if (marble != null) {
			const { id: marbleId, radius } = marble;
			const hits = result?.hits.filter((item) => item.marbleId === marbleId) ?? [];
			return { kind: 'marble', key, id: marbleId, marbleId, name: marble.name, labelColor: marble.labelColor, radius, hits: marble.hits.length, onTime: hits.filter((item) => item.status === 'onTime').length };
		}
		const lightId = parseLightKey(key);
		if (lightId != null) return { kind: 'light', key, id: lightId };
		const decorId = parseDecorKey(key);
		if (decorId != null) {
			const decor = project.film.decor.find((item) => item.id === decorId);
			return { kind: 'decor', key, id: decorId, ...(decor != null ? { source: decor.source, x: round(decor.position.x), y: round(decor.position.y) } : {}) };
		}
		const shotId = parseShotKey(key);
		if (shotId != null) return { kind: 'shot', key, id: shotId };
		return { kind: 'layer', key };
	});
}

function resolveHit(project: TProject, result: TSimulationResult | null, key: string, marbleId: string, hitId: string): TSelectedHit {
	const marble = project.marbles.find((item) => item.id === marbleId);
	const hit = marble?.hits.find((item) => item.id === hitId);
	const run = result?.hits.find((item) => item.marbleId === marbleId && item.hitId === hitId);
	const platform = project.track.pieces.find((piece) => piece.id === run?.pieceId || (tieOf(piece)?.marbleId === marbleId && tieOf(piece)?.hitId === hitId));
	return {
		kind: 'hit',
		key,
		marbleId,
		hitId,
		marble: marble?.name ?? null,
		time: round(hit?.time ?? run?.targetTime ?? 0),
		note: hit?.pitch != null ? noteName(hit.pitch) : null,
		status: run?.status ?? 'open',
		dot: run?.dot != null ? { x: round(run.dot.x), y: round(run.dot.y) } : null,
		platform: platform != null ? pieceInForm(result, platform) : null
	};
}

/** A piece's id, name, place, angle in radians and length, each only when it has one */
function pieceInForm(result: TSimulationResult | null, piece: TPiece): TSelectedPiece {
	const position = result?.pieces.find((item) => item.pieceId === piece.id)?.position;
	const { angle } = piece;
	const length = piece.params['length'];
	return {
		id: piece.id,
		name: piece.name ?? null,
		type: piece.type,
		...(position != null ? { x: round(position.x), y: round(position.y) } : {}),
		angle: round(angle),
		...(length != null ? { length: round(length) } : {})
	};
}

interface TSelectedPiece {
	id: string;
	name: string | null;
	type: string | null;
	x?: number;
	y?: number;
	angle?: number;
	length?: number;
}

interface TSelectedHit {
	kind: 'hit';
	key: string;
	marbleId: string;
	hitId: string;
	marble: string | null;
	time: number;
	note: string | null;
	status: string;
	dot: { x: number; y: number } | null;
	platform: TSelectedPiece | null;
}

export type TSelectedItem = TSelectedHit | ({ kind: string; key: string } & Record<string, unknown>);

function round(value: number): number {
	return Math.round(value * 1000) / 1000;
}
