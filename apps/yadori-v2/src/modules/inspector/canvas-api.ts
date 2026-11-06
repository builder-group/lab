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
	select(refs: TCanvasRef[]): void;
	/** Pans to a check and opens its pin */
	focusFinding(finding: TFindingTarget): void;
	/** Pans to these things and selects them */
	focusItems(refs: TCanvasRef[]): void;
}
