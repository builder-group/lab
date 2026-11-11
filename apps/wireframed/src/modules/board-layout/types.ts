/** Saved diagrams rely on these field names, in `DiagramDoc.boardLayout`. */
export type BoardShape = 'rectangle' | 'wheel-arch-left' | 'wheel-arch-right' | 'wheel-arch-center' | 'custom';

export const BOARD_SHAPES: BoardShape[] = ['rectangle', 'wheel-arch-left', 'wheel-arch-right', 'wheel-arch-center', 'custom'];

export type UnitSystem = 'metric' | 'imperial';

/** A corner of a drawn outline, in millimetres from the board's top left. `r` rounds it. */
export interface OutlinePoint {
	x: number;
	y: number;
	r?: number;
}

export interface BoardDimensions {
	widthMm: number;
	heightMm: number;
	archWidthMm?: number;
	archHeightMm?: number;
	archCornerRadiusMm?: number;
	archInsetXMm?: number;
	outline?: OutlinePoint[];
}

export interface GridInfo {
	subRowHeight: number;
	mainRowCount: number;
	boardPadding: number;
	trunkingHeight: number;
}

export interface BoardItem {
	id: string;
	componentId: string;
	label: string;
	xMm: number;
	yMm: number;
	widthMm: number;
	heightMm: number;
	/** Empty for an extra part that isn't on the schematic. */
	diagramNodeId?: string;
	category?: string;
	rotation?: number;
	locked?: boolean;
	/** Someone typed its real size, so it no longer follows the catalogue. */
	customSize?: boolean;
}

export type TrunkingOrientation = 'horizontal' | 'vertical';
export type TrunkingStyle = 'slotted' | 'cable-slot';

export interface TrunkingRun {
	id: string;
	xMm: number;
	yMm: number;
	widthMm: number;
	heightMm: number;
	orientation: TrunkingOrientation;
	style: TrunkingStyle;
}

export interface Board {
	id: string;
	name: string;
	x: number;
	y: number;
	shape: BoardShape;
	dimensions: BoardDimensions;
	gridInfo: GridInfo;
	items: BoardItem[];
	trunkingRuns: TrunkingRun[];
	sizeLocked?: boolean;
	fromZoneId?: string;
	showRows?: boolean;
}

export interface BoardCamera {
	scale: number;
	panX: number;
	panY: number;
}

/** All of a diagram's boards, as the board view works with them. */
export interface BoardSheet {
	boards: Board[];
	activeBoardId: string;
	unitSystem: UnitSystem;
	camera: BoardCamera;
	cameraSaved: boolean;
	hasAutoLayouted: boolean;
	skippedNodeIds: string[];
	showLabels: boolean;
	snapping: boolean;
}

/** The form a sheet is saved in, on `DiagramDoc.boardLayout`. */
export interface SavedBoardLayout {
	items: BoardItem[];
	trunkingRuns: TrunkingRun[];
	boardShape: BoardShape;
	boardDimensions: BoardDimensions;
	gridInfo: GridInfo;
	unitSystem: UnitSystem;
	scale: number;
	panX: number;
	panY: number;
	hasAutoLayouted: boolean;
	version: number;
	boards: Board[];
	activeBoardId: string;
	skippedNodeIds: string[];
	showLabels: boolean;
	snapping: boolean;
	cameraSaved: boolean;
}

export interface Box {
	x: number;
	y: number;
	w: number;
	h: number;
}
