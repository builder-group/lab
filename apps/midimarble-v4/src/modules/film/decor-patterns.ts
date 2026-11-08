import type { TCameraTrack } from '@/modules/camera';
import { createId, isDecorPatternGroup, type TDecor, type TDecorGroup, type TDecorPattern, type TDecorPatternGroup, type TProject, type TProjectCommand, type TVec2 } from '@/modules/project';
import type { TSimulationResult } from '@/modules/simulation';
import { decorExtent, isFrameEffect, newDecor, type TBlenderObject, type TDecorSource } from '@/modules/scene';
import { DEFAULT_SCATTER_DENSITY, MAX_SCATTER_ITEMS, scatterPlacements, type TScatterPlacement } from './decor-scatter';

// Decor Patterns: like Track's Patterns, an arrangement of ordinary Decor items that stays live as one thing. Its settings
// make its items again, one Undo step each, as a Blender modifier does; Flatten keeps the items as they are in a plain Group.
// Decor has no hitbox, so nothing here can change a run.

export type TDecorLayout = TDecorPattern['kind'];

/** The Layout pop-up's choices, the order a person meets them */
export const DECOR_LAYOUTS: readonly { kind: TDecorLayout; label: string; help: string }[] = [
	{ kind: 'row', label: 'Row', help: 'Items in a line, Width apart' },
	{ kind: 'zigzag', label: 'Zigzag', help: 'Items in a line, stepping Height to the side and back' },
	{ kind: 'scatter', label: 'Scatter', help: 'Fills the free wall the camera shows beside the run' }
];

export function decorLayoutLabel(kind: TDecorLayout): string {
	return DECOR_LAYOUTS.find((layout) => layout.kind === kind)?.label ?? 'Pattern';
}

/** A Row or Zigzag's usual length, and its gap between items as a share of an item's width */
const LINE_COUNT = 5;
const LINE_GAP = 0.6;
/** A Zigzag's step to the side, as a share of its Width */
const ZIGZAG_HEIGHT = 0.6;

/** What a Pattern needs from the studio to place its items: the run and camera for a Scatter */
export interface TDecorPatternContext {
	result: TSimulationResult | null;
	track: TCameraTrack | null;
	blenderObjects?: readonly TBlenderObject[];
	/** Resolves a Pattern's `sources` to items with their size; null drops one the project no longer has */
	resolve: (source: string) => TDecorSource | null;
}

/**
 * Where a Pattern's items go, in order, or null when a Scatter has no run or camera to fill yet. A Row starts at its
 * position and runs along its rotation; a Zigzag steps to the side on every other item.
 */
export function decorPatternPlacements(project: TProject, pattern: TDecorPattern, context: TDecorPatternContext, ownIds: readonly string[] = []): TScatterPlacement[] | null {
	const sources = pattern.sources.flatMap((source) => {
		const resolved = context.resolve(source);
		return resolved != null && !isFrameEffect({ source: resolved.source }) ? [resolved] : [];
	});
	if (pattern.kind === 'scatter') {
		if (context.result == null || context.track == null) return null;
		return scatterPlacements(project, context.result, context.track, { items: sources, density: pattern.density, seed: pattern.seed, ownIds, ...(context.blenderObjects != null ? { blenderObjects: context.blenderObjects } : {}) });
	}
	if (!sources.length) return [];
	const along = { x: Math.cos(pattern.rotation), y: Math.sin(pattern.rotation) };
	const side = { x: -along.y, y: along.x };
	return Array.from({ length: pattern.count }, (_, index): TScatterPlacement => {
		const step = pattern.kind === 'zigzag' && index % 2 === 1 ? pattern.height : 0;
		return {
			source: sources[index % sources.length] as TDecorSource,
			position: { x: round(pattern.position.x + along.x * pattern.width * index + side.x * step), y: round(pattern.position.y + along.y * pattern.width * index + side.y * step) },
			scale: pattern.scale,
			rotation: pattern.rotation
		};
	});
}

/** A Pattern in another Layout, filling what the new one needs from the old one's settings and items */
export function withDecorLayout(pattern: TDecorPattern, kind: TDecorLayout, start: { position: TVec2; width: number; scale: number }): TDecorPattern {
	if (kind === pattern.kind) return pattern;
	const { sources } = pattern;
	if (kind === 'scatter') return { kind, sources, density: DEFAULT_SCATTER_DENSITY, seed: 1 };
	const line = pattern.kind === 'scatter' ? { sources, position: start.position, rotation: 0, count: LINE_COUNT, width: start.width, scale: start.scale } : { sources, position: pattern.position, rotation: pattern.rotation, count: pattern.count, width: pattern.width, scale: pattern.scale };
	return kind === 'row' ? { kind, ...line } : { kind, ...line, height: round(line.width * ZIGZAG_HEIGHT) };
}

/** A new Row of `sources` from `start`, its items an item's width and a gap apart */
export function newLinePattern(kind: 'row' | 'zigzag', sources: readonly TDecorSource[], start: { position: TVec2; scale: number }): TDecorPattern {
	const width = lineWidth(sources, start.scale);
	const line = { sources: sources.map((item) => item.source), position: { x: round(start.position.x), y: round(start.position.y) }, rotation: 0, count: LINE_COUNT, width, scale: start.scale };
	return kind === 'row' ? { kind, ...line } : { kind, ...line, height: round(width * ZIGZAG_HEIGHT) };
}

/** The widest of the items, and a gap, apart */
export function lineWidth(sources: readonly TDecorSource[], scale: number): number {
	const widest = Math.max(0.01, ...sources.map((item) => decorExtent({ source: item.source, scale, ...(item.footprint != null ? { footprint: item.footprint } : {}) }).x * 2));
	return round(widest * (1 + LINE_GAP));
}

/**
 * The commands that make a Pattern's items again: its old items go, the new ones take their IDs in order so Blender updates
 * them in place, and the Group holds them with the Pattern. A new Group gets the Layout's name, "Row", then "Row 2".
 */
export function applyDecorPatternCommands(project: TProject, group: Pick<TDecorGroup, 'id'> & { name?: string }, pattern: TDecorPattern, placements: readonly TScatterPlacement[]): { commands: TProjectCommand[]; group: TDecorPatternGroup; count: number; isAtMost: boolean } {
	const existing = project.film.decorGroups.find((item) => item.id === group.id);
	const oldIds = existing?.decorIds ?? [];
	const kept = project.film.decor.filter((item) => !oldIds.includes(item.id));
	const names = kept.map((item) => item.name);
	const made = placements.map((placement, index): TDecor => {
		const decor = newDecor(placement.source, placement.position, names);
		names.push(decor.name);
		return { ...decor, id: oldIds[index] ?? decor.id, scale: placement.scale, rotation: placement.rotation };
	});
	const label = decorLayoutLabel(pattern.kind);
	const others = project.film.decorGroups.filter((item) => item.id !== group.id);
	// A name nobody typed follows the Layout, as Track names its Patterns: a Scatter switched to Zigzag reads Zigzag
	const was = existing != null && isDecorPatternGroup(existing) ? decorLayoutLabel(existing.pattern.kind) : null;
	const isDefault = existing != null && was != null && was !== label && isDefaultName(existing.name, was);
	const name = isDefault ? nextDecorGroupName(others, label) : (existing?.name ?? group.name ?? nextDecorGroupName(project.film.decorGroups, label));
	const next: TDecorPatternGroup = { id: group.id, name, decorIds: made.map((item) => item.id), pattern };
	const groups = existing != null ? project.film.decorGroups.map((item) => (item.id === group.id ? next : item)) : [...project.film.decorGroups, next];
	return { commands: [{ type: 'updateFilm', film: { decor: [...kept, ...made], decorGroups: groups } }], group: next, count: made.length, isAtMost: pattern.kind === 'scatter' && made.length >= MAX_SCATTER_ITEMS };
}

/** Flatten, like Blender's Apply: the items stay where they are, in a plain Group with the Pattern's name */
export function flattenDecorPatternCommands(project: TProject, groupId: string): TProjectCommand[] {
	const group = project.film.decorGroups.find((item) => item.id === groupId);
	if (group == null || !isDecorPatternGroup(group)) return [];
	const { pattern: _pattern, ...plain } = group;
	return [{ type: 'updateFilm', film: { decorGroups: project.film.decorGroups.map((item) => (item.id === groupId ? plain : item)) } }];
}

/** ⌘G in Film: a plain Group of these Decor items, which leave any plain Group they were in. A Pattern's items stay its own */
export function groupDecorCommands(project: TProject, decorIds: readonly string[], id = createId('group')): { commands: TProjectCommand[]; group: TDecorGroup } | null {
	const ids = new Set(decorIds);
	if (!ids.size || project.film.decorGroups.some((group) => isDecorPatternGroup(group) && group.decorIds.some((item) => ids.has(item)))) return null;
	const others = project.film.decorGroups.flatMap((group) => {
		const kept = group.decorIds.filter((item) => !ids.has(item));
		return kept.length === 0 ? [] : [{ ...group, decorIds: kept }];
	});
	const group: TDecorGroup = { id, name: nextDecorGroupName(others, 'Group'), decorIds: project.film.decor.filter((item) => ids.has(item.id)).map((item) => item.id) };
	return { commands: [{ type: 'updateFilm', film: { decorGroups: [...others, group] } }], group };
}

/** ⇧⌘G in Film: the items stay, out of their plain Groups. A Pattern is Flatten's to take apart */
export function ungroupDecorCommands(project: TProject, groupIds: readonly string[]): TProjectCommand[] {
	const kept = project.film.decorGroups.filter((group) => !groupIds.includes(group.id) || isDecorPatternGroup(group));
	return kept.length === project.film.decorGroups.length ? [] : [{ type: 'updateFilm', film: { decorGroups: kept } }];
}

/** The Group that holds a Decor item, or null */
export function decorGroupOf(project: TProject, decorId: string): TDecorGroup | null {
	return project.film.decorGroups.find((group) => group.decorIds.includes(decorId)) ?? null;
}

/** "Row", then "Row 2" */
function nextDecorGroupName(groups: readonly TDecorGroup[], label: string): string {
	const names = new Set(groups.map((group) => group.name));
	if (!names.has(label)) return label;
	for (let index = 2; ; index++) if (!names.has(`${label} ${index}`)) return `${label} ${index}`;
}

/** Whether a name is one `nextDecorGroupName` gives for this label: "Zigzag" or "Zigzag 2" */
function isDefaultName(name: string, label: string): boolean {
	return name === label || new RegExp(`^${label} \\d+$`).test(name);
}

function round(value: number): number {
	return Math.round(value * 10000) / 10000;
}
