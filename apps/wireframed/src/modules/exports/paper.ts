import paper from './paper.json';
import { drawnWidthMm, PRINT_DPI, rasterLimits, sheetFitsAtPrintDensity, type RasterFormat } from './raster';

export type Orientation = 'portrait' | 'landscape';

export interface Sheet {
	id: string;
	label: string;
	sublabel: string;
	widthMm: number;
	heightMm: number;
	shape: string;
}

export interface PaperShape {
	id: string;
	label: string;
	sublabel: string;
	ratio: number;
}

export interface Quality {
	id: string;
	label: string;
	targetLongMm: number;
}

/** A5 to A0, then the ANSI sheets and Legal. Listed short edge first. */
export const SHEETS: Sheet[] = paper.sheets;
export const PAPER_SHAPES: PaperShape[] = paper.shapes;
export const QUALITIES: Quality[] = paper.qualities;

export const sheetsOfShape = (shape: string): Sheet[] => SHEETS.filter((sheet) => sheet.shape === shape);
export const hasSheets = (shape: string): boolean => sheetsOfShape(shape).length > 0;

export const orientedSize = (sheet: Pick<Sheet, 'widthMm' | 'heightMm'>, orientation: Orientation) =>
	orientation === 'landscape'
		? { widthMm: sheet.heightMm, heightMm: sheet.widthMm }
		: { widthMm: sheet.widthMm, heightMm: sheet.heightMm };

/** Width over height of a paper shape on the page. */
export function shapeAspect(shape: string, orientation: Orientation): number {
	const ratio = PAPER_SHAPES.find((candidate) => candidate.id === shape)?.ratio ?? 1 / Math.SQRT2;
	return orientation === 'landscape' ? 1 / ratio : ratio;
}

export const longEdgePixels = (quality: Quality): number => Math.round((quality.targetLongMm / 25.4) * PRINT_DPI);

/** The largest sheet of a shape this device can print at full density in this format. */
export function largestPrintableSheet(shape: string, format: RasterFormat, limits = rasterLimits()): Sheet | null {
	const fitting = sheetsOfShape(shape).filter((sheet) =>
		sheetFitsAtPrintDensity(drawnWidthMm(sheet.widthMm, format), sheet.widthMm / sheet.heightMm, format, limits)
	);
	return fitting[fitting.length - 1] ?? null;
}
