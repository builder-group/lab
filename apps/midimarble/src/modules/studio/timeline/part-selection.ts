import { partNoteKeys } from '@/modules/music';
import type { TSong, TSongPart } from '@/modules/project';

// Selecting a part's notes in its lane, as notes are selected on a marble's row, one lane at a time: whatever else was
// selected, notes of another lane included, gives way, so the selection is always one part's notes

/** A click on a part's note selects it alone; with ⇧ it joins the lane's selected notes, or leaves them when selected */
export function clickPartNote(selection: readonly string[], laneKeys: ReadonlySet<string>, key: string, isToggle: boolean): string[] {
	if (!isToggle) return [key];
	const inLane = selection.filter((item) => laneKeys.has(item));
	return inLane.includes(key) ? inLane.filter((item) => item !== key) : [...inLane, key];
}

/** A time marquee on a part's lane selects its notes from `from` to `to`; with ⇧ they join the lane's selected notes */
export function boxPartNotes(song: Pick<TSong, 'id' | 'start'>, part: Pick<TSongPart, 'id' | 'notes'>, selection: readonly string[], from: number, to: number, isAdding = false): string[] {
	const boxed = partNoteKeys(song, part, Math.min(from, to), Math.max(from, to));
	if (!isAdding) return boxed;
	const lane = new Set(partNoteKeys(song, part));
	return [...new Set([...selection.filter((key) => lane.has(key)), ...boxed])];
}
