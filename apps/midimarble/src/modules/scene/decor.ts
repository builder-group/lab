import { roundStored, createId, isTimeAnchor, resolvedTiming, resolveTime, timedSpan, type TDecor, type TDecorFollows, type TDecorWash, type TFilm, type TMadeInBlender, type TProject, type TProjectCommand, type TSnowfall, type TVec2, parseDecorKey, parseGroupKey, toDecorKey, toMadeInBlenderKey } from '@/modules/project';
import { trajectoryAt, type TSimulationResult } from '@/modules/simulation';
import { decorExtent, decorItem, isOnWall, isTextDecor } from './decor-catalog';
import { effectDefaults } from './decor-effects';
import { sceneReaction, type TSceneBurst, type TScenePulse } from './decor-reactions';
import type { TSceneTriggers } from './triggers';
import { cachedObstacleField, distanceToBox, isBoxClear, pathOverlaps, type TWallBox } from './decor-clearance';

// Decor: the decorations of the film in `film.decor`, one layer each. They have no hitbox, so nothing here can change
// a hit. The Blender file may hold more: objects the user added there, listed as Made in Blender, which the app never
// moves or deletes and only hides and times.

// MARK: - Made in Blender

/** An object in the Blender file the app doesn't own, as the worker reports it */
export interface TBlenderObject {
	name: string;
	/** Its bounds on the wall in meters at the time of the report */
	bounds: { minX: number; minY: number; maxX: number; maxY: number };
}

export function madeInBlenderLayer(film: Pick<TFilm, 'madeInBlender'>, name: string): TMadeInBlender {
	return film.madeInBlender.find((item) => item.name === name) ?? { name };
}

/** Sets In, Out or Hidden on a Blender object; a value of null clears it. An entry that sets nothing goes away. */
export function madeInBlenderCommands(project: TProject, name: string, patch: { in?: TMadeInBlender['in'] | null; out?: TMadeInBlender['out'] | null; hidden?: boolean | null }): TProjectCommand[] {
	const merged: Record<string, unknown> = { ...madeInBlenderLayer(project.film, name), ...patch };
	const entry = Object.fromEntries(Object.entries(merged).filter(([key, value]) => value != null && (key !== 'hidden' || value === true))) as TMadeInBlender;
	const others = project.film.madeInBlender.filter((item) => item.name !== name);
	const list = Object.keys(entry).length > 1 ? [...others, entry] : others;
	if (JSON.stringify(list) === JSON.stringify(project.film.madeInBlender)) return [];
	return [{ type: 'updateFilm', film: { madeInBlender: list } }];
}

// MARK: - Layers

export function decorList(film: Pick<TFilm, 'decor'>): TDecor[] {
	return film.decor;
}

function findDecor(film: Pick<TFilm, 'decor'>, id: string): TDecor | undefined {
	return film.decor.find((item) => item.id === id);
}

/** The Decor a selection holds: its items, and with `film` the items of a Group or Pattern selected whole */
export function selectedDecorIds(selection: readonly string[], film?: Pick<TFilm, 'decorGroups'>): string[] {
	const ids = selection.flatMap((key) => parseDecorKey(key) ?? film?.decorGroups.find((group) => parseGroupKey(key) === group.id)?.decorIds ?? []);
	return [...new Set(ids)];
}

export function setDecorList(decor: TDecor[]): TProjectCommand[] {
	return [{ type: 'updateFilm', film: { decor } }];
}

/** The next free name: "Star", "Star 2", "Star 3" */
function nextDecorName(label: string, taken: readonly string[]): string {
	if (!taken.includes(label)) return label;
	let index = 2;
	while (taken.includes(`${label} ${index}`)) index++;
	return `${label} ${index}`;
}

/** A library item as Add Decor and Scatter Decor take it: a built-in item or an asset the project holds */
export interface TDecorSource {
	source: string;
	label: string;
	footprint?: { x: number; y: number };
}

/** A built-in item's `TDecorSource` */
export function builtInSource(source: string): TDecorSource {
	return { source, label: decorItem(source)?.label ?? source };
}

/** An accepted or imported decoration: `width` and `height` in its manifest's fitted parameters give its size */
export function assetDecorSource(id: string, label: string, fitted: Record<string, number> | undefined): TDecorSource {
	const [width, height] = [fitted?.['width'], fitted?.['height']];
	return { source: `assets/${id}/asset.blend`, label, ...(width != null && height != null && width > 0 && height > 0 ? { footprint: { x: width / 2, y: height / 2 } } : {}) };
}

/** Makes a decoration at a wall point, at scale 1, flat on the wall and shown for the whole film */
export function newDecor(source: TDecorSource, point: TVec2, taken: readonly string[]): TDecor {
	return {
		id: createId('decor'),
		name: nextDecorName(source.label, taken),
		source: source.source,
		position: { x: roundStored(point.x), y: roundStored(point.y) },
		scale: 1,
		rotation: 0,
		...(source.footprint != null ? { footprint: source.footprint } : {}),
		...effectDefaults(source.source)
	};
}

/** A new decoration at a wall point, or following a body at that offset from it */
export function addDecorCommands(project: TProject, source: TDecorSource, point: TVec2, follows?: { kind: 'piece' | 'marble'; id: string }): { commands: TProjectCommand[]; decorId: string } {
	const list = decorList(project.film);
	const made = newDecor(source, point, list.map((item) => item.name));
	const decor = follows != null ? { ...made, follows } : made;
	return { commands: setDecorList([...list, decor]), decorId: decor.id };
}

export function updateDecorCommands(project: TProject, ids: readonly string[], patch: Partial<Omit<TDecor, 'id' | 'hidden'>> & { hidden?: boolean }): TProjectCommand[] {
	const list = decorList(project.film);
	if (!list.some((item) => ids.includes(item.id))) return [];
	return setDecorList(
		list.map((item) => {
			if (!ids.includes(item.id)) return item;
			const next: TDecor = { ...item, ...patch };
			if (next.hidden !== true) delete next.hidden;
			if (next.labelColor == null) delete next.labelColor;
			return next;
		})
	);
}

/** Deletes decorations, and from their Groups and Patterns too; a Group left empty goes */
export function deleteDecorCommands(project: TProject, ids: readonly string[]): TProjectCommand[] {
	const list = decorList(project.film);
	const kept = list.filter((item) => !ids.includes(item.id));
	if (kept.length === list.length) return [];
	const groups = project.film.decorGroups.flatMap((group) => {
		const decorIds = group.decorIds.filter((id) => !ids.includes(id));
		return decorIds.length === 0 ? [] : [decorIds.length === group.decorIds.length ? group : { ...group, decorIds }];
	});
	return [{ type: 'updateFilm', film: { decor: kept, ...(groups.length !== project.film.decorGroups.length || groups.some((group, index) => group !== project.film.decorGroups[index]) ? { decorGroups: groups } : {}) } }];
}

/** How far a copy lands from its original, right and down on the wall in meters */
const DUPLICATE_OFFSET = { x: 0.03, y: -0.03 };

/** Duplicate: copies a little right of and below the originals, as one edit. A copy stands on its own, in no Group or Pattern */
export function duplicateDecorCommands(project: TProject, ids: readonly string[]): { commands: TProjectCommand[]; decorIds: string[] } {
	return pasteDecorCommands(project, decorList(project.film).filter((item) => ids.includes(item.id)));
}

/** The seconds an anchored In or Out of a kept Decor stood at when it was copied, by Decor ID */
export type TKeptDecorTimes = Readonly<Record<string, { in?: number; out?: number }>>;

/**
 * Copies of these decorations, from this project or kept by ⌘C, with the next free names and a small offset. What a copy
 * points at may be gone by now, or never was in this project: an In or Out at a missing note or Marker becomes the seconds
 * in `times`, and Moves With and Reacts To a missing body or Marker are left out. `changed` names the copies that lost one.
 */
export function pasteDecorCommands(project: TProject, items: readonly TDecor[], times: TKeptDecorTimes = {}): { commands: TProjectCommand[]; decorIds: string[]; changed: string[] } {
	const list = decorList(project.film);
	const names = list.map((item) => item.name);
	const changed: string[] = [];
	const copies = items.map((item) => {
		const name = nextDecorName(item.name.replace(/ \d+$/, ''), names);
		names.push(name);
		const standing = standingDecor(project, item, times[item.id] ?? {});
		if (standing !== item) changed.push(name);
		return { ...standing, id: createId('decor'), name, position: { x: roundStored(item.position.x + DUPLICATE_OFFSET.x), y: roundStored(item.position.y + DUPLICATE_OFFSET.y) } };
	});
	return { commands: copies.length > 0 ? setDecorList([...list, ...copies]) : [], decorIds: copies.map((copy) => copy.id), changed };
}

/** `item` without what it points at that `project` doesn't have; the same item when all of it is there */
function standingDecor(project: TProject, item: TDecor, seconds: { in?: number; out?: number }): TDecor {
	const next: TDecor = { ...item };
	let isChanged = false;
	for (const field of ['in', 'out'] as const) {
		const time = item[field];
		if (!isTimeAnchor(time) || resolveTime(project, time) != null) continue;
		isChanged = true;
		const kept = seconds[field];
		if (kept != null) next[field] = kept;
		else if (field === 'in') delete next.in;
		else delete next.out;
	}
	const follows = item.follows;
	const hasBody = follows == null || follows.kind === 'camera' || (follows.kind === 'piece' ? project.track.pieces : project.marbles).some((body) => body.id === follows.id);
	if (!hasBody) {
		isChanged = true;
		delete next.follows;
	}
	const reactsTo = item.reactsTo;
	const hasSource = reactsTo == null || (reactsTo.kind === 'body' ? next.follows != null && next.follows.kind !== 'camera' : (reactsTo.kind === 'marker' ? project.markers : project.marbles).some((source) => source.id === reactsTo.id));
	if (!hasSource) {
		isChanged = true;
		delete next.reactsTo;
	}
	return isChanged ? next : item;
}

/** The notice for copies pasted without what they pointed at: one by name, more by count */
export function pastedWithoutNotice(changed: readonly string[]): string | null {
	const [first] = changed;
	if (first == null) return null;
	if (changed.length === 1) return `${first}: what it was timed to, moved with or reacted to is gone, so it was pasted without it.`;
	return `${changed.length} layers were pasted without what they were timed to, moved with or reacted to, which is gone.`;
}

// MARK: - Overlaps

export function decorBox(decor: Pick<TDecor, 'source' | 'scale' | 'footprint' | 'position' | 'rotation' | 'text'>): TWallBox {
	const extent = decorExtent(decor);
	return { x: decor.position.x, y: decor.position.y, halfX: extent.x, halfY: extent.y, angle: decor.rotation };
}

export function blenderObjectBox(object: TBlenderObject): TWallBox {
	const { minX, minY, maxX, maxY } = object.bounds;
	return { x: (minX + maxX) / 2, y: (minY + maxY) / 2, halfX: (maxX - minX) / 2, halfY: (maxY - minY) / 2, angle: 0 };
}

/** The decoration under a wall point at `time`, the last placed first */
export function decorAtWall(project: TProject, time: number, point: TVec2): string | null {
	const list = decorList(project.film);
	for (let index = list.length - 1; index >= 0; index--) {
		const item = list[index];
		if (item == null || item.hidden === true || !isOnWall(item)) continue;
		const span = timedSpan(project, item);
		if (time >= span.start && time <= span.end && distanceToBox(decorBox(item), point.x, point.y) === 0) return toDecorKey(item.id);
	}
	return null;
}

export interface TDecorOverlap {
	/** Selection key of the layer */
	key: string;
	name: string;
	/** Marbles whose path crosses it while it shows, the earliest first */
	marbles: { marbleId: string; time: number; point: TVec2 }[];
}

/** Layers a marble's path crosses while they show. Hidden layers and layers outside the film overlap nothing. */
export function decorOverlaps(project: TProject, result: TSimulationResult, blenderObjects: readonly TBlenderObject[]): TDecorOverlap[] {
	if (!result.marbles.length) return [];
	// What follows the camera passes over everything, and what follows a body goes where the body goes: neither is in a path's way
	const decor = decorList(project.film).filter((item) => item.hidden !== true && isOnWall(item));
	if (!decor.length && !blenderObjects.length) return [];
	const field = cachedObstacleField(result);
	const overlaps: TDecorOverlap[] = [];
	for (const item of decor) {
		const marbles = pathOverlaps(field, decorBox(item), timedSpan(project, item));
		if (marbles.length > 0) overlaps.push({ key: toDecorKey(item.id), name: item.name, marbles });
	}
	for (const object of blenderObjects) {
		const layer = madeInBlenderLayer(project.film, object.name);
		if (layer.hidden === true) continue;
		const marbles = pathOverlaps(field, blenderObjectBox(object), timedSpan(project, layer));
		if (marbles.length > 0) overlaps.push({ key: toMadeInBlenderKey(object.name), name: object.name, marbles });
	}
	return overlaps;
}

/** The amber words on the layer: "Overlaps Melody's path", or with several marbles "Overlaps Melody's and Bass's paths" */
export function overlapLabel(marbleNames: readonly string[]): string {
	const names = marbleNames.map((name) => `${name}'s`);
	return names.length < 2 ? `Overlaps ${names[0] ?? 'a marble\'s'} path` : `Overlaps ${names.slice(0, -1).join(', ')} and ${names[names.length - 1] ?? ''} paths`;
}

// MARK: - Move Clear

/** Clearance Move Clear keeps from a marble's path and from pieces, beyond the marble's radius */
export const MOVE_CLEAR_MARGIN = 0.006;
const CLEAR_STEP = 0.005;
const CLEAR_MAX = 0.4;
const CLEAR_DIRECTIONS = 24;

/**
 * Move Clear: the smallest nudge that clears every marble's whole run and the pieces in it, whatever In and Out say, so
 * retiming the item later doesn't bring the tip back. Null when no spot within 40 cm clears.
 */
export function moveDecorClear(project: TProject, result: TSimulationResult, decorId: string): { commands: TProjectCommand[]; distance: number } | null {
	const decor = findDecor(project.film, decorId);
	if (decor == null) return null;
	const field = cachedObstacleField(result);
	const box = decorBox(decor);
	for (let distance = CLEAR_STEP; distance <= CLEAR_MAX + 1e-9; distance += CLEAR_STEP) {
		for (let direction = 0; direction < CLEAR_DIRECTIONS; direction++) {
			const angle = (direction / CLEAR_DIRECTIONS) * Math.PI * 2;
			const x = roundStored(decor.position.x + Math.cos(angle) * distance);
			const y = roundStored(decor.position.y + Math.sin(angle) * distance);
			if (isBoxClear(field, { ...box, x, y }, MOVE_CLEAR_MARGIN)) return { commands: updateDecorCommands(project, [decorId], { position: { x, y } }), distance };
		}
	}
	return null;
}

// MARK: - Following

/** The Decor following a piece or a marble, in list order */
export function followingDecor(film: Pick<TFilm, 'decor'>, body: { kind: 'piece' | 'marble'; id: string }): TDecor[] {
	return film.decor.filter((item) => item.follows?.kind === body.kind && item.follows.id === body.id);
}

/**
 * Makes Decor follow a piece or a marble, or stop, keeping where it shows at `time`: its position becomes the offset
 * from the body in the body's frame, or the wall point again. The camera is the frame's, so this takes no camera.
 */
export function followCommands(project: TProject, result: TSimulationResult | null, time: number, ids: readonly string[], follows: { kind: 'piece' | 'marble'; id: string } | null): TProjectCommand[] {
	const list = decorList(project.film);
	if (!list.some((item) => ids.includes(item.id))) return [];
	return setDecorList(
		list.map((item) => {
			if (!ids.includes(item.id)) return item;
			const pose = decorWallPose(item, result, time) ?? { position: item.position, rotation: item.rotation };
			const { follows: _follows, ...rest } = item;
			if (follows == null) return { ...rest, position: roundedPoint(pose.position), rotation: pose.rotation };
			const body = bodyPose({ kind: follows.kind, id: follows.id }, result, time);
			if (body == null) return { ...rest, follows };
			const dx = pose.position.x - body.position.x;
			const dy = pose.position.y - body.position.y;
			const [cos, sin] = [Math.cos(-body.angle), Math.sin(-body.angle)];
			return { ...rest, follows, position: roundedPoint({ x: dx * cos - dy * sin, y: dx * sin + dy * cos }), rotation: pose.rotation - body.angle };
		})
	);
}

function roundedPoint(point: TVec2): TVec2 {
	return { x: roundStored(point.x), y: roundStored(point.y) };
}

/** Where a body stands at `time`: a piece where the run resolved it, turned by its angle; a marble where it is, never turned, as it rolls */
function bodyPose(body: { kind: 'piece' | 'marble'; id: string }, result: TSimulationResult | null, time: number): { position: TVec2; angle: number } | null {
	if (result == null) return null;
	if (body.kind === 'piece') {
		const piece = result.pieces.find((item) => item.pieceId === body.id);
		return piece != null ? { position: piece.position, angle: piece.angle } : null;
	}
	const samples = result.marbles.find((item) => item.marbleId === body.id)?.samples;
	const at = samples != null ? trajectoryAt(samples, time) : null;
	return at != null ? { position: at.position, angle: 0 } : null;
}

/** Where a decoration shows on the wall at `time`: its own spot, or its body's pose with its offset. Null following the camera, or a body the run doesn't have. */
export function decorWallPose(decor: Pick<TDecor, 'position' | 'rotation' | 'follows'>, result: TSimulationResult | null, time: number): { position: TVec2; rotation: number } | null {
	const follows = decor.follows;
	if (follows == null) return { position: decor.position, rotation: decor.rotation };
	if (follows.kind === 'camera') return null;
	const body = bodyPose(follows, result, time);
	if (body == null) return null;
	const [cos, sin] = [Math.cos(body.angle), Math.sin(body.angle)];
	const { x, y } = decor.position;
	return { position: { x: body.position.x + x * cos - y * sin, y: body.position.y + x * sin + y * cos }, rotation: decor.rotation + body.angle };
}

// MARK: - Scene description

/**
 * What the Blender worker builds: every decoration, hidden ones marked so they keep any edit made in Blender. A Text goes
 * to `wallTextsOfDecor` instead, since Blender draws it as a text object.
 */
export function sceneDecor(
	project: Pick<TProject, 'film' | 'marbles' | 'songs' | 'markers' | 'length' | 'track'>,
	result: Pick<TSimulationResult, 'marbles'>,
	triggers: Pick<TSceneTriggers, 'events'>
): { decor?: TSceneDecorItem[]; madeInBlender?: TSceneMadeInBlender[] } {
	const film = project.film;
	const decor = decorList(film).flatMap((item): TSceneDecorItem[] => {
		if (isTextDecor(item)) return [];
		const { source, footprint: _footprint, text: _text, id, in: _in, out: _out, reactsTo: _reactsTo, pulse: _pulse, burst: _burst, wash: _wash, ...rest } = item;
		return [
			{
				...rest,
				...sceneReaction(project, result, triggers, item),
				...resolvedTiming(project, item),
				id: toDecorKey(id),
				...(source.startsWith('decor:') ? { item: source.slice('decor:'.length) } : { assetPath: source })
			}
		];
	});
	return {
		...(decor.length > 0 ? { decor } : {}),
		...(film.madeInBlender.length > 0 ? { madeInBlender: film.madeInBlender.map(({ in: _in, out: _out, ...layer }) => ({ ...layer, ...resolvedTiming(project, { in: _in, out: _out }) })) } : {})
	};
}

/** What the project sets on an object made in Blender, its In and Out in seconds */
export type TSceneMadeInBlender = Omit<TMadeInBlender, 'in' | 'out'> & { in?: number; out?: number };

export interface TSceneDecorItem {
	/** The object's `mm_id`, the layer's selection key */
	id: string;
	name: string;
	item?: string;
	assetPath?: string;
	/** What it moves with; its position is then from that body's center, or the frame's */
	follows?: TDecorFollows;
	position: TVec2;
	scale: number;
	rotation: number;
	text?: string;
	snowfall?: TSnowfall;
	/** Its reaction, resolved: the Trigger a Pulse reads, a Burst's events, a Color Wash's settings */
	pulse?: TScenePulse;
	burst?: TSceneBurst;
	wash?: TDecorWash;
	in?: number;
	out?: number;
	hidden?: boolean;
}
