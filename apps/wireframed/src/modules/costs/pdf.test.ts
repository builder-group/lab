import { describe, expect, it } from 'vitest';
import { fitDrawing, rasterScale, SHEETS, titleBlockRows } from './pdf';

describe('fitDrawing', () => {
	const wide = { width: 3000, height: 1000 };
	const tall = { width: 1000, height: 3000 };

	it('turns the sheet to suit the drawing', () => {
		const a3 = SHEETS.find((sheet) => sheet.id === 'a3');
		expect(fitDrawing(wide, 'a3', 0)).toMatchObject({ pageWidth: a3?.widthMm, pageHeight: a3?.heightMm });
		expect(fitDrawing(tall, 'a3', 0)).toMatchObject({ pageWidth: a3?.heightMm, pageHeight: a3?.widthMm });
	});

	it('keeps the drawing in proportion and inside the margins', () => {
		for (const drawing of [wide, tall, { width: 800, height: 800 }]) {
			for (const sheet of SHEETS) {
				const fit = fitDrawing(drawing, sheet.id, 30);
				expect(fit.drawWidth / fit.drawHeight).toBeCloseTo(drawing.width / drawing.height);
				expect(fit.drawX).toBeGreaterThanOrEqual(9.99);
				expect(fit.drawY).toBeGreaterThanOrEqual(9.99);
				expect(fit.drawX + fit.drawWidth).toBeLessThanOrEqual(fit.pageWidth - 9.99);
				expect(fit.drawY + fit.drawHeight).toBeLessThanOrEqual(fit.pageHeight - 9.99 - 30);
			}
		}
	});

	it('leaves room for a title block', () => {
		const without = fitDrawing({ width: 1000, height: 3000 }, 'a4', 0);
		const withBlock = fitDrawing({ width: 1000, height: 3000 }, 'a4', 50);
		expect(withBlock.drawHeight).toBeLessThan(without.drawHeight);
	});

	it('makes a page the drawing\'s own size for "fit"', () => {
		const fit = fitDrawing(wide, 'fit', 0);
		expect(fit.drawWidth).toBeCloseTo(3000 / 3.78);
		expect(fit.pageWidth).toBeCloseTo(fit.drawWidth + 20);
	});
});

describe('rasterScale', () => {
	it('adds detail for a larger page', () => {
		const drawing = { width: 1000, height: 800 };
		expect(rasterScale(drawing, 800)).toBeGreaterThan(rasterScale(drawing, 200));
	});

	it('never asks a browser for more pixels than it can hold', () => {
		const drawing = { width: 6000, height: 6000 };
		const scale = rasterScale(drawing, 800);
		expect(drawing.width * scale * drawing.height * scale).toBeLessThanOrEqual(24_000_001);
	});
});

describe('titleBlockRows', () => {
	it('leaves out empty fields and always shows the drawing name and date', () => {
		const rows = titleBlockRows({ name: 'Van', titleBlock: { project: 'Smith', revision: ' ', drawnBy: 'AB' } }, new Date(2026, 10, 5));
		expect(rows).toEqual([
			['Project', 'Smith'],
			['Drawing', 'Van'],
			['Date', '5 Nov 2026'],
			['Drawn by', 'AB']
		]);
	});
});
