import { Err, Ok, type TResult } from 'tuple-result';
import { z } from 'zod';
import { BACKING_ID, SFilm, SGroup, SHit, SMarble, SMarker, SPiece, SProject, SSkin, SSkinTarget, SSong, type TDecor, type TGroup, type THit, tieOf, type TMarble, type TMarker, type TProject, type TSkinTarget, type TSong } from './schema';
import { roundStored } from './format';
import { isOutsideSong, isTrimmed, MIN_SONG_LENGTH } from './song-trim';
import { resolveTime, withTimesKept } from './timing';

// Every edit of a project, an agent's too. One definition per command: its fields here, with an example beside them, and the
// TypeScript type inferred. `add` replaces what has the same ID, `update` changes the named fields and deletes one with
// `null`, `remove` also takes what can't stand without it.

/** A record's fields as an update names them: any of them, and `null` to delete it */
export function patchOf<GShape extends z.ZodRawShape>(record: z.ZodObject<GShape>) {
	const entries = Object.entries(record.shape)
		.filter(([name]) => name !== 'id')
		.map(([name, field]) => [name, (field as z.ZodType).nullable().optional()]);
	return z.strictObject(Object.fromEntries(entries) as { [GName in Exclude<keyof GShape, 'id'>]: z.ZodOptional<z.ZodNullable<GShape[GName]>> });
}

const SUpdateProject = z.strictObject({ type: z.literal('updateProject'), patch: SProject.pick({ title: true, length: true, format: true, gravity: true }).partial().strict() });
const SAddSong = z.strictObject({ type: z.literal('addSong'), song: SSong });
// A song's start changes only by `moveSong`, which takes what is tied to it along (`addSong` of a song already there keeps
// it), and its trim only by `trimSong`, which `trimSongCommands` pairs with the move a start trim makes
const SUpdateSong = z.strictObject({ type: z.literal('updateSong'), songId: z.string(), patch: patchOf(SSong.omit({ start: true, trimStart: true, trimEnd: true })) });
const SMoveSong = z.strictObject({ type: z.literal('moveSong'), songId: z.string(), start: z.number() });
// In seconds of the song's file; null is the file's own start or end
const STrimSong = z.strictObject({ type: z.literal('trimSong'), songId: z.string(), start: z.number().nonnegative().nullable(), end: z.number().positive().nullable() });
const SRemoveSong = z.strictObject({ type: z.literal('removeSong'), songId: z.string() });
// A Marker's time is the film's, 0 or later; tied to a song by `songId` it moves with the song
const SAddMarker = z.strictObject({ type: z.literal('addMarker'), marker: SMarker });
const SUpdateMarker = z.strictObject({ type: z.literal('updateMarker'), markerId: z.string(), patch: patchOf(SMarker) });
const SRemoveMarker = z.strictObject({ type: z.literal('removeMarker'), markerId: z.string() });
const SAddMarble = z.strictObject({ type: z.literal('addMarble'), marble: SMarble });
const SUpdateMarble = z.strictObject({ type: z.literal('updateMarble'), marbleId: z.string(), patch: patchOf(SMarble) });
const SRemoveMarble = z.strictObject({ type: z.literal('removeMarble'), marbleId: z.string() });
const SUpsertHits = z.strictObject({ type: z.literal('upsertHits'), marbleId: z.string(), hits: z.array(SHit) });
// By ID, or every note from `from` (seconds, a note on it included) to `to` (before it); an end left out is the last note
const SRemoveHits = z.strictObject({ type: z.literal('removeHits'), marbleId: z.string(), hitIds: z.array(z.string()).optional(), from: z.number().optional(), to: z.number().optional() });
const SAssignHits = z.strictObject({ type: z.literal('assignHits'), hitIds: z.array(z.string()), marbleId: z.string() });
const SAddPiece = z.strictObject({ type: z.literal('addPiece'), piece: SPiece });
const SUpdatePiece = z.strictObject({ type: z.literal('updatePiece'), pieceId: z.string(), patch: patchOf(SPiece) });
const SRemovePieces = z.strictObject({ type: z.literal('removePieces'), pieceIds: z.array(z.string()) });
const SAddGroup = z.strictObject({ type: z.literal('addGroup'), group: SGroup });
const SUpdateGroup = z.strictObject({ type: z.literal('updateGroup'), groupId: z.string(), patch: patchOf(SGroup) });
const SRemoveGroups = z.strictObject({ type: z.literal('removeGroups'), groupIds: z.array(z.string()) });
const SUpdateFilm = z.strictObject({ type: z.literal('updateFilm'), film: SFilm.partial() });
// What a body or Group wears in the film, its entry in `film.skins`; null takes it away, so it wears its Group's or theme's
const SSetSkin = z.strictObject({ type: z.literal('setSkin'), target: SSkinTarget, skin: SSkin.nullable() });

export const SProjectCommand = z.discriminatedUnion('type', [SUpdateProject, SAddSong, SUpdateSong, SMoveSong, STrimSong, SRemoveSong, SAddMarker, SUpdateMarker, SRemoveMarker, SAddMarble, SUpdateMarble, SRemoveMarble, SUpsertHits, SRemoveHits, SAssignHits, SAddPiece, SUpdatePiece, SRemovePieces, SAddGroup, SUpdateGroup, SRemoveGroups, SUpdateFilm, SSetSkin]);

export type TProjectCommand = z.infer<typeof SProjectCommand>;

/** What each command looks like, as an error shows it to an agent and its guide lists it */
export const PROJECT_COMMAND_EXAMPLES: Record<TProjectCommand['type'], string> = {
	updateProject: "{ type: 'updateProject', patch: { title: 'Name', length: 32, format: { width: 9, height: 16 }, gravity: 0.5 } }",
	addSong: "{ type: 'addSong', song: { id, name, kind: 'audio', path: 'audio/song.wav', start: 1, backing: [] } }",
	updateSong: "{ type: 'updateSong', songId, patch: { tempo: { bpm: 120, beatsPerBar: 4 }, backingSound: 0 } }",
	moveSong: "{ type: 'moveSong', songId, start: 2 }",
	trimSong: "{ type: 'trimSong', songId, start: 12, end: 42 }",
	removeSong: "{ type: 'removeSong', songId }",
	addMarker: "{ type: 'addMarker', marker: { id, name: 'Drop', time: 12.5, songId } }",
	updateMarker: "{ type: 'updateMarker', markerId, patch: { name: 'Chorus', time: 14, songId: null } }",
	removeMarker: "{ type: 'removeMarker', markerId }",
	addMarble: "{ type: 'addMarble', marble: { id, name, labelColor: '#3478f6', sound: 9, radius: 0.012, start: { position: { x, y }, time: 0 }, hits: [] } }",
	updateMarble: "{ type: 'updateMarble', marbleId, patch: { name: 'Melody', start: { position: { x, y }, time: 0 } } }",
	removeMarble: "{ type: 'removeMarble', marbleId }",
	upsertHits: "{ type: 'upsertHits', marbleId, hits: [{ id, time, pitch: 60 }] }",
	removeHits: "{ type: 'removeHits', marbleId, hitIds: [] } or { type: 'removeHits', marbleId, from: 20, to: 30 }",
	assignHits: "{ type: 'assignHits', hitIds: [], marbleId }",
	addPiece: "{ type: 'addPiece', piece: { id, name, type: 'platform', params: {}, angle: 0, place: { kind: 'free', position: { x, y } } } }",
	updatePiece: "{ type: 'updatePiece', pieceId, patch: { angle: 0.2 } }",
	removePieces: "{ type: 'removePieces', pieceIds: [] }",
	addGroup: "{ type: 'addGroup', group: { id, name, pieceIds: [] } }",
	updateGroup: "{ type: 'updateGroup', groupId, patch: { name: 'Bridge', pattern: null } }",
	removeGroups: "{ type: 'removeGroups', groupIds: [] }",
	updateFilm: "{ type: 'updateFilm', film: { quality: 'draft' } }",
	setSkin: "{ type: 'setSkin', target: { kind: 'piece', id }, skin: { assetId: 'platform:gold', fit: 'keep' } } or skin: null"
};

/**
 * Applies a batch of commands as one edit. The result is validated and the revision increases once. Nothing is copied that
 * didn't change, so an unchanged section keeps its identity, and the source project is never touched.
 */
export function applyProjectCommands(project: TProject, commands: TProjectCommand[]): TResult<TProject, Error> {
	let next = project;
	for (const command of commands) {
		const [isApplied, applyErr, applied] = applyCommand(next, command);
		if (!isApplied) return Err(applyErr);
		next = applied;
	}
	const [isTimed, timedErr, timed] = withTimesKept(project, withBodiesOnly(next));
	if (!isTimed) return Err(new Error(`Invalid edit: ${timedErr.message}`));
	next = { ...timed, revision: project.revision + 1 };
	const parsed = SProject.safeParse(next);
	if (!parsed.success) {
		return Err(new Error(`Invalid edit: ${parsed.error.issues[0]?.message ?? 'unknown issue'}`));
	}
	const early = noteBeforeZero(next);
	if (early != null) return Err(new Error(`Invalid edit: note ${early} would be before 0:00. Only a note a song's trimmed start cut off can be.`));
	return Ok(next);
}

/** A note before 0 that no trim cut off: the film has no time before 0 to play it in */
function noteBeforeZero(project: TProject): string | null {
	const isCut = (song: TSong | undefined, hit: THit): boolean => song?.trimStart != null && isOutsideSong(song, hit.time);
	for (const marble of project.marbles) {
		const hit = marble.hits.find((item) => item.time < 0 && !isCut(project.songs.find((song) => song.id === item.songId), item));
		if (hit != null) return hit.id;
	}
	for (const song of project.songs) {
		const hit = song.backing.find((item) => item.time < 0 && !isCut(song, item));
		if (hit != null) return hit.id;
	}
	return null;
}

function applyCommand(project: TProject, command: TProjectCommand): TResult<TProject, Error> {
	switch (command.type) {
		case 'updateProject':
			return Ok({ ...project, ...definedOf(command.patch) });
		case 'addSong': {
			// Added again under its ID a song is replaced, but where it starts is `moveSong`'s, which takes its notes along
			const existing = project.songs.find((song) => song.id === command.song.id);
			if (existing != null && Math.abs(existing.start - command.song.start) > TIME_EPSILON) return Err(new Error(`Song ${existing.id} starts at ${existing.start}; adding it again keeps that start. moveSong moves it with the notes tied to it.`));
			return Ok({ ...project, songs: upsertById(project.songs, { ...command.song, backing: sortHits(command.song.backing) }) });
		}
		case 'updateSong':
			return updateList(project, 'songs', command.songId, command.patch, 'Song');
		case 'moveSong':
			return moveSong(project, command.songId, command.start);
		case 'trimSong':
			return trimSong(project, command.songId, command.start, command.end);
		case 'removeSong':
			// The hits and Markers stay; only their tie to the song goes
			return Ok({
				...project,
				songs: project.songs.filter((song) => song.id !== command.songId),
				marbles: project.marbles.map((marble) => untied(marble, command.songId)),
				markers: project.markers.some((marker) => marker.songId === command.songId) ? project.markers.map((marker) => untiedMarker(marker, command.songId)) : project.markers
			});
		case 'addMarker':
			return withMarker(project, command.marker, true);
		case 'updateMarker': {
			const existing = project.markers.find((marker) => marker.id === command.markerId);
			if (existing == null) return Err(new Error(`Marker ${command.markerId} does not exist`));
			// A tied Marker a trim cut off may lie before 0, as its notes do; only a new time must be 0 or later
			return withMarker(project, patched(existing, command.patch), command.patch.time != null);
		}
		case 'removeMarker':
			if (!project.markers.some((marker) => marker.id === command.markerId)) return Err(new Error(`Marker ${command.markerId} does not exist`));
			return Ok({ ...project, markers: project.markers.filter((marker) => marker.id !== command.markerId) });
		case 'addMarble':
			return Ok({ ...project, marbles: upsertById(project.marbles, { ...command.marble, hits: sortHits(command.marble.hits) }) });
		case 'updateMarble': {
			const patch = command.patch.hits != null ? { ...command.patch, hits: sortHits(command.patch.hits) } : command.patch;
			return updateList(project, 'marbles', command.marbleId, patch, 'Marble');
		}
		case 'removeMarble': {
			// A MIDI song's notes go back to its Backing, as the song still has them; the rest are the marble's and go with it,
			// and so do the pieces tied to them, which can't stand without them
			const marble = project.marbles.find((item) => item.id === command.marbleId);
			const tied = new Set(project.track.pieces.filter((piece) => tieOf(piece)?.marbleId === command.marbleId).map((piece) => piece.id));
			const track = withoutPieces(project.track, tied);
			const returned = marble == null ? [] : backingOnDelete(project, marble);
			return Ok({
				...project,
				songs: returned.length > 0 ? withBacking(project.songs, returned) : project.songs,
				marbles: project.marbles.filter((item) => item.id !== command.marbleId),
				track: { ...track, groups: track.groups.filter((group) => group.marbleId !== command.marbleId) }
			});
		}
		case 'upsertHits': {
			// A note's id is one note's across the marbles and Backing, which selection and assignHits rely on
			const taken = takenHitId(project, command.marbleId, command.hits);
			if (taken != null) return Err(new Error(`Note ${taken} belongs to another marble or to Backing. assignHits moves a note.`));
			if (command.marbleId === BACKING_ID) return Ok({ ...project, songs: withBacking(project.songs, command.hits) });
			const marble = project.marbles.find((item) => item.id === command.marbleId);
			if (marble == null) return Err(new Error(`Marble ${command.marbleId} does not exist`));
			return Ok({ ...project, marbles: upsertById(project.marbles, { ...marble, hits: withHits(marble.hits, command.hits) }) });
		}
		case 'removeHits': {
			const owner = command.marbleId === BACKING_ID ? backingOf(project) : project.marbles.find((item) => item.id === command.marbleId)?.hits;
			if (owner == null) return Err(new Error(`Marble ${command.marbleId} does not exist`));
			const [isNamedOk, namedErr, named] = hitsToRemove(owner, command);
			if (!isNamedOk) return Err(namedErr);
			const removed = new Set(named);
			if (command.marbleId === BACKING_ID) {
				return Ok({ ...project, songs: project.songs.map((song) => (song.backing.some((hit) => removed.has(hit.id)) ? { ...song, backing: song.backing.filter((hit) => !removed.has(hit.id)) } : song)) });
			}
			const marble = project.marbles.find((item) => item.id === command.marbleId);
			if (marble == null) return Err(new Error(`Marble ${command.marbleId} does not exist`));
			return Ok({ ...project, marbles: upsertById(project.marbles, { ...marble, hits: marble.hits.filter((hit) => !removed.has(hit.id)) }) });
		}
		case 'assignHits':
			return assignHits(project, command.hitIds, command.marbleId);
		case 'addPiece':
			return Ok({ ...project, track: { ...project.track, pieces: upsertById(project.track.pieces, command.piece) } });
		case 'updatePiece': {
			const pieces = updatedById(project.track.pieces, command.pieceId, command.patch);
			if (pieces == null) return Err(new Error(`Piece ${command.pieceId} does not exist`));
			return Ok({ ...project, track: { ...project.track, pieces } });
		}
		case 'removePieces':
			return Ok({ ...project, track: withoutPieces(project.track, new Set(command.pieceIds)) });
		case 'addGroup':
			return Ok({ ...project, track: { ...project.track, groups: upsertById<TGroup>(project.track.groups, command.group) } });
		case 'updateGroup': {
			const groups = updatedById(project.track.groups, command.groupId, command.patch);
			if (groups == null) return Err(new Error(`Group ${command.groupId} does not exist`));
			return Ok({ ...project, track: { ...project.track, groups } });
		}
		case 'removeGroups': {
			const removed = new Set(command.groupIds);
			return Ok({ ...project, track: { ...project.track, groups: project.track.groups.filter((group) => !removed.has(group.id)) } });
		}
		case 'setSkin': {
			if (!hasTarget(project, command.target)) return Err(new Error(`${TARGET_NOUNS[command.target.kind]} ${command.target.id} does not exist`));
			const key = targetKey(command.target);
			const others = project.film.skins.filter((entry) => targetKey(entry.target) !== key);
			const skins = command.skin != null ? [...others, { target: command.target, skin: command.skin }] : others;
			return Ok({ ...project, film: { ...project.film, skins } });
		}
		case 'updateFilm': {
			const film = patched(project.film, command.film);
			// The follow camera reads shot markers in time order
			const at = (shot: TProject['film']['camera']['shots'][number]): number => resolveTime(project, shot.time) ?? 0;
			const sorted = command.film.camera != null ? { camera: { ...film.camera, shots: [...film.camera.shots].sort((a, b) => at(a) - at(b)) } } : {};
			return Ok({ ...project, film: { ...film, ...sorted } });
		}
	}
}

const TARGET_NOUNS: Record<TSkinTarget['kind'], string> = { piece: 'Piece', marble: 'Marble', group: 'Group' };

/** A skin target as one string, unique across kinds */
export function targetKey(target: TSkinTarget): string {
	return `${target.kind}:${target.id}`;
}

function hasTarget(project: TProject, target: TSkinTarget): boolean {
	const list = target.kind === 'piece' ? project.track.pieces : target.kind === 'marble' ? project.marbles : project.track.groups;
	return list.some((item) => item.id === target.id);
}

/**
 * The project without what can't stand without its body: a skin entry whose piece, marble or Group is gone, a Decor
 * following a piece or marble that is gone, as `remove` takes what depends on what it removes, and a Decor's `reactsTo`
 * whose marble, Marker or followed body is gone, which then reacts as one that never had it. Run once per batch, so a
 * batch that takes a piece out and puts it back under its ID keeps its skin. The same project when nothing goes.
 */
export function withBodiesOnly(project: TProject): TProject {
	const { skins, decor } = project.film;
	if (!skins.length && !decor.some((item) => item.follows != null || item.reactsTo != null)) return project;
	const ids = { piece: new Set(project.track.pieces.map((piece) => piece.id)), marble: new Set(project.marbles.map((marble) => marble.id)), group: new Set(project.track.groups.map((group) => group.id)) };
	const markerIds = new Set(project.markers.map((marker) => marker.id));
	const keptSkins = skins.filter((entry) => ids[entry.target.kind].has(entry.target.id));
	const gone = new Set(decor.filter((item) => item.follows != null && item.follows.kind !== 'camera' && !ids[item.follows.kind].has(item.follows.id)).map((item) => item.id));
	const isReacting = (item: TDecor): boolean => {
		const reactsTo = item.reactsTo;
		if (reactsTo == null) return true;
		if (reactsTo.kind === 'marker') return markerIds.has(reactsTo.id);
		if (reactsTo.kind === 'marble') return ids.marble.has(reactsTo.id);
		return item.follows != null && item.follows.kind !== 'camera';
	};
	const hasUnreacting = decor.some((item) => !gone.has(item.id) && !isReacting(item));
	if (keptSkins.length === skins.length && gone.size === 0 && !hasUnreacting) return project;
	const decorGroups = gone.size === 0 ? project.film.decorGroups : project.film.decorGroups.flatMap((group) => {
		if (!group.decorIds.some((id) => gone.has(id))) return [group];
		const decorIds = group.decorIds.filter((id) => !gone.has(id));
		return decorIds.length > 0 ? [{ ...group, decorIds }] : [];
	});
	const keptDecor = gone.size === 0 && !hasUnreacting ? decor : decor.filter((item) => !gone.has(item.id)).map((item) => {
		if (isReacting(item)) return item;
		const { reactsTo: _reactsTo, ...rest } = item;
		return rest;
	});
	return { ...project, film: { ...project.film, skins: keptSkins.length === skins.length ? skins : keptSkins, decor: keptDecor, decorGroups } };
}

/** The IDs of the notes `removeHits` takes from `hits`: the ones it names, or those in its range */
export function hitsToRemove(hits: readonly THit[], command: { hitIds?: string[] | undefined; from?: number | undefined; to?: number | undefined }): TResult<string[], Error> {
	const isRange = command.from != null || command.to != null;
	if (command.hitIds != null && isRange) return Err(new Error('removeHits takes hitIds or a range, from and to, not both'));
	if (command.hitIds != null) return Ok(command.hitIds);
	if (!isRange) return Err(new Error('removeHits needs hitIds, or from and to in seconds'));
	const from = command.from ?? Number.NEGATIVE_INFINITY;
	const to = command.to ?? Number.POSITIVE_INFINITY;
	return Ok(hits.filter((hit) => hit.time >= from - TIME_EPSILON && hit.time < to - TIME_EPSILON).map((hit) => hit.id));
}

const MIN_FILM_LENGTH = 0.5;
// An hour, far past any short: much longer and one run of the song outgrows the memory
const MAX_FILM_LENGTH = 3600;

/** The longest a person or an agent can ask a film to be. A longer song brought it past the limit, and it may stay there */
export function longestFilmLength(length: number): number {
	return Math.max(MAX_FILM_LENGTH, length);
}

/** The length a film gets when typed or dragged to `asked` */
export function askedFilmLength(asked: number, length: number): number {
	return Math.min(longestFilmLength(length), Math.max(MIN_FILM_LENGTH, asked));
}

// Hit times are kept to a millionth of a second, so a song moved back and forth comes back to where it was
const TIMES_PER_SECOND = 1e6;
const TIME_EPSILON = 1 / TIMES_PER_SECOND;

/** The song a project makes when it has notes no marble plays and no song yet */
function newNotesSong(): TSong {
	return { id: 'song-notes', name: '', kind: 'midi', start: 0, backing: [] };
}

/** The song that holds Backing: the one that has any, else the MIDI file's, else the first */
export function backingSong(project: Pick<TProject, 'songs'>): TSong | undefined {
	return project.songs.find((song) => song.backing.length > 0) ?? project.songs.find((song) => song.kind === 'midi') ?? project.songs[0];
}

/** The notes no marble plays */
export function backingOf(project: Pick<TProject, 'songs'>): THit[] {
	const holders = project.songs.filter((song) => song.backing.length > 0);
	if (holders.length <= 1) return holders[0]?.backing ?? [];
	return sortHits(holders.flatMap((song) => song.backing));
}

/** The song's meter, known from an imported MIDI file */
export function tempoOf(project: Pick<TProject, 'songs'>): TSong['tempo'] {
	return project.songs.find((song) => song.tempo != null)?.tempo;
}

/** The songs with a row: a song file or Backing notes */
export function shownSongs(project: Pick<TProject, 'songs'>): TSong[] {
	return project.songs.filter((song) => song.path != null || song.backing.length > 0);
}

/** The notes that belong to a song: the hits tied to it, on any marble, and its Backing */
export function hitsOfSong(project: Pick<TProject, 'songs' | 'marbles'>, songId: string): THit[] {
	const backing = project.songs.find((song) => song.id === songId)?.backing ?? [];
	return [...project.marbles.flatMap((marble) => marble.hits.filter((hit) => hit.songId === songId)), ...backing];
}

/** The song a time falls in: the one that started last by then */
export function songPlayingAt(project: Pick<TProject, 'songs'>, time: number): TSong | undefined {
	return shownSongs(project)
		.filter((song) => song.start <= time)
		.sort((a, b) => b.start - a.start)[0];
}

/**
 * The earliest a song can start: no note it plays before 0. A marble that plays only it goes along, released before 0 if
 * need be, already falling as the film opens, as a start trim moves it. A recording may start before 0, which cuts what
 * comes before 0 from the film like trimming a clip; on its own it has no limit here. What a trim leaves outside the song
 * sets no limit.
 */
export function earliestSongStart(project: Pick<TProject, 'songs' | 'marbles'>, songId: string): number {
	const song = project.songs.find((item) => item.id === songId);
	if (song == null) return 0;
	const inside = (hit: THit): boolean => !isOutsideSong(song, hit.time);
	const tied = project.marbles.flatMap((marble) => marble.hits.filter((hit) => hit.songId === songId && inside(hit)).map((hit) => hit.time));
	const room = Math.min(...tied, ...song.backing.filter(inside).map((hit) => hit.time));
	if (Number.isFinite(room)) return song.start - room;
	return (song.kind === 'audio' && song.path != null) || isTrimmed(song) ? Number.NEGATIVE_INFINITY : 0;
}

/** Whether every hit of a marble is tied to the song, so its whole run moves with it */
export function playsOnlySong(marble: Pick<TMarble, 'hits'>, songId: string): boolean {
	return marble.hits.length > 0 && marble.hits.every((hit) => hit.songId === songId);
}

/** What a marble's hits move with: one song, none, or a mix of songs and hits of its own. The tie itself stays per hit. */
export function marbleSong(marble: Pick<TMarble, 'hits'>): TMarbleSong {
	const tied = marble.hits.filter((hit) => hit.songId != null);
	const songIds = [...new Set(tied.flatMap((hit) => hit.songId ?? []))];
	if (!songIds.length) return { kind: 'none' };
	const [songId] = songIds;
	if (songId != null && songIds.length === 1 && tied.length === marble.hits.length) return { kind: 'song', songId };
	return { kind: 'mixed', songIds, tied: tied.length };
}

export type TMarbleSong = { kind: 'none' } | { kind: 'song'; songId: string } | { kind: 'mixed'; songIds: string[]; tied: number };

/** Hits tied to a song, or to none with null. Only the tie changes: they stay where they are in time. */
export function tiedToSong(hits: readonly THit[], songId: string | null): THit[] {
	return hits.map((hit) => {
		const { songId: _songId, ...own } = hit;
		return songId == null ? own : { ...own, songId };
	});
}

/** The name of a change of tie in Edit > Undo */
export function tieLabel(songId: string | null): string {
	return songId == null ? 'Detach from Song' : 'Tie to Song';
}

/**
 * A song at a new start, with its Backing and the hits tied to it. A marble that plays only this song starts that much
 * later too, so its whole run moves and stays on time, its release before 0 if need be (`earliestSongStart`). Hits that
 * aren't tied stay put, so a marble with both changes its run.
 */
function moveSong(project: TProject, songId: string, start: number): TResult<TProject, Error> {
	const song = project.songs.find((item) => item.id === songId);
	if (song == null) return Err(new Error(`Song ${songId} does not exist`));
	const earliest = earliestSongStart(project, songId);
	if (start < earliest - TIME_EPSILON) return Err(new Error(`Song ${songId} can't start before ${roundStored(earliest)}: a note it plays would come before 0. Start it at ${roundStored(earliest)} or later, or trim its start to leave those notes out.`));
	const delta = start - song.start;
	// What the song plays stays at 0 or later; what a trim cut off its start may go before 0 (`earliestSongStart`)
	const shifted = (hit: THit): THit => ({ ...hit, time: shiftedTime(hit.time, delta, !isOutsideSong(song, hit.time)) });
	return Ok({
		...project,
		songs: project.songs.map((item) => (item.id === songId ? { ...item, start, backing: item.backing.map(shifted) } : item)),
		// Markers tied to the song move exactly as its tied notes do
		markers: project.markers.some((marker) => marker.songId === songId) ? sortByTime(project.markers.map((marker) => (marker.songId === songId ? { ...marker, time: shiftedTime(marker.time, delta, !isOutsideSong(song, marker.time)) } : marker))) : project.markers,
		marbles: project.marbles.map((marble) => {
			if (!marble.hits.some((hit) => hit.songId === songId)) return marble;
			const hits = sortHits(marble.hits.map((hit) => (hit.songId === songId ? shifted(hit) : hit)));
			return playsOnlySong(marble, songId) ? { ...marble, hits, start: { ...marble.start, time: shiftedTime(marble.start.time, delta, false) } } : { ...marble, hits };
		})
	});
}

function shiftedTime(time: number, delta: number, isFromZero: boolean): number {
	const shifted = Math.round((time + delta) * TIMES_PER_SECOND) / TIMES_PER_SECOND;
	return isFromZero || Math.abs(shifted) < TIME_EPSILON ? Math.max(0, shifted) : shifted;
}

/** Sets the part of its file a song plays; nothing else moves, as `trimSongCommands` adds the move a start trim makes */
function trimSong(project: TProject, songId: string, start: number | null, end: number | null): TResult<TProject, Error> {
	const song = project.songs.find((item) => item.id === songId);
	if (song == null) return Err(new Error(`Song ${songId} does not exist`));
	if (start != null && end != null && end - start < MIN_SONG_LENGTH - TIME_EPSILON) return Err(new Error(`Song ${songId} would play less than ${MIN_SONG_LENGTH} s: its trimmed end must come at least that long after its trimmed start`));
	const trimmed: TSong = { ...song };
	if (start != null) trimmed.trimStart = start;
	else delete trimmed.trimStart;
	if (end != null) trimmed.trimEnd = end;
	else delete trimmed.trimEnd;
	return Ok({ ...project, songs: project.songs.map((item) => (item.id === songId ? trimmed : item)) });
}

/** The project with a Marker added or replaced by its ID, in time order, tied to a song that exists; a time it is given is 0 or later */
function withMarker(project: TProject, marker: TMarker, isNewTime: boolean): TResult<TProject, Error> {
	if (isNewTime && marker.time < -TIME_EPSILON) return Err(new Error(`Marker ${marker.id} would be before 0:00; a Marker's time is 0 or later`));
	if (marker.songId != null && !project.songs.some((song) => song.id === marker.songId)) return Err(new Error(`Song ${marker.songId} does not exist`));
	return Ok({ ...project, markers: sortByTime(upsertById(project.markers, isNewTime ? { ...marker, time: Math.max(0, marker.time) } : marker)) });
}

function untiedMarker(marker: TMarker, songId: string): TMarker {
	if (marker.songId !== songId) return marker;
	const { songId: _songId, ...free } = marker;
	return free;
}

/** Moves hits from wherever they are to a marble or to Backing (`BACKING_ID`), keeping their IDs */
function assignHits(project: TProject, hitIds: readonly string[], marbleId: string): TResult<TProject, Error> {
	const wanted = new Set(hitIds);
	const isToBacking = marbleId === BACKING_ID;
	if (!isToBacking && !project.marbles.some((marble) => marble.id === marbleId)) return Err(new Error(`Marble ${marbleId} does not exist`));
	const moved: THit[] = [];
	const without = (hits: THit[], songId?: string): THit[] => {
		const found = hits.filter((hit) => wanted.has(hit.id));
		// A note leaving a song's Backing stays tied to that song
		moved.push(...(songId == null ? found : found.map((hit) => ({ ...hit, songId }))));
		return found.length > 0 ? hits.filter((hit) => !wanted.has(hit.id)) : hits;
	};
	const marbles = project.marbles.map((marble) => {
		if (marble.id === marbleId) return marble;
		const hits = without(marble.hits);
		return hits === marble.hits ? marble : { ...marble, hits };
	});
	const songs = isToBacking
		? project.songs
		: project.songs.map((song) => {
				const backing = without(song.backing, song.id);
				return backing === song.backing ? song : { ...song, backing };
			});
	const found = new Set([...moved, ...(isToBacking ? backingOf(project) : (project.marbles.find((marble) => marble.id === marbleId)?.hits ?? []))].map((hit) => hit.id));
	const missing = hitIds.find((id) => !found.has(id));
	if (missing != null) return Err(new Error(`Note ${missing} does not exist`));
	if (isToBacking) return Ok({ ...project, marbles, songs: withBacking(songs, moved) });
	return Ok({ ...project, songs, marbles: marbles.map((marble) => (marble.id === marbleId ? { ...marble, hits: sortHits([...marble.hits, ...moved]) } : marble)) });
}

function updateList(project: TProject, key: 'songs' | 'marbles', id: string, patch: object, noun: string): TResult<TProject, Error> {
	const items = updatedById<{ id: string }>(project[key], id, patch);
	if (items == null) return Err(new Error(`${noun} ${id} does not exist`));
	return Ok({ ...project, [key]: items });
}

function updatedById<GItem extends { id: string }>(items: GItem[], id: string, patch: object): GItem[] | null {
	const index = items.findIndex((item) => item.id === id);
	const existing = items[index];
	if (existing == null) return null;
	const next = [...items];
	next[index] = patched(existing, patch);
	return next;
}

/** The track without these pieces. A Group lists its pieces; one that lost them all is gone with them */
function withoutPieces(track: TProject['track'], removed: ReadonlySet<string>): TProject['track'] {
	const groups = track.groups.flatMap((group) => {
		if (!group.pieceIds.some((id) => removed.has(id))) return [group];
		const pieceIds = group.pieceIds.filter((id) => !removed.has(id));
		return pieceIds.length > 0 ? [{ ...group, pieceIds }] : [];
	});
	return { pieces: track.pieces.filter((piece) => !removed.has(piece.id)), groups };
}

/** The record with a patch's fields; `null` deletes one and an absent or undefined one stays */
export function patched<GItem extends object>(item: GItem, patch: object): GItem {
	const next = { ...item } as Record<string, unknown>;
	for (const [name, value] of Object.entries(patch)) {
		if (value === null) delete next[name];
		else if (value !== undefined) next[name] = value;
	}
	return next as GItem;
}

function definedOf<GPatch extends object>(patch: GPatch): GPatch {
	return Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined)) as GPatch;
}

/** A marble without its hits' tie to a song, the same object when none has one */
function untied(marble: TMarble, songId: string): TMarble {
	if (!marble.hits.some((hit) => hit.songId === songId)) return marble;
	return {
		...marble,
		hits: marble.hits.map((hit) => {
			if (hit.songId !== songId) return hit;
			const { songId: _songId, ...free } = hit;
			return free;
		})
	};
}

/**
 * The notes a deleted marble gives back to Backing: those of a MIDI song, which has them as its own. A recording's notes,
 * its beats or copies of a part's notes, and notes tied to no song are the marble's and go with it.
 */
export function backingOnDelete(project: Pick<TProject, 'songs'>, marble: Pick<TMarble, 'hits'>): THit[] {
	const midi = new Set(project.songs.filter((song) => song.kind === 'midi').map((song) => song.id));
	return marble.hits.filter((hit) => hit.songId != null && hit.pitch != null && midi.has(hit.songId));
}

/**
 * Songs with these notes in Backing: each stays in the song that holds it, or goes to the song it is tied to, or else to
 * `backingSong`. Inside a song's Backing a note needs no tie.
 */
function withBacking(songs: TSong[], hits: readonly THit[]): TSong[] {
	let next = songs;
	for (const { songId, ...hit } of hits) {
		const song = next.find((item) => item.backing.some((note) => note.id === hit.id)) ?? next.find((item) => item.id === songId) ?? backingSong({ songs: next }) ?? newNotesSong();
		next = upsertById(next, { ...song, backing: withHits(song.backing, [hit]) });
	}
	return next;
}

/** The first of `hits` whose id another owner's note has: another marble's, or Backing's for a marble */
function takenHitId(project: TProject, ownerId: string, hits: readonly THit[]): string | undefined {
	const others = project.marbles.filter((marble) => marble.id !== ownerId).flatMap((marble) => marble.hits);
	const backing = ownerId === BACKING_ID ? [] : project.songs.flatMap((song) => song.backing);
	const elsewhere = new Set([...others, ...backing].map((hit) => hit.id));
	return hits.find((hit) => elsewhere.has(hit.id))?.id;
}

function withHits(hits: THit[], added: readonly THit[]): THit[] {
	let next = hits;
	for (const hit of added) next = upsertById(next, hit);
	return sortHits(next);
}

function upsertById<GItem extends { id: string }>(items: GItem[], item: GItem): GItem[] {
	const index = items.findIndex((existing) => existing.id === item.id);
	if (index < 0) return [...items, item];
	const next = [...items];
	next[index] = item;
	return next;
}

function sortHits(hits: THit[]): THit[] {
	return sortByTime(hits);
}

function sortByTime<GItem extends { time: number }>(items: GItem[]): GItem[] {
	return [...items].sort((a, b) => a.time - b.time);
}

/** The project with a marble released at `time`, staying where it is: a what-if while its start is dragged, and a fit's release */
export function withMarbleStart(project: TProject, marbleId: string, time: number): TProject {
	return { ...project, marbles: project.marbles.map((marble) => (marble.id === marbleId ? { ...marble, start: { ...marble.start, time } } : marble)) };
}
