import { createId, isPatternGroup, type TPiece, type TGroup, type TMarble, type TPatternGroup,  type TProject, type TProjectCommand, parseGroupKey, tieOf, toGroupKey } from '@/modules/project';
import { patternOfPiece } from '@/modules/building';
import type { StudioCx } from '@/modules/studio';
import { groupSelection } from './PatternsCx';
import { startRailOf } from '@/modules/scene';

/** The selected pieces a Group can hold */
function selectedPieces(project: TProject, selection: readonly string[]): TPiece[] {
	return project.track.pieces.filter((piece) => selection.includes(piece.id));
}

/** The marble a piece is tied to: the note it plays or the Rail it starts on */
function marbleOfPiece(project: TProject, piece: TPiece): string | null {
	return tieOf(piece)?.marbleId ?? project.marbles.find((marble) => startRailOf(project, marble.id)?.id === piece.id)?.id ?? null;
}

/** "Group", then "Group 2" */
export function nextPlainGroupName(groups: readonly TGroup[], label = 'Group'): string {
	const names = new Set(groups.map((group) => group.name));
	if (!names.has(label)) return label;
	for (let index = 2; ; index++) if (!names.has(`${label} ${index}`)) return `${label} ${index}`;
}

/** A new plain Group of these pieces, which leave any plain Group they were in */
export function groupCommands(project: TProject, pieces: readonly TPiece[], id: string): { commands: TProjectCommand[]; group: TGroup } {
	const ids = new Set(pieces.map((piece) => piece.id));
	const marbles = new Set(pieces.map((piece) => marbleOfPiece(project, piece)));
	const [marbleId] = marbles;
	const emptied: string[] = [];
	const shrunk: TProjectCommand[] = [];
	for (const group of project.track.groups) {
		const kept = group.pieceIds.filter((pieceId) => !ids.has(pieceId));
		if (kept.length === group.pieceIds.length) continue;
		if (kept.length > 0) shrunk.push({ type: 'addGroup', group: { ...group, pieceIds: kept } });
		else emptied.push(group.id);
	}
	const group: TGroup = { id, name: nextPlainGroupName(project.track.groups.filter((item) => !emptied.includes(item.id))), ...(marbles.size === 1 && marbleId != null ? { marbleId } : {}), pieceIds: pieces.map((piece) => piece.id) };
	return { commands: [...(emptied.length > 0 ? [{ type: 'removeGroups' as const, groupIds: emptied }] : []), ...shrunk, { type: 'addGroup', group }], group };
}

/** The Groups a selection touches: selected themselves or through one of their pieces */
function selectedGroups(project: TProject, selection: readonly string[]): TGroup[] {
	const keys = new Set(selection.flatMap((key) => parseGroupKey(key) ?? []));
	return project.track.groups.filter((group) => keys.has(group.id) || group.pieceIds.some((id) => selection.includes(id)));
}

/** The live Pattern the selection stands for, which Flatten turns into plain pieces */
export function selectedPattern(cx: StudioCx): TPatternGroup | null {
	const selection = cx.$selection.get();
	return cx.project?.track.groups.filter(isPatternGroup).find((group) => selection.some((key) => parseGroupKey(key) === group.id || group.pieceIds.includes(key))) ?? null;
}

/** The plain Group selected as a whole, as a click on its block or its row does */
export function selectedPlainGroup(project: TProject, selection: readonly string[]): TGroup | null {
	// Its key, or exactly its pieces, as a click on its folder or Flatten leaves them, so it reads by the name Layers gives it
	const isWhole = (group: TGroup): boolean => selection.includes(toGroupKey(group.id)) || (selection.length === group.pieceIds.length && group.pieceIds.every((id) => selection.includes(id)));
	return project.track.groups.find((group) => !isPatternGroup(group) && isWhole(group)) ?? null;
}

export function canGroup(cx: StudioCx): boolean {
	const project = cx.project;
	return project != null && selectedPieces(project, cx.$selection.get()).length > 0;
}

export function canUngroup(cx: StudioCx): boolean {
	const project = cx.project;
	return project != null && selectedGroups(project, cx.$selection.get()).length > 0;
}

/** ⌘G, like Figma's: one Undo step, and the Group is what's selected. A live Pattern's pieces stay its own */
export function groupSelected(cx: StudioCx): void {
	const project = cx.project;
	if (project == null) return;
	const pieces = selectedPieces(project, cx.$selection.get());
	const live = pieces.flatMap((piece) => patternOfPiece(project, piece.id) ?? [])[0];
	if (live != null) {
		cx.patterns.tellLocked(live);
		return;
	}
	if (!pieces.length) return;
	const { commands, group } = groupCommands(project, pieces, createId('group'));
	if (cx.execute(commands, { label: 'Group' })) cx.$selection.set(groupSelection(group));
}

/** ⇧⌘G, like Figma's: the pieces stay, selected. A Pattern is Flatten's to take apart */
export function ungroupSelected(cx: StudioCx): void {
	const project = cx.project;
	if (project == null) return;
	const groups = selectedGroups(project, cx.$selection.get());
	const live = groups.find(isPatternGroup);
	if (live != null) {
		cx.patterns.tellLocked(live);
		return;
	}
	if (!groups.length) return;
	if (cx.execute([{ type: 'removeGroups', groupIds: groups.map((group) => group.id) }])) cx.$selection.set(groups.flatMap((group) => group.pieceIds));
}

/** The span a plain Group's block fills on its marble's row, from the notes its pieces play. Null without any */
export function plainGroupSpan(project: TProject, marble: TMarble, group: TGroup): { from: number; to: number } | null {
	const hitIds = new Set(project.track.pieces.filter((piece) => group.pieceIds.includes(piece.id) && tieOf(piece)?.marbleId === marble.id).map((piece) => tieOf(piece)?.hitId));
	const times = marble.hits.filter((hit) => hitIds.has(hit.id)).map((hit) => hit.time);
	return times.length > 0 ? { from: Math.min(...times), to: Math.max(...times) } : null;
}
