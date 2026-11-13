import { jsPDF } from 'jspdf';
import { flattenOutline } from './drawing';
import { shapeCorners } from './geometry';
import { OVERLAP_MM, PAGE_MARGIN_MM, planBoardTemplate, type TemplatePlan, type TemplateTile } from './template-plan';
import type { Board, UnitSystem } from './types';
import { formatLength, MM_PER_INCH } from './units';

export * from './template-plan';

// The PDF's built-in font has no double prime.
const pdfLength = (mm: number, units: UnitSystem): string => formatLength(mm, units).replace(/″/g, '"');

const RULER_TEXT: Record<UnitSystem, string> = {
	metric: 'Check: this ruler must measure exactly 100 mm. If it doesn\'t, print again at 100 % / "Actual size", not "Fit to page".',
	imperial: 'Check: this ruler must measure exactly 4 inches. If it doesn\'t, print again at 100 % / "Actual size", not "Fit to page".'
};
export const RULER_MM: Record<UnitSystem, number> = { metric: 100, imperial: 4 * MM_PER_INCH };

const GREY = 150;
const DARK = 40;

function drawRuler(doc: jsPDF, x: number, y: number, units: UnitSystem): void {
	const length = RULER_MM[units];
	const major = units === 'metric' ? 10 : MM_PER_INCH;
	const minor = units === 'metric' ? 1 : MM_PER_INCH / 8;
	doc.setDrawColor(0);
	doc.setLineWidth(0.3);
	doc.line(x, y, x + length, y);
	doc.setLineWidth(0.1);
	const count = Math.round(length / minor);
	for (let index = 0; index <= count; index++) {
		const at = x + index * minor;
		const isMajor = index % Math.round(major / minor) === 0;
		doc.line(at, y, at, y - (isMajor ? 3 : 1.5));
	}
	doc.setFontSize(6);
	doc.setTextColor(0);
	const labels = Math.round(length / major);
	for (let index = 0; index <= labels; index++) {
		doc.text(units === 'metric' ? String(index * 10) : `${index}`, x + index * major, y - 3.6, { align: 'center' });
	}
}

/** Corner marks at the edge of the drawn area, for lining pages up. */
function drawAlignmentMarks(doc: jsPDF, plan: TemplatePlan, tile: TemplateTile): void {
	const { pageX: x, pageY: y, source } = tile;
	const right = x + source.w;
	const bottom = y + source.h;
	doc.setDrawColor(GREY);
	doc.setLineWidth(0.1);
	doc.setLineDashPattern([1, 1], 0);
	if (tile.col < plan.cols - 1) doc.line(right - OVERLAP_MM, y, right - OVERLAP_MM, bottom);
	if (tile.row < plan.rows - 1) doc.line(x, bottom - OVERLAP_MM, right, bottom - OVERLAP_MM);
	if (tile.col > 0) doc.line(x + OVERLAP_MM, y, x + OVERLAP_MM, bottom);
	if (tile.row > 0) doc.line(x, y + OVERLAP_MM, right, y + OVERLAP_MM);
	doc.setLineDashPattern([], 0);
	const tick = 5;
	doc.setDrawColor(DARK);
	doc.setLineWidth(0.2);
	for (const [cornerX, cornerY, directionX, directionY] of [
		[x, y, 1, 1],
		[right, y, -1, 1],
		[x, bottom, 1, -1],
		[right, bottom, -1, -1]
	] as const) {
		doc.line(cornerX, cornerY, cornerX + tick * directionX, cornerY);
		doc.line(cornerX, cornerY, cornerX, cornerY + tick * directionY);
	}
}

function neighbourNote(plan: TemplatePlan, tile: TemplateTile): string {
	const notes: string[] = [];
	const name = (row: number, col: number) => plan.tiles.find((other) => other.row === row && other.col === col)?.sheet;
	const right = name(tile.row, tile.col + 1);
	const below = name(tile.row + 1, tile.col);
	if (right) notes.push(`right: ${right}`);
	if (below) notes.push(`below: ${below}`);
	if (notes.length === 0) return '';
	return `Overlaps ${OVERLAP_MM} mm. Tape to ${notes.join(', ')}.`;
}

function drawBoard(doc: jsPDF, board: Board, units: UnitSystem, toPageX: (x: number) => number, toPageY: (y: number) => number): void {
	const outline = flattenOutline(shapeCorners(board.shape, board.dimensions));
	const [first, ...rest] = outline;
	if (first) {
		let previous = first;
		const deltas = rest.map((point) => {
			const delta: [number, number] = [point.x - previous.x, point.y - previous.y];
			previous = point;
			return delta;
		});
		doc.setDrawColor(0);
		doc.setLineWidth(0.5);
		doc.lines(deltas, toPageX(first.x), toPageY(first.y), [1, 1], 'S', true);
	}
	for (const run of board.trunkingRuns) {
		doc.setDrawColor(GREY);
		doc.setLineWidth(0.25);
		if (run.style === 'cable-slot') doc.setLineDashPattern([2, 1.5], 0);
		doc.rect(toPageX(run.xMm), toPageY(run.yMm), run.widthMm, run.heightMm, 'S');
		doc.setLineDashPattern([], 0);
		doc.setFontSize(6);
		doc.setTextColor(GREY);
		const name = run.style === 'cable-slot' ? 'Cable slot' : 'Trunking';
		doc.text(`${name} ${pdfLength(run.widthMm, units)} × ${pdfLength(run.heightMm, units)}`, toPageX(run.xMm + run.widthMm / 2), toPageY(run.yMm + run.heightMm / 2), { align: 'center', baseline: 'middle' });
	}
	for (const item of board.items) {
		const x = toPageX(item.xMm);
		const y = toPageY(item.yMm);
		doc.setDrawColor(0);
		doc.setLineWidth(0.3);
		doc.rect(x, y, item.widthMm, item.heightMm, 'S');
		// A centre cross makes each part quick to line up when marking out.
		const middleX = x + item.widthMm / 2;
		const middleY = y + item.heightMm / 2;
		doc.setLineWidth(0.1);
		doc.line(middleX - 3, middleY, middleX + 3, middleY);
		doc.line(middleX, middleY - 3, middleX, middleY + 3);
		doc.setTextColor(DARK);
		doc.setFontSize(8);
		const room = Math.max(10, item.widthMm - 4);
		const lines = doc.splitTextToSize(item.label, room) as string[];
		doc.text(lines.slice(0, 2), middleX, y + Math.min(5, item.heightMm / 2), { align: 'center' });
		doc.setFontSize(6);
		doc.text(`${pdfLength(item.widthMm, units)} × ${pdfLength(item.heightMm, units)}`, middleX, y + item.heightMm - Math.min(2, item.heightMm / 4), { align: 'center' });
	}
}

/** Builds the template. Sets the PDF to ask printers for no scaling, though the ruler is the proof. */
export function buildTemplate(board: Board, units: UnitSystem): { doc: jsPDF; plan: TemplatePlan } {
	const plan = planBoardTemplate(board, units);
	const doc = new jsPDF({ orientation: plan.orientation, unit: 'mm', format: plan.paper.id === 'a4' ? 'a4' : 'letter', compress: false });
	doc.viewerPreferences({ PrintScaling: 'None' });
	doc.setProperties({ title: `${board.name} — real-size template` });
	for (const tile of plan.tiles) {
		if (tile.number > 1) doc.addPage(plan.paper.id === 'a4' ? 'a4' : 'letter', plan.orientation);
		const toPageX = (x: number) => tile.pageX + (x - tile.source.x);
		const toPageY = (y: number) => tile.pageY + (y - tile.source.y);
		doc.saveGraphicsState();
		doc.rect(tile.pageX, tile.pageY, tile.source.w, tile.source.h, null);
		doc.clip();
		doc.discardPath();
		drawBoard(doc, board, units, toPageX, toPageY);
		doc.restoreGraphicsState();
		drawAlignmentMarks(doc, plan, tile);

		const footerTop = tile.pageY + tile.source.h + 3;
		doc.setTextColor(DARK);
		doc.setFontSize(9);
		doc.text(`${board.name} — sheet ${tile.sheet} (${tile.number} of ${plan.tiles.length}, ${plan.rows} down × ${plan.cols} across)`, PAGE_MARGIN_MM, footerTop + 2.5);
		doc.setFontSize(7);
		const rulerNote = doc.splitTextToSize(RULER_TEXT[units], plan.pageWidthMm - PAGE_MARGIN_MM * 2 - RULER_MM[units] - 6) as string[];
		doc.text(rulerNote, PAGE_MARGIN_MM + RULER_MM[units] + 6, footerTop + 6.5);
		const note = neighbourNote(plan, tile);
		if (note) doc.text(note, PAGE_MARGIN_MM + RULER_MM[units] + 6, footerTop + 2.5);
		drawRuler(doc, PAGE_MARGIN_MM, footerTop + 13, units);
	}
	return { doc, plan };
}
