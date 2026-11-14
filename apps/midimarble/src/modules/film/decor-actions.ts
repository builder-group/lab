import { escapeSelection, pickSelection } from '@/modules/building';
import { packsBuiltInDecor, packsOnThisMac } from '@/modules/library';
import { type TLibraryItem, addDecorCommands, assetDecorSource, builtInSource, moveDecorClear, type TDecorSource, decorItem, isFrameEffect, isOnWall, listedDecorItems, selectedDecorIds, usedDecorSources } from '@/modules/scene';
import { sampleCameraTrack, filmCamera } from '@/modules/camera';
import { TEXT_DECOR_SOURCE, type TDecor, type TDecorGroup, type TDecorPattern, type TProject, type TProjectCommand, type TVec2 } from '@/modules/project';
import type { StudioCx } from '@/modules/studio';
import { roundStored, createId, parseDecorKey, toDecorKey, toGroupKey, toMadeInBlenderKey } from '@/modules/project';
import { DEFAULT_SCATTER_DENSITY } from './decor-scatter';
import { applyDecorPatternCommands, decorGroupOf, decorPatternPlacements, flattenDecorPatternCommands, groupDecorCommands, newArrayPattern, type TArrayLayout, type TDecorPatternContext, ungroupDecorCommands } from './decor-patterns';
import { previewPointToWall } from './film-commands';
import { imageToWall } from './image-to-wall';

// Decor's edits that need the studio: what the Add menu, Insert, ⌘K and the viewer's drops share.

function isTextSource(source: string): boolean {
	return source === TEXT_DECOR_SOURCE;
}

/** A new decoration at a point of the frame in 0..1 image coordinates at the playhead, selected, as one edit */
export function placeDecor(cx: StudioCx, source: TDecorSource, u = 0.5, v = 0.5): boolean {
	const project = cx.project;
	if (project == null) return false;
	const point = previewPointToWall(project, cx.simulation.$result.get(), cx.$playhead.get(), u, v);
	const { commands, decorId } = addDecorCommands(project, source, point);
	if (!cx.execute(commands)) return false;
	cx.$workspace.set('film');
	cx.$selection.set([toDecorKey(decorId)]);
	return true;
}

/** What a body can carry: the listed items that stand somewhere, then Decor from the Library that is in this project */
export function followingItems(cx: StudioCx): TDecorSource[] {
	const assets = cx.library.$projectItems.get().flatMap((item) => (item.manifest?.role === 'decoration' ? [assetDecorSource(item.id, item.manifest.label, item.manifest.fittedParams)] : []));
	const builtIn = listedDecorItems(packsBuiltInDecor(), usedDecorSources(cx.project?.film)).filter((item) => !isFrameEffect({ source: item.id }) && !isTextSource(item.id));
	return [...builtIn.map((item) => builtInSource(item.id)), ...assets];
}

/** A new decoration following a piece or a marble, centered on it and selected, as one edit */
export function addFollowingDecor(cx: StudioCx, source: TDecorSource, body: { kind: 'piece' | 'marble'; id: string }): boolean {
	const project = cx.project;
	if (project == null) return false;
	const { commands, decorId } = addDecorCommands(project, source, { x: 0, y: 0 }, body);
	if (!cx.execute(commands)) return false;
	cx.$selection.set([toDecorKey(decorId)]);
	return true;
}

/** A library item as a decoration: a built-in one by its id, a project's item by its asset path; null for anything else */
export function libraryDecorSource(cx: StudioCx, asset: { id: string; scope: string; packId?: string | null }): TDecorSource | null {
	const items = [...cx.library.$projectItems.get(), ...packsOnThisMac.get().flatMap((pack) => pack.items)];
	const item = items.find((candidate) => candidate.id === asset.id && candidate.scope === asset.scope && candidate.packId === (asset.packId ?? null));
	if (item?.manifest?.role !== 'decoration') return null;
	// A drop places at once, so a Pack's item's file arrives in the project right after
	if (item.scope !== 'project') void cx.library.inProject(item);
	return assetDecorSource(item.id, item.manifest.label, item.manifest.fittedParams);
}

/** Places a library item at the playhead, copying a Pack's item into the project first */
/** Insert's tile: the item waits for a click on the wall, as Track's tiles do */
export async function armLibraryDecor(cx: StudioCx, item: TLibraryItem, label: string): Promise<void> {
	const id = await cx.library.inProject(item);
	if (id != null) cx.film.$placing.set(assetDecorSource(id, label, item.manifest?.fittedParams));
}

/** Move Clear for a decoration, or a notice when no spot near it is free */
export function moveDecorClearAction(cx: StudioCx, decorId: string): void {
	const project = cx.project;
	const result = cx.simulation.$result.get();
	if (project == null || result == null) return;
	const fix = moveDecorClear(project, result, decorId);
	if (fix == null) {
		cx.notify('No free spot within 40 cm. Move it by hand, or give it In and Out.');
		return;
	}
	cx.execute(fix.commands);
}

/** Selects an object in the Blender window, opening it first */
export function revealMadeInBlender(cx: StudioCx, name: string): void {
	cx.$selection.set([toMadeInBlenderKey(name)]);
	void cx.film.openInBlender({ names: [name] });
}

// MARK: - Patterns

const SCATTER_CHOICE_KEY = 'midimarble.scatterChoice';

/** The items last scattered, which a new Scatter starts with */
export function readScatterChoice(): string[] {
	try {
		const value: unknown = JSON.parse(localStorage.getItem(SCATTER_CHOICE_KEY) ?? '[]');
		return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
	} catch {
		return [];
	}
}

function rememberScatterChoice(sources: readonly string[]): void {
	try {
		localStorage.setItem(SCATTER_CHOICE_KEY, JSON.stringify(sources));
	} catch {
		// Only a convenience: a new Scatter starts from the Starter items instead
	}
}

/** What a Pattern's items can be: the listed items that scatter, then Decor from the Library that is in this project */
export function scatterItems(cx: StudioCx): { id: string; label: string }[] {
	const assets = cx.library.$projectItems.get().flatMap((item) => (item.manifest?.role === 'decoration' ? [{ id: assetDecorSource(item.id, item.manifest.label, item.manifest.fittedParams).source, label: item.manifest.label }] : []));
	return [...listedDecorItems(packsBuiltInDecor(), usedDecorSources(cx.project?.film)).filter((item) => item.scatter), ...assets];
}

/** The run, camera and items a Pattern places with */
export function decorPatternContext(cx: StudioCx): TDecorPatternContext {
	const project = cx.project;
	const result = cx.simulation.$result.get();
	const track = project != null && result != null ? filmCamera(project, result).track : null;
	return { result, track, blenderObjects: cx.film.$blenderObjects.get(), resolve: (source) => resolveDecorSource(cx, source) };
}

/**
 * Makes a Pattern's items again with these settings, as one Undo step, and selects it; `group` folds a drag's or a
 * slider's steps into one. False when a Scatter has no run or camera to fill yet.
 */
export function applyDecorPattern(cx: StudioCx, group: { id: string; name?: string }, pattern: TDecorPattern, options: { group?: number | null; project?: TProject } = {}): boolean {
	const project = options.project ?? cx.project;
	if (project == null) return false;
	const own = project.film.decorGroups.find((item) => item.id === group.id)?.decorIds ?? [];
	const placements = decorPatternPlacements(project, pattern, decorPatternContext(cx), own);
	if (placements == null) {
		cx.notify('The track is still updating. Try the Scatter again in a moment.');
		return false;
	}
	const { commands, group: made } = applyDecorPatternCommands(project, group, pattern, placements);
	const isApplied = options.group != null && cx.editGroup === options.group ? cx.execute(commands, { group: options.group }) : cx.execute(commands);
	if (!isApplied) return false;
	if (pattern.kind === 'scatter') rememberScatterChoice(pattern.sources);
	cx.$workspace.set('film');
	cx.$selection.set([toGroupKey(made.id)]);
	return true;
}

/** The selected Decor items a Pattern can repeat: on the wall, not Text, not in a Pattern already */
function selectedPatternItems(cx: StudioCx): TDecor[] {
	const project = cx.project;
	if (project == null) return [];
	const ids = selectedDecorIds(cx.$selection.get());
	return project.film.decor.filter((item) => ids.includes(item.id) && item.text == null && isOnWall(item) && !project.film.decorGroups.some((group) => group.pattern != null && group.decorIds.includes(item.id)));
}

/** A new Pattern's items: the selected ones, else the items last scattered, else the Starter Pack's; none opens Insert */
function newPatternSources(cx: StudioCx): string[] | null {
	const offered = scatterItems(cx).map((item) => item.id);
	const selected = [...new Set(selectedPatternItems(cx).map((item) => item.source))];
	const remembered = readScatterChoice().filter((source) => offered.includes(source));
	const sources = selected.length > 0 ? selected : remembered.length > 0 ? remembered : offered;
	if (sources.length > 0) return sources;
	cx.library.$insertOpen.set(true);
	return null;
}

/** Scatter Decor: a new Scatter, selected so its inspector shows its items, Density and Scatter Again */
export function scatterDecor(cx: StudioCx): void {
	const sources = newPatternSources(cx);
	if (sources != null) applyDecorPattern(cx, { id: createId('group') }, { kind: 'scatter', sources, density: DEFAULT_SCATTER_DENSITY, seed: 1 });
}

/**
 * Add › Array › Line or Zigzag. Selected Decor becomes the Array, as Make Array does; with none selected, a new one of the
 * items a Scatter would take starts left of the frame's middle at the playhead, where the person is looking.
 */
export function addDecorArray(cx: StudioCx, kind: TArrayLayout): void {
	const project = cx.project;
	if (project == null) return;
	if (selectedPatternItems(cx).length > 0) {
		makeDecorArray(cx, kind);
		return;
	}
	const sources = newPatternSources(cx)?.flatMap((source) => resolveDecorSource(cx, source) ?? []) ?? [];
	if (!sources.length) return;
	const position = previewPointToWall(project, cx.simulation.$result.get(), cx.$playhead.get(), LINE_START.u, LINE_START.v);
	applyDecorPattern(cx, { id: createId('group') }, newArrayPattern(kind, sources, { position, scale: 1 }));
}

/** Where a new Array starts in the frame, in 0..1 image coordinates: left of center, a third down */
export const LINE_START = { u: 0.15, v: 0.35 };

/** Make Array: the selected items become an Array of them from the first one's spot, its Layout one click from Zigzag */
export function makeDecorArray(cx: StudioCx, kind: TArrayLayout = 'line'): void {
	const project = cx.project;
	const items = selectedPatternItems(cx);
	const [first] = items;
	if (project == null || first == null) return;
	const sources = [...new Set(items.map((item) => item.source))].flatMap((source) => resolveDecorSource(cx, source) ?? []);
	if (!sources.length) return;
	const ids = items.map((item) => item.id);
	// The selected items give way to the Array's own, in the same Undo step
	const without: TProject = {
		...project,
		film: { ...project.film, decor: project.film.decor.filter((item) => !ids.includes(item.id)), decorGroups: project.film.decorGroups.flatMap((group) => (group.decorIds.every((id) => ids.includes(id)) ? [] : [{ ...group, decorIds: group.decorIds.filter((id) => !ids.includes(id)) }])) }
	};
	applyDecorPattern(cx, { id: createId('group') }, newArrayPattern(kind, sources, { position: first.position, scale: first.scale }), { project: without });
}

export function canMakeDecorArray(cx: StudioCx): boolean {
	return cx.$workspace.get() === 'film' && selectedPatternItems(cx).length > 0;
}

/** The Array, Scatter or Group the selection stands for, or the Array or Scatter of an item reached inside it */
export function selectedDecorGroup(cx: StudioCx): TDecorGroup | null {
	const selection = cx.$selection.get();
	const groups = cx.project?.film.decorGroups ?? [];
	return groups.find((group) => selection.includes(toGroupKey(group.id))) ?? (cx.project != null ? loneDecorPatternItem(cx.project, selection) : null);
}

/**
 * The Array or Scatter of an item selected without it, as a deep click or its Layers row selects one. Its items are
 * made again by every change, so like a live Pattern's piece the item doesn't edit one by one
 */
export function loneDecorPatternItem(project: TProject, selection: readonly string[]): TDecorGroup | null {
	for (const key of selection) {
		const decorId = parseDecorKey(key);
		const group = decorId != null ? decorGroupOf(project, decorId) : null;
		if (group?.pattern != null && !selection.includes(toGroupKey(group.id))) return group;
	}
	return null;
}

/** Says that an Array's or Scatter's item doesn't edit, delete or move one by one, with Flatten beside it */
export function tellDecorLocked(cx: StudioCx, group: TDecorGroup): void {
	cx.notify(`Part of ${group.name}.`, 'info', { actions: [{ label: 'Flatten', title: 'Keep these items as they are, as a plain Group, and remove the Array or Scatter', run: () => flattenDecorPattern(cx, group) }] });
}

/** Flatten an Array or Scatter: its items stay as they are, in a plain Group with its name, selected */
export function flattenDecorPattern(cx: StudioCx, group: TDecorGroup): void {
	const project = cx.project;
	if (project == null) return;
	if (cx.execute(flattenDecorPatternCommands(project, group.id), { label: `Flatten ${group.name}` })) cx.$selection.set([toGroupKey(group.id)]);
}

/** ⌘G in Film: the selected Decor in a plain Group, selected; a Pattern's items stay its own */
export function groupSelectedDecor(cx: StudioCx): boolean {
	const project = cx.project;
	const ids = selectedDecorIds(cx.$selection.get());
	if (project == null || !ids.length) return false;
	const grouped = groupDecorCommands(project, ids);
	if (grouped == null) {
		cx.notify('Part of an Array or a Scatter. Flatten it to group its items by hand.');
		return true;
	}
	if (cx.execute(grouped.commands, { label: 'Group' })) cx.$selection.set([toGroupKey(grouped.group.id)]);
	return true;
}

/** ⇧⌘G in Film: a plain Group's items stay, selected; a Pattern says Flatten takes it apart */
export function ungroupSelectedDecor(cx: StudioCx): boolean {
	const project = cx.project;
	const group = selectedDecorGroup(cx);
	if (project == null || group == null) return false;
	if (group.pattern != null) {
		cx.notify(`${group.name} is live. Flatten it first (⌥⌘B).`);
		return true;
	}
	if (cx.execute(ungroupDecorCommands(project, [group.id]))) cx.$selection.set(group.decorIds.map(toDecorKey));
	return true;
}

/** The selection with each Decor Group or Pattern standing for its items' keys, as the preview outlines and drags them */
export function withDecorGroupItems(project: TProject | null, selection: readonly string[]): string[] {
	if (project == null) return [...selection];
	return [...selection, ...selectedDecorIds(selection, project.film).map(toDecorKey).filter((key) => !selection.includes(key))];
}

/**
 * What a click in the preview selects, as Figma's: a piece's Pattern or Group whole, a Decor item's Array, Scatter or
 * Group whole, or with `isDeep`, a ⌘-click or a double click, the piece or item itself
 */
export function filmPickSelection(project: TProject, key: string, isDeep: boolean, selection: readonly string[] = []): string[] {
	const decorId = parseDecorKey(key);
	const holder = decorId != null && !isDeep ? decorGroupOf(project, decorId) : null;
	if (holder != null && !isInsideDecorGroup(holder, selection)) return [toGroupKey(holder.id)];
	return project.track.pieces.some((piece) => piece.id === key) ? pickSelection(project, key, isDeep, selection) : [key];
}

/** What Escape selects in Film, as Figma's: from items inside one Array, Scatter or Group, or pieces inside one Pattern, that whole; otherwise nothing */
export function filmEscapeSelection(project: TProject, selection: readonly string[]): string[] {
	const holder = project.film.decorGroups.find((group) => isInsideDecorGroup(group, selection) && selection.every((key) => group.decorIds.includes(parseDecorKey(key) ?? '')));
	return holder != null ? [toGroupKey(holder.id)] : escapeSelection(project, selection);
}

/** Some of a Decor Group's items selected without the Group itself, so a click on a sibling stays at that level */
function isInsideDecorGroup(group: TDecorGroup, selection: readonly string[]): boolean {
	return !selection.includes(toGroupKey(group.id)) && selection.some((key) => group.decorIds.includes(parseDecorKey(key) ?? ''));
}

function resolveDecorSource(cx: StudioCx, source: string): TDecorSource | null {
	if (decorItem(source) != null) return builtInSource(source);
	const id = /^assets\/(.+)\/asset\.blend$/.exec(source)?.[1];
	const item = cx.library.$projectItems.get().find((candidate) => candidate.id === id);
	return id != null && item != null ? assetDecorSource(id, item.manifest?.label ?? id, item.manifest?.fittedParams) : null;
}

// MARK: - Moving on the wall

/**
 * Drags a selected decoration on the viewer, or the selected Group it is in: a press on it starts the move, each step lands
 * through the film camera at the playhead and the whole drag is one undo step. An Array moves whole and keeps its
 * shape; a Scatter fills the wall where the run is, so it doesn't move. Returns whether the press started a drag, and the
 * click that ends it is the caller's to swallow.
 */
export function startDecorDrag(cx: StudioCx, event: React.PointerEvent<HTMLElement>, decorAt: (point: TVec2) => string | null, onEnd: (wasDragged: boolean) => void): boolean {
	const project = cx.project;
	const result = cx.simulation.$result.get();
	if (project == null || result == null) return false;
	const track = filmCamera(project, result).track;
	if (track == null) return false;
	const pose = sampleCameraTrack(track, cx.$playhead.get());
	const aspect = project.format.width / project.format.height;
	const element = event.currentTarget;
	const rect = element.getBoundingClientRect();
	const toWall = (clientX: number, clientY: number): TVec2 | null => imageToWall(pose, aspect, (clientX - rect.left) / rect.width, (clientY - rect.top) / rect.height);
	const start = toWall(event.clientX, event.clientY);
	if (start == null) return false;
	const key = decorAt(start);
	const decorId = key != null ? parseDecorKey(key) : null;
	if (key == null || decorId == null) return false;
	const holder = decorGroupOf(project, decorId);
	const selection = cx.$selection.get();
	// An Array's or Scatter's item reached inside it moves its whole Pattern, as a live Pattern's piece does in Track
	const movesGroup = holder != null && (selection.includes(toGroupKey(holder.id)) || (holder.pattern != null && selection.includes(key)));
	if (!movesGroup && !selection.includes(key)) return false;
	if (movesGroup && holder.pattern?.kind === 'scatter') return false;
	const moved = movesGroup ? holder.decorIds : [decorId];
	const origins = new Map(project.film.decor.filter((item) => moved.includes(item.id)).map((item) => [item.id, item.position]));
	const [startX, startY] = [event.clientX, event.clientY];
	const pointerId = event.pointerId;
	let group: number | null = null;
	let wasDragged = false;
	element.setPointerCapture(pointerId);

	function onMove(move: PointerEvent): void {
		if (!wasDragged && Math.hypot(move.clientX - startX, move.clientY - startY) < 3) return;
		const point = toWall(move.clientX, move.clientY);
		const current = cx.project;
		if (point == null || start == null || current == null) return;
		wasDragged = true;
		const delta = { x: point.x - start.x, y: point.y - start.y };
		const pattern = movesGroup ? holder.pattern : undefined;
		const commands = pattern != null && pattern.kind !== 'scatter' ? movedLineCommands(cx, current, holder?.id ?? '', pattern, delta) : movedDecorCommands(current, origins, delta);
		if (group != null && cx.editGroup === group) cx.execute(commands, { group });
		else if (cx.execute(commands)) group = cx.editGroup;
	}

	function onUp(): void {
		element.removeEventListener('pointermove', onMove);
		element.removeEventListener('pointerup', onUp);
		element.removeEventListener('pointercancel', onUp);
		onEnd(wasDragged);
	}

	element.addEventListener('pointermove', onMove);
	element.addEventListener('pointerup', onUp);
	element.addEventListener('pointercancel', onUp);
	return true;
}

function movedDecorCommands(project: TProject, origins: ReadonlyMap<string, TVec2>, delta: TVec2): TProjectCommand[] {
	return [{ type: 'updateFilm', film: { decor: project.film.decor.map((item) => {
		const origin = origins.get(item.id);
		return origin != null ? { ...item, position: { x: roundStored(origin.x + delta.x), y: roundStored(origin.y + delta.y) } } : item;
	}) } }];
}

/** An Array dragged: its start moves and its items follow, as the drag began */
function movedLineCommands(cx: StudioCx, project: TProject, groupId: string, pattern: Extract<TDecorPattern, { kind: TArrayLayout }>, delta: TVec2): TProjectCommand[] {
	const moved = { ...pattern, position: { x: roundStored(pattern.position.x + delta.x), y: roundStored(pattern.position.y + delta.y) } };
	const placements = decorPatternPlacements(project, moved, decorPatternContext(cx));
	return placements != null ? applyDecorPatternCommands(project, { id: groupId }, moved, placements).commands : [];
}
