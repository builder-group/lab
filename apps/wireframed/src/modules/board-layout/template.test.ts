import { describe, expect, it } from 'vitest';
import { flattenOutline } from './drawing';
import { shapeCorners } from './geometry';
import { createBoard } from './sheet';
import { buildTemplate, FOOTER_MM, OVERLAP_MM, PAGE_MARGIN_MM, PAPERS, planBoardTemplate, planTemplate, RULER_MM, templateContent } from './template';
import type { Board } from './types';
import { MM_PER_INCH } from './units';

const PT_PER_MM = 72 / MM_PER_INCH;

function mediaBoxes(pdf: string): number[][] {
	return [...pdf.matchAll(/\/MediaBox \[([^\]]+)\]/g)].map((match) => (match[1] as string).trim().split(/\s+/).map(Number));
}

const board = (widthMm: number, heightMm: number, extra: Partial<Board> = {}): Board => createBoard({ name: 'Main board', dimensions: { widthMm, heightMm }, ...extra });

describe('page plan', () => {
	it.each([
		[100, 100, 'metric'],
		[190, 100, 'metric'],
		[800, 500, 'metric'],
		[1200, 700, 'metric'],
		[2440, 1220, 'metric'],
		[800, 500, 'imperial'],
		[300, 1500, 'imperial']
	] as const)('covers every point of a %d × %d board on %s paper', (width, height, units) => {
		const content = templateContent(board(width, height));
		const plan = planTemplate(content, PAPERS[units]);
		expect(plan.tiles).toHaveLength(plan.rows * plan.cols);
		for (const tile of plan.tiles) {
			// Stays inside what a printer can reach, with the footer below it.
			expect(tile.pageX).toBeGreaterThanOrEqual(PAGE_MARGIN_MM);
			expect(tile.pageY).toBeGreaterThanOrEqual(PAGE_MARGIN_MM);
			expect(tile.pageX + tile.source.w).toBeLessThanOrEqual(plan.pageWidthMm - PAGE_MARGIN_MM + 1e-9);
			expect(tile.pageY + tile.source.h).toBeLessThanOrEqual(plan.pageHeightMm - PAGE_MARGIN_MM - FOOTER_MM + 1e-9);
		}
		for (let x = content.x; x <= content.x + content.w; x += 17.3) {
			for (let y = content.y; y <= content.y + content.h; y += 17.3) {
				const covered = plan.tiles.some((tile) => x >= tile.source.x - 1e-9 && x <= tile.source.x + tile.source.w + 1e-9 && y >= tile.source.y - 1e-9 && y <= tile.source.y + tile.source.h + 1e-9);
				expect(covered).toBe(true);
			}
		}
		const last = plan.tiles[plan.tiles.length - 1];
		if (!last) throw new Error('no tiles');
		expect(last.source.x + last.source.w).toBeGreaterThanOrEqual(content.x + content.w - 1e-9);
		expect(last.source.y + last.source.h).toBeGreaterThanOrEqual(content.y + content.h - 1e-9);
	});
	it('repeats exactly the overlap between neighbouring pages', () => {
		const plan = planTemplate(templateContent(board(800, 500)), PAPERS.metric);
		const first = plan.tiles[0];
		const next = plan.tiles[1];
		const below = plan.tiles[plan.cols];
		if (!first || !next || !below) throw new Error('expected several pages');
		expect(first.source.x + first.source.w - next.source.x).toBeCloseTo(OVERLAP_MM, 9);
		expect(first.source.y + first.source.h - below.source.y).toBeCloseTo(OVERLAP_MM, 9);
	});
	it('fits a small board on one page, and names pages by row and column', () => {
		const small = planTemplate(templateContent(board(150, 150)), PAPERS.metric);
		expect(small.tiles.map((tile) => tile.sheet)).toEqual(['A1']);
		const big = planTemplate(templateContent(board(800, 500)), PAPERS.metric);
		expect(big.tiles[big.cols]?.sheet).toBe('B1');
		expect(big.tiles[1]?.sheet).toBe('A2');
	});
	it('takes in parts hanging off the board', () => {
		const items = [{ id: 'a', componentId: 'x', label: 'x', xMm: -30, yMm: 20, widthMm: 50, heightMm: 50 }];
		expect(templateContent(board(150, 150, { items })).x).toBe(-35);
	});
	it('chooses the way round that uses less paper', () => {
		const wide = planTemplate(templateContent(board(250, 150)), PAPERS.metric);
		expect(wide.orientation).toBe('landscape');
		expect(wide.tiles).toHaveLength(1);
		const tall = planTemplate(templateContent(board(150, 240)), PAPERS.metric);
		expect(tall.orientation).toBe('portrait');
		expect(tall.tiles).toHaveLength(1);
	});
});

describe('pages with nothing on them', () => {
	it('leaves out what falls wholly in a wheel arch, and renumbers', () => {
		const shaped = board(1300, 1100, { shape: 'wheel-arch-left', dimensions: { widthMm: 1300, heightMm: 1100, archWidthMm: 700, archHeightMm: 500, archCornerRadiusMm: 10 } });
		const plan = planBoardTemplate(shaped, 'metric');
		const full = planTemplate(templateContent(shaped), PAPERS.metric);
		expect(plan.tiles.length).toBeLessThan(full.tiles.length);
		expect(plan.tiles.map((tile) => tile.number)).toEqual(plan.tiles.map((_tile, index) => index + 1));
		for (const tile of plan.tiles) expect(tile.source.x < 650 && tile.source.y > 650 && tile.source.x + tile.source.w < 690 && tile.source.y > 700).toBe(false);
		const { doc } = buildTemplate(shaped, 'metric');
		expect(doc.output()).not.toContain('undefined');
	});
	it('keeps a part hanging over the cut-out', () => {
		const items = [{ id: 'a', componentId: 'x', label: 'x', xMm: 30, yMm: 950, widthMm: 40, heightMm: 40 }];
		const shaped = board(1300, 1100, { items, shape: 'wheel-arch-left', dimensions: { widthMm: 1300, heightMm: 1100, archWidthMm: 700, archHeightMm: 500, archCornerRadiusMm: 10 } });
		const plan = planBoardTemplate(shaped, 'metric');
		for (const [x, y] of [[30, 950], [70, 950], [30, 990], [70, 990]] as const) {
			expect(plan.tiles.some((tile) => x >= tile.source.x && x <= tile.source.x + tile.source.w && y >= tile.source.y && y <= tile.source.y + tile.source.h)).toBe(true);
		}
	});
	it('keeps every page of a rectangle', () => {
		const rectangle = board(800, 500);
		expect(planBoardTemplate(rectangle, 'metric').tiles).toHaveLength(planTemplate(templateContent(rectangle), PAPERS.metric).tiles.length);
	});
});

describe('the PDF itself', () => {
	const part = { id: 'p', componentId: 'x', label: 'Fuse', xMm: 40, yMm: 50, widthMm: 123, heightMm: 77 };

	it('makes pages of the real paper size, in points', () => {
		const { doc, plan } = buildTemplate(board(800, 500, { items: [part] }), 'metric');
		const pdf = doc.output();
		const boxes = mediaBoxes(pdf);
		expect(boxes.length).toBeGreaterThan(1);
		expect(boxes).toHaveLength(plan.tiles.length);
		for (const box of boxes) {
			const longSide = Math.max(box[2] as number, box[3] as number);
			const shortSide = Math.min(box[2] as number, box[3] as number);
			expect(longSide / PT_PER_MM).toBeCloseTo(297, 1);
			expect(shortSide / PT_PER_MM).toBeCloseTo(210, 1);
		}
		const { doc: letter } = buildTemplate(board(800, 500), 'imperial');
		const [box] = mediaBoxes(letter.output());
		if (!box) throw new Error('no page');
		expect(Math.max(box[2] as number, box[3] as number) / PT_PER_MM).toBeCloseTo(279.4, 1);
		expect(Math.min(box[2] as number, box[3] as number) / PT_PER_MM).toBeCloseTo(215.9, 1);
	});
	it('asks printers not to scale', () => {
		expect(buildTemplate(board(300, 300), 'metric').doc.output()).toMatch(/\/PrintScaling\s*\/None/);
	});
	it('draws a part at its real size, to well under a tenth of a millimetre', () => {
		const pdf = buildTemplate(board(150, 180, { items: [part] }), 'metric').doc.output();
		const rectangles = [...pdf.matchAll(/([\d.-]+) ([\d.-]+) ([\d.-]+) ([\d.-]+) re\s+S/g)].map((match) => match.slice(1, 5).map(Number));
		const found = rectangles.find(([, , w, h]) => Math.abs(Math.abs(w as number) - part.widthMm * PT_PER_MM) < 1 && Math.abs(Math.abs(h as number) - part.heightMm * PT_PER_MM) < 1);
		if (!found) throw new Error(`part not found in ${rectangles.length} rectangles`);
		expect(Math.abs(found[2] as number) / PT_PER_MM).toBeCloseTo(part.widthMm, 1);
		expect(Math.abs(found[3] as number) / PT_PER_MM).toBeCloseTo(part.heightMm, 1);
		expect(Math.abs(Math.abs(found[2] as number) / PT_PER_MM - part.widthMm)).toBeLessThan(0.02);
		// 5 mm of clear space, then 40 mm in from the board's edge.
		expect((found[0] as number) / PT_PER_MM).toBeCloseTo(PAGE_MARGIN_MM + 5 + part.xMm, 1);
	});
	it.each(['metric', 'imperial'] as const)('draws a check ruler of the real length on every page, %s', (units) => {
		const { doc, plan } = buildTemplate(board(800, 500), units);
		const pdf = doc.output();
		// The ruler's backbone is the only horizontal line of its length on a page.
		const want = RULER_MM[units] * PT_PER_MM;
		const lines = [...pdf.matchAll(/([\d.-]+) ([\d.-]+) m\s+([\d.-]+) ([\d.-]+) l\s+S/g)].map((match) => match.slice(1, 5).map(Number));
		const rulers = lines.filter(([x1, y1, x2, y2]) => y1 === y2 && Math.abs((x2 as number) - (x1 as number) - want) < 0.05);
		expect(rulers).toHaveLength(plan.tiles.length);
		for (const [x1, , x2] of rulers) {
			expect(((x2 as number) - (x1 as number)) / PT_PER_MM).toBeCloseTo(RULER_MM[units], 1);
			expect((x1 as number) / PT_PER_MM).toBeCloseTo(PAGE_MARGIN_MM, 1);
		}
	});
	it('names each sheet', () => {
		const { doc, plan } = buildTemplate(board(800, 500), 'metric');
		const pdf = doc.output();
		expect(pdf).toContain(`sheet A1 \\(1 of ${plan.tiles.length}, ${plan.rows} down`);
		expect(pdf).toContain('this ruler must measure exactly 100 mm');
	});
	it('draws a wheel arch at its real size', () => {
		const shaped = board(400, 200, { shape: 'wheel-arch-left', dimensions: { widthMm: 400, heightMm: 200, archWidthMm: 150, archHeightMm: 80, archCornerRadiusMm: 10 } });
		const flat = flattenOutline(shapeCorners(shaped.shape, shaped.dimensions));
		const xs = flat.map((point) => point.x);
		const ys = flat.map((point) => point.y);
		expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(400, 6);
		expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(200, 6);
		// An arch reaching the left edge leaves the board stepping in from there, 80 mm up.
		expect(flat.some((point) => point.x === 0 && point.y === 120)).toBe(true);
		expect(flat.some((point) => point.x === 0 && point.y === 200)).toBe(false);
	});
});
