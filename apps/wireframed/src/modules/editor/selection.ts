export interface Selection {
	nodeIds: string[];
	wireIds: string[];
}

export const EMPTY_SELECTION: Selection = { nodeIds: [], wireIds: [] };

export const selectNodes = (nodeIds: string[]): Selection => ({ nodeIds, wireIds: [] });
export const selectWires = (wireIds: string[]): Selection => ({ nodeIds: [], wireIds });

export const isSelectionEmpty = (selection: Selection): boolean =>
	selection.nodeIds.length === 0 && selection.wireIds.length === 0;

export function toggled(ids: string[], id: string): string[] {
	return ids.includes(id) ? ids.filter((candidate) => candidate !== id) : [...ids, id];
}

/** Drops anything no longer in the diagram, after an undo for example. */
export function withinDoc(selection: Selection, nodeIds: Set<string>, wireIds: Set<string>): Selection {
	const nodes = selection.nodeIds.filter((id) => nodeIds.has(id));
	const wires = selection.wireIds.filter((id) => wireIds.has(id));
	return nodes.length === selection.nodeIds.length && wires.length === selection.wireIds.length
		? selection
		: { nodeIds: nodes, wireIds: wires };
}
