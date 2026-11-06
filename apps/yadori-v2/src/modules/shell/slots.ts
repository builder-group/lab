import type React from 'react';
import type { TRightPanel } from './ShellCx';

/**
 * What fills the shell. Each slot is a plain component that reads what it needs through `useShellCx`, `useProjectCx` and
 * `useCanvasCx`. Fill them in `src/routes/index.tsx`.
 */
export interface TShellSlots {
	/** The sidebar's Parts tab: Not placed, Placed and List only */
	partsPanel: React.ComponentType;
	/** The sidebar's Catalog tab */
	catalogPanel: React.ComponentType;
	/** The parts list table, when the `Parts list` tab is chosen in the title bar */
	partsList: React.ComponentType;
	/** The canvas with its tool rail, for the canvas in the current view */
	canvas: React.ComponentType;
	/** Between sidebar and canvas. Hidden over the parts list. */
	toolRail: React.ComponentType;
	/** One component per kind of right panel, given the panel it shows */
	rightPanel: TRightPanelSlots;
	/** At the foot of the right column while another panel holds it: what's selected */
	selectionDock?: React.ComponentType;
	/** Above everything, such as the search-everything field */
	overlay?: React.ComponentType;
}

export type TRightPanelSlots = {
	[TKind in TRightPanel['kind']]: React.ComponentType<{ panel: Extract<TRightPanel, { kind: TKind }> }>;
};
