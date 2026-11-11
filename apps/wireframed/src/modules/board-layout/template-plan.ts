import { flattenOutline } from './drawing';
import { boxesOverlap, boxTouchesPolygon, shapeCorners } from './geometry';
import { itemBox } from './sheet';
import type { Board, Box, UnitSystem } from './types';

/**
 * The real-size template: one board, printed 1:1 across pages, with a check ruler on each.
 * Everything is drawn in millimetres on the PDF page, so nothing rasterises or rescales.
 */
export interface Paper {
	id: 'a4' | 'letter';
	label: string;
	widthMm: number;
	heightMm: number;
}

export const PAPERS: Record<UnitSystem, Paper> = {
	metric: { id: 'a4', label: 'A4', widthMm: 210, heightMm: 297 },
	imperial: { id: 'letter', label: 'Letter', widthMm: 215.9, heightMm: 279.4 }
};

/** Most printers can't reach closer to the edge than this. */
export const PAGE_MARGIN_MM = 10;
/** Room under the drawing for the sheet name and the check ruler. */
export const FOOTER_MM = 20;
/** Neighbouring pages repeat this much, so they can be lined up and taped. */
export const OVERLAP_MM = 10;
/** Clear space kept around the board, so its edge is never at a cut. */
const CONTENT_PADDING_MM = 5;

export interface TemplateTile {
	/** Row letter and column number: A1 is the top left page. */
	sheet: string;
	number: number;
	row: number;
	col: number;
	/** The part of the board this page shows, in mm from the board's top left. */
	source: Box;
	/** Where `source` lands on the page, in mm from the page's top left. Same size: it's 1:1. */
	pageX: number;
	pageY: number;
}

export interface TemplatePlan {
	paper: Paper;
	orientation: 'portrait' | 'landscape';
	pageWidthMm: number;
	pageHeightMm: number;
	rows: number;
	cols: number;
	tiles: TemplateTile[];
	/** Everything to print, in mm from the board's top left. */
	content: Box;
}

function pagesAlong(length: number, drawable: number): number {
	if (length <= drawable) return 1;
	return Math.ceil((length - OVERLAP_MM) / (drawable - OVERLAP_MM) - 1e-9);
}

function sheetName(row: number, col: number): string {
	let letters = '';
	for (let index = row; index >= 0; index = Math.floor(index / 26) - 1) letters = String.fromCharCode(65 + (index % 26)) + letters;
	return `${letters}${col + 1}`;
}

/** Everything on a board, parts hanging off its edge included. */
export function templateContent(board: Board): Box {
	const boxes = [{ x: 0, y: 0, w: board.dimensions.widthMm, h: board.dimensions.heightMm }, ...board.items.map(itemBox), ...board.trunkingRuns.map(itemBox)];
	const left = Math.min(...boxes.map((box) => box.x)) - CONTENT_PADDING_MM;
	const top = Math.min(...boxes.map((box) => box.y)) - CONTENT_PADDING_MM;
	return {
		x: left,
		y: top,
		w: Math.max(...boxes.map((box) => box.x + box.w)) + CONTENT_PADDING_MM - left,
		h: Math.max(...boxes.map((box) => box.y + box.h)) + CONTENT_PADDING_MM - top
	};
}

/** Lays pages over a board, whichever way round takes fewer sheets of paper. */
export function planTemplate(content: Box, paper: Paper): TemplatePlan {
	const layouts = (['portrait', 'landscape'] as const).map((orientation) => {
		const pageWidthMm = orientation === 'portrait' ? paper.widthMm : paper.heightMm;
		const pageHeightMm = orientation === 'portrait' ? paper.heightMm : paper.widthMm;
		const drawableWidth = pageWidthMm - PAGE_MARGIN_MM * 2;
		const drawableHeight = pageHeightMm - PAGE_MARGIN_MM * 2 - FOOTER_MM;
		return {
			orientation,
			pageWidthMm,
			pageHeightMm,
			drawableWidth,
			drawableHeight,
			cols: pagesAlong(content.w, drawableWidth),
			rows: pagesAlong(content.h, drawableHeight)
		};
	});
	const [portrait, landscape] = layouts as [(typeof layouts)[number], (typeof layouts)[number]];
	const portraitPages = portrait.cols * portrait.rows;
	const landscapePages = landscape.cols * landscape.rows;
	const chosen = landscapePages < portraitPages || (landscapePages === portraitPages && content.w > content.h) ? landscape : portrait;
	const tiles: TemplateTile[] = [];
	for (let row = 0; row < chosen.rows; row++) {
		for (let col = 0; col < chosen.cols; col++) {
			const x = content.x + col * (chosen.drawableWidth - OVERLAP_MM);
			const y = content.y + row * (chosen.drawableHeight - OVERLAP_MM);
			tiles.push({
				sheet: sheetName(row, col),
				number: tiles.length + 1,
				row,
				col,
				source: { x, y, w: chosen.drawableWidth, h: chosen.drawableHeight },
				pageX: PAGE_MARGIN_MM,
				pageY: PAGE_MARGIN_MM
			});
		}
	}
	return { paper, orientation: chosen.orientation, pageWidthMm: chosen.pageWidthMm, pageHeightMm: chosen.pageHeightMm, rows: chosen.rows, cols: chosen.cols, tiles, content };
}

/** Pages that would print nothing, like the middle of a wheel arch's cut-out, are left out. */
export function planBoardTemplate(board: Board, units: UnitSystem): TemplatePlan {
	const plan = planTemplate(templateContent(board), PAPERS[units]);
	const outline = flattenOutline(shapeCorners(board.shape, board.dimensions));
	const boxes = [...board.items, ...board.trunkingRuns].map(itemBox);
	const tiles = plan.tiles.filter((tile) => boxTouchesPolygon(tile.source, outline) || boxes.some((box) => boxesOverlap(box, tile.source)));
	return { ...plan, tiles: tiles.map((tile, index) => ({ ...tile, number: index + 1 })) };
}
