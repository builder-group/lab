import React from 'react';
import type { DiagramDoc, Rect } from '@/modules/diagram';
import { diagramBounds } from '@/modules/diagram';

export type LabelMode = 'always' | 'hover' | 'selected' | 'never';
export type PortLabelStyle = 'markings' | 'standard';
export type WireLengthLabel = 'both' | 'run' | 'segment';
export type WheelDevice = 'mouse' | 'trackpad';
export type SheetOrientation = 'landscape' | 'portrait';

export interface SheetGuide {
	visible: boolean;
	shapeId: string;
	orientation: SheetOrientation;
	sizeWorld: number;
}

/** Saved settings rely on these field names. Add a field here and a line in `menus.ts` for a new option. */
export interface ViewSettings {
	showWireLabels: boolean;
	showWireNumbers: boolean;
	showComponentTooltips: boolean;
	componentNameMode: LabelMode;
	componentSpecsMode: LabelMode;
	hoverShowsActions: boolean;
	hoverShowsTooltips: boolean;
	showValidationPins: boolean;
	snapToComponents: boolean;
	wheelDevice: WheelDevice | null;
	showWiredPortLabels: boolean;
	portLabelStyle: PortLabelStyle;
	wireLabelFontSize: number;
	wireLengthLabel: WireLengthLabel;
	portRadius: number;
	sheetGuide: SheetGuide;
	leftPanelHidden: boolean;
	rightPanelHidden: boolean;
}

const SHEET_DEFAULT_SIZE = 2100;
const SHEET_MIN_SIZE = 400;
const SHEET_MAX_SIZE = 40000;
const SHEET_MARGIN = 0.025;

export const DEFAULT_PORT_RADIUS = 7;
export const FIT_PORT_RADIUS = 0;

export const DEFAULT_VIEW_SETTINGS: ViewSettings = {
	showWireLabels: true,
	showWireNumbers: false,
	showComponentTooltips: false,
	componentNameMode: 'always',
	componentSpecsMode: 'hover',
	hoverShowsActions: true,
	hoverShowsTooltips: true,
	showValidationPins: true,
	snapToComponents: true,
	wheelDevice: null,
	showWiredPortLabels: true,
	portLabelStyle: 'markings',
	wireLabelFontSize: 10,
	wireLengthLabel: 'both',
	portRadius: DEFAULT_PORT_RADIUS,
	sheetGuide: { visible: false, shapeId: 'iso-a', orientation: 'landscape', sizeWorld: SHEET_DEFAULT_SIZE },
	leftPanelHidden: false,
	rightPanelHidden: false
};

const STORAGE_KEY = 'wireframe-view-settings';

function readStored(): ViewSettings {
	try {
		const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Partial<ViewSettings>;
		return {
			...DEFAULT_VIEW_SETTINGS,
			...stored,
			sheetGuide: { ...DEFAULT_VIEW_SETTINGS.sheetGuide, ...stored.sheetGuide }
		};
	} catch {
		return DEFAULT_VIEW_SETTINGS;
	}
}

let current: ViewSettings | null = null;
const listeners = new Set<() => void>();

export function getViewSettings(): ViewSettings {
	current ??= typeof localStorage === 'undefined' ? DEFAULT_VIEW_SETTINGS : readStored();
	return current;
}

export function updateViewSettings(patch: Partial<ViewSettings>): void {
	current = { ...getViewSettings(), ...patch };
	try {
		localStorage.setItem(STORAGE_KEY, JSON.stringify(current));
	} catch {
		// Private windows can refuse storage; the choice still holds until reload.
	}
	listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

export function useViewSettings(): ViewSettings {
	return React.useSyncExternalStore(subscribe, getViewSettings, () => DEFAULT_VIEW_SETTINGS);
}

/** A label shows always, or for the hovered or selected component, depending on its mode. */
export function isLabelVisible(mode: LabelMode, isHovered: boolean, isSelected: boolean): boolean {
	if (mode === 'always') return true;
	if (mode === 'never') return false;
	return mode === 'selected' ? isSelected : isHovered || isSelected;
}

// Sheet guides --------------------------------------------------------------------

export const SHEET_SHAPES = [
	{ id: 'iso-a', label: 'ISO A', hint: 'A5 to A0', ratio: 1 / Math.SQRT2 },
	{ id: 'letter', label: 'Letter', hint: 'Letter (A), ANSI C, ANSI E', ratio: 8.5 / 11 },
	{ id: 'tabloid', label: 'Tabloid', hint: 'Tabloid (B), ANSI D', ratio: 11 / 17 },
	{ id: 'legal', label: 'Legal', hint: 'Legal only', ratio: 8.5 / 14 },
	{ id: 'square', label: 'Square', hint: 'No sheet prints square', ratio: 1 }
];

const sheetRatio = (shapeId: string): number =>
	SHEET_SHAPES.find((shape) => shape.id === shapeId)?.ratio ?? 1 / Math.SQRT2;

const clampSheetSize = (size: number): number =>
	Number.isFinite(size) ? Math.min(SHEET_MAX_SIZE, Math.max(SHEET_MIN_SIZE, Math.round(size))) : SHEET_DEFAULT_SIZE;

/** A sheet is centred on the canvas origin, and its long side is `sizeWorld`. */
export function sheetRect(guide: SheetGuide): Rect & { margin: number } {
	const size = clampSheetSize(guide.sizeWorld);
	const ratio = sheetRatio(guide.shapeId);
	const width = guide.orientation === 'landscape' ? size : size * ratio;
	const height = guide.orientation === 'landscape' ? size * ratio : size;
	return { x: -width / 2, y: -height / 2, width, height, margin: size * SHEET_MARGIN };
}

/** The sheet size that puts a corner under the pointer, for dragging the sheet's handle. */
export function sheetSizeAtPoint(guide: SheetGuide, x: number, y: number): number {
	const ratio = sheetRatio(guide.shapeId);
	const isLandscape = guide.orientation === 'landscape';
	const fromWidth = isLandscape ? Math.abs(x) * 2 : (Math.abs(x) * 2) / ratio;
	const fromHeight = isLandscape ? (Math.abs(y) * 2) / ratio : Math.abs(y) * 2;
	return clampSheetSize(Math.max(fromWidth, fromHeight));
}

/** The smallest sheet centred on the origin that holds the whole diagram. Null when it's empty. */
export function sheetSizeForDiagram(guide: SheetGuide, doc: DiagramDoc): number | null {
	const bounds = diagramBounds(doc);
	if (!bounds) return null;
	const reachX = Math.max(Math.abs(bounds.x), Math.abs(bounds.x + bounds.width));
	const reachY = Math.max(Math.abs(bounds.y), Math.abs(bounds.y + bounds.height));
	const size = sheetSizeAtPoint(guide, reachX, reachY);
	return clampSheetSize(size / (1 - SHEET_MARGIN * 2));
}
