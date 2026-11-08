import { type TPiece, tieOf } from '@/modules/project';
import { getPieceDefinition, layoutOf, railLayoutInfo, type TRailLayout } from '@/modules/simulation';

/** The parameters the Physics panel holds: how a piece behaves. Everything else is its Shape. */
const PHYSICS_PARAMS = ['bounce', 'damping', 'motorSpeed'];

/**
 * The fine values of a piece's Shape, in sub-panels named by their domain like Blender's (Transform › Delta Transform),
 * closed until opened: what gives a piece its look stays on top, what a builder tunes is one click away
 */
const SHAPE_SUB_PANELS: Record<string, readonly { id: string; title: string; names: readonly string[] }[]> = {
	platform: [{ id: 'edges', title: 'Edges', names: ['thickness'] }],
	rail: [
		{ id: 'turnShape', title: 'Turn Shape', names: ['opening', 'lip', 'bend', 'arc', 'sweep'] },
		{ id: 'gauge', title: 'Gauge', names: ['radius', 'gap'] }
	],
	tunnel: [{ id: 'walls', title: 'Walls', names: ['radius', 'bore', 'mouth'] }],
	windmill: [{ id: 'proportions', title: 'Proportions', names: ['bladeThickness', 'hubRadius', 'depth'] }],
	bowl: [{ id: 'edges', title: 'Edges', names: ['radius'] }]
};

/** A sub-panel of a piece's Shape: its remembered id, its domain as the title and its parameters */
export interface TShapeSubPanel {
	id: string;
	title: string;
	names: string[];
}

/**
 * A piece type's parameters by inspector panel: Shape for its size, which skins follow, with its fine values in named
 * sub-panels, and Physics for how it behaves. The moment a piece follows sits in its link panel. A Rail shows what its
 * layout uses.
 */
export function pieceParamPanels(type: string, railLayout?: TRailLayout): { shape: string[]; subPanels: TShapeSubPanel[]; physics: string[] } {
	const layout = layoutOf(type);
	const names =
		type === 'rail' ? railLayoutInfo[railLayout ?? 'path'].params : Object.keys(getPieceDefinition(type)?.params ?? {}).filter((name) => name !== 'entryDelay' && !(layout === 'catcher' && name === 'mirror'));
	const shape = names.filter((name) => !PHYSICS_PARAMS.includes(name));
	// Each sub-panel shows only what this piece, or this Rail's layout, has
	const subPanels = (SHAPE_SUB_PANELS[type] ?? []).map((panel) => ({ id: `piece.${type}.${panel.id}`, title: panel.title, names: panel.names.filter((name) => shape.includes(name)) })).filter((panel) => panel.names.length > 0);
	const inSub = new Set(subPanels.flatMap((panel) => panel.names));
	return {
		shape: shape.filter((name) => !inSub.has(name)).sort((a, b) => shapeRank(a) - shapeRank(b)),
		subPanels,
		physics: PHYSICS_PARAMS.filter((name) => names.includes(name))
	};
}

// Length leads, then the rest in the definition's order, Depth, and Thickness last: its name is too long for a half-width
// field with its value and unit at 1024, so it takes a whole row (PieceInspector) after the pairs
function shapeRank(name: string): number {
	if (name === 'length') return 0;
	if (name === 'thickness') return 4;
	return name === 'depth' ? 3 : 2;
}

/**
 * Whether the inspector shows the link panel: only for one piece that plays a note or follows a marble, as a piece
 * tied to nothing has nothing to show. Play a Note… and Move with a Marble… in its menus tie it.
 */
export function showsLinkPanel(pieces: TPiece[]): boolean {
	return pieces.length === 1 && tieOf(pieces[0]) != null;
}
