import { renderRaster, type RasterOptions, type RenderedRaster } from '@/modules/exports/paint';
import { SHEETS as PAPER_SHEETS } from '@/modules/exports/paper';
import { drawnWidthMm, PDF_MARGIN_MM } from '@/modules/exports/raster';
import type { Scene } from '@/modules/exports/scene';
import type { DiagramDoc } from '@/modules/diagram/types';
import { CURRENCY_SYMBOLS, estimateCost, type Currency } from './estimate';

export { titleBlockRows } from '@/modules/exports/title-block';

export type SheetId = string;

/** Page sizes as they lie landscape, which fitDrawing turns to suit a drawing. */
export const SHEETS: { id: SheetId; label: string; widthMm: number; heightMm: number }[] = [
	{ id: 'fit', label: 'Fit to drawing', widthMm: 0, heightMm: 0 },
	...PAPER_SHEETS.map((sheet) => ({ id: sheet.id, label: sheet.label, widthMm: sheet.heightMm, heightMm: sheet.widthMm }))
];

const MARGIN_MM = PDF_MARGIN_MM;
const PX_PER_MM = 3.78;
const MAX_SINGLE_CANVAS_PIXELS = 24_000_000;
const TARGET_DPI = 200;
const LIST_ROW_MM = 5.5;

export interface PageFit {
	pageWidth: number;
	pageHeight: number;
	drawX: number;
	drawY: number;
	drawWidth: number;
	drawHeight: number;
}

/**
 * Fits a drawing on a sheet, centred, without distorting it. The sheet turns to suit the
 * drawing's shape. "Fit" makes a page the drawing's own size. Room can be kept along the bottom.
 */
export function fitDrawing(drawingPx: { width: number; height: number }, sheetId: SheetId, reservedMm: number): PageFit {
	const sheet = SHEETS.find((candidate) => candidate.id === sheetId);
	const naturalWidth = drawingPx.width / PX_PER_MM;
	const naturalHeight = drawingPx.height / PX_PER_MM;
	const isWide = drawingPx.width >= drawingPx.height;
	let pageWidth: number;
	let pageHeight: number;
	if (!sheet || sheet.id === 'fit') {
		pageWidth = naturalWidth + MARGIN_MM * 2;
		pageHeight = naturalHeight + MARGIN_MM * 2 + reservedMm;
	} else {
		pageWidth = isWide ? sheet.widthMm : sheet.heightMm;
		pageHeight = isWide ? sheet.heightMm : sheet.widthMm;
	}
	const roomWidth = pageWidth - MARGIN_MM * 2;
	const roomHeight = pageHeight - MARGIN_MM * 2 - reservedMm;
	const scale = Math.min(roomWidth / naturalWidth, roomHeight / naturalHeight);
	const drawWidth = naturalWidth * scale;
	const drawHeight = naturalHeight * scale;
	return {
		pageWidth,
		pageHeight,
		drawX: (pageWidth - drawWidth) / 2,
		drawY: MARGIN_MM + (roomHeight - drawHeight) / 2,
		drawWidth,
		drawHeight
	};
}

/** Pixels for one image held in a single canvas, such as a thumbnail. Pages use tiles instead. */
export function rasterScale(drawingPx: { width: number; height: number }, drawWidthMm: number): number {
	const wanted = ((drawWidthMm / 25.4) * TARGET_DPI) / drawingPx.width;
	const limit = Math.sqrt(MAX_SINGLE_CANVAS_PIXELS / (drawingPx.width * drawingPx.height));
	return Math.min(Math.max(1, wanted), limit);
}

export interface PdfPage {
	name: string;
	doc: DiagramDoc;
	scene: Scene;
	/** Page size in mm, already turned to the drawing. Leave out for a page the drawing's own size. */
	sheet?: { widthMm: number; heightMm: number } | null;
	/** Pixels on the long edge, when there's no sheet. */
	targetLongPx?: number;
	includePartsList: boolean;
	currency: Currency;
}

const dataUrl = (blob: Blob): Promise<string> =>
	new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => resolve(String(reader.result));
		reader.onerror = () => reject(reader.error ?? new Error('Could not read the image.'));
		reader.readAsDataURL(blob);
	});

/** Where the raster goes on a page of a known size: centred and in proportion, inside the margins. */
export function placeOnSheet(drawing: { width: number; height: number }, sheet: { widthMm: number; heightMm: number }): PageFit {
	const roomWidth = sheet.widthMm - MARGIN_MM * 2;
	const roomHeight = sheet.heightMm - MARGIN_MM * 2;
	const scale = Math.min(roomWidth / drawing.width, roomHeight / drawing.height);
	const drawWidth = drawing.width * scale;
	const drawHeight = drawing.height * scale;
	return {
		pageWidth: sheet.widthMm,
		pageHeight: sheet.heightMm,
		drawX: (sheet.widthMm - drawWidth) / 2,
		drawY: (sheet.heightMm - drawHeight) / 2,
		drawWidth,
		drawHeight
	};
}

type RenderOptions = Pick<RasterOptions, 'signal' | 'onProgress' | 'limits'>;

export interface BuiltPdf {
	blob: Blob;
	raster: RenderedRaster;
	dpi: number;
}

export async function buildPdf(page: PdfPage, options: RenderOptions = {}): Promise<BuiltPdf> {
	const { scene, sheet, name } = page;
	const fit = sheet ? placeOnSheet(scene.bounds, sheet) : fitDrawing(scene.bounds, 'fit', 0);
	const raster = await renderRaster(scene, {
		format: 'pdf',
		...(sheet ? { pageWidthMm: drawnWidthMm(sheet.widthMm, 'pdf') } : page.targetLongPx ? { targetLongPx: page.targetLongPx } : { pageWidthMm: fit.drawWidth }),
		...options
	});
	const { jsPDF } = await import('jspdf');
	const pdf = new jsPDF({
		orientation: fit.pageWidth >= fit.pageHeight ? 'landscape' : 'portrait',
		unit: 'mm',
		format: [fit.pageWidth, fit.pageHeight],
		compress: true
	});
	pdf.setProperties({ title: name, creator: 'Wireframed' });
	for (const tile of raster.tiles) {
		const image = await dataUrl(tile.blob);
		pdf.addImage(
			image,
			'PNG',
			fit.drawX + (tile.x / raster.width) * fit.drawWidth,
			fit.drawY + (tile.y / raster.height) * fit.drawHeight,
			(tile.width / raster.width) * fit.drawWidth,
			(tile.height / raster.height) * fit.drawHeight,
			undefined,
			'FAST'
		);
	}
	if (page.includePartsList) addPartsList(pdf, page);
	return { blob: pdf.output('blob'), raster, dpi: Math.round(raster.width / (fit.drawWidth / 25.4)) };
}

type Pdf = InstanceType<typeof import('jspdf').jsPDF>;

/** Parts, cable and terminals on portrait A4 pages after the drawing. */
function addPartsList(pdf: Pdf, page: PdfPage): void {
	const { currency } = page;
	const estimate = estimateCost(page.doc);
	const symbol = CURRENCY_SYMBOLS[currency];
	const pageHeight = 297;
	const right = 210 - MARGIN_MM;
	const money = (value: { gbp: number; usd: number; eur: number }): string => `${symbol}${value[currency].toFixed(2)}`;
	let y = 0;
	const newPage = (): void => {
		pdf.addPage([210, pageHeight], 'portrait');
		y = MARGIN_MM + 6;
	};
	const need = (space: number): void => {
		if (y + space > pageHeight - MARGIN_MM) newPage();
	};
	const heading = (text: string, total?: string): void => {
		need(LIST_ROW_MM * 3);
		y += 4;
		pdf.setFontSize(12);
		pdf.setTextColor(20);
		pdf.text(text, MARGIN_MM, y);
		if (total) pdf.text(total, right, y, { align: 'right' });
		y += 2;
		pdf.setDrawColor(120);
		pdf.line(MARGIN_MM, y, right, y);
		y += LIST_ROW_MM;
	};
	const row = (label: string, quantity: string, cost: string): void => {
		need(LIST_ROW_MM);
		pdf.setFontSize(9);
		pdf.setTextColor(20);
		pdf.text((pdf.splitTextToSize(label, 125) as string[])[0] ?? '', MARGIN_MM, y);
		pdf.setTextColor(110);
		pdf.text(quantity, right - 28, y, { align: 'right' });
		pdf.setTextColor(20);
		pdf.text(cost, right, y, { align: 'right' });
		y += LIST_ROW_MM;
	};

	newPage();
	pdf.setFontSize(16);
	pdf.setTextColor(20);
	pdf.text(`Parts list: ${page.name}`, MARGIN_MM, y, { maxWidth: right - MARGIN_MM });
	y += 7;
	pdf.setFontSize(9);
	pdf.setTextColor(110);
	pdf.text(`Rough estimate ${money(estimate.total)}. Prices are typical figures for planning.`, MARGIN_MM, y);
	y += 4;

	heading('Parts', money(estimate.partsTotal));
	for (const line of estimate.parts) row(line.label, `× ${line.count}`, money(line.cost));
	for (const label of estimate.unpriced) row(label, '', 'No price');
	if (estimate.cables.length > 0) {
		heading('Cable', money(estimate.wiringTotal));
		for (const line of estimate.cables) {
			const cost = line.size === 'Supplied' ? '' : money(line.cost);
			row(`${line.size} ${line.cable}${line.solar ? ' solar' : ''}`, `${Number(line.metres.toFixed(1))} m`, cost);
		}
	}
	if (estimate.consumables.length > 0) {
		heading('Terminals and heat shrink', money(estimate.consumablesTotal));
		for (const line of estimate.consumables) row(`${line.label} ${line.description}`, `× ${line.quantity}`, money(line.cost));
	}
}
