import type { createState } from 'feature-state';
import type { TCore } from '@/environment/core';

/** One selected thing */
export interface TCanvasRef {
	kind: 'placement' | 'frame' | 'run' | 'joint' | 'note';
	id: string;
}

/** What a check points at */
export type TFindingTarget = Pick<TCore.Finding, 'instanceKey' | 'placementIds' | 'runIds'>;

/** What the panels need from the canvas. `CanvasCx` is the one the window passes in. */
export interface TCanvasApi {
	readonly $selection: ReturnType<typeof createState<TCanvasRef[]>>;
	/** The roll in hand, by its material. Undefined when nothing is picked up, null for the undecided roll. */
	readonly $heldMaterial: ReturnType<typeof createState<string | null | undefined>>;
	/** Someone asked to choose a material for what's selected, by key */
	readonly $isMaterialAsked: ReturnType<typeof createState<boolean>>;
	/** How far what's selected has been dragged so far, for what's said about it to follow */
	readonly $moveOffset: ReturnType<typeof createState<{ dx: number; dy: number } | null>>;
	/** A frame as it's being resized */
	readonly $frameResize: ReturnType<typeof createState<{ id: string; box: { x: number; y: number; width: number; height: number } } | null>>;
	select(refs: TCanvasRef[]): void;
	/** Pans to a check and opens its pin */
	focusFinding(finding: TFindingTarget): void;
	/** Pans to these things and selects them. From a check it stays at the zoom a person is working at. */
	focusItems(refs: TCanvasRef[], isKeepingZoom?: boolean): void;
	/** The box around what's selected, in millimetres */
	selectionBox(): { x: number; y: number; width: number; height: number } | null;
	/** How many things align and distribute would move apart: a group counts as one */
	selectionUnits(): number;
	alignSelection(edge: 'left' | 'center-x' | 'right' | 'top' | 'center-y' | 'bottom'): void;
	distributeSelection(axis: 'x' | 'y'): void;
	moveSelectionTo(target: { x?: number; y?: number }): void;
	rotateSelectionTo(rotation: number): void;
	/** The add panel, for a list with no canvas to place on */
	addToList(client: { x: number; y: number }): void;
}
