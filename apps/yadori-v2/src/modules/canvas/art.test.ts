import { describe, expect, it } from 'vitest';
import { liftNearBlack } from './art';

function fillOf(svg: string): string {
	return /fill="(#[0-9a-f]{6})"/i.exec(svg)?.[1] ?? '';
}

function luminance(hex: string): number {
	const [red = 0, green = 0, blue = 0] = [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16) / 255).map((channel) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4));
	return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrast(a: string, b: string): number {
	const [light, dark] = [luminance(a), luminance(b)].sort((one, other) => other - one) as [number, number];
	return (light + 0.05) / (dark + 0.05);
}

describe('liftNearBlack function', () => {
	it.each(['#1c1c1e', '#181c17', '#171717'])('should keep the darkest drawn colours 2:1 off the dark canvas %s', (canvas) => {
		for (const color of ['#000000', '#1F1F1E', '#2F2F2D', '#3A3A38', '#4A4A47']) {
			expect(contrast(fillOf(liftNearBlack(`<rect fill="${color}"/>`)), canvas)).toBeGreaterThanOrEqual(2);
		}
	});

	it('should keep dark colours in their order', () => {
		const lifted = ['#000000', '#1F1F1E', '#2F2F2D', '#4A4A47', '#6C7074'].map((color) => luminance(fillOf(liftNearBlack(`<rect fill="${color}"/>`))));
		expect(lifted).toEqual([...lifted].sort((a, b) => a - b));
	});

	it('should leave mid grey and brighter, and anything that isn\'t a colour, as they are', () => {
		const svg = '<rect fill="#808080" stroke="#D6D6D2"/><stop stop-color="#FFCC00"/><rect fill="url(#abcdef)" id="abcdef"/><use href="#000000"/>';
		expect(liftNearBlack(svg)).toBe(svg);
	});

	it('should lift strokes and gradient stops too', () => {
		expect(liftNearBlack('<path stroke="#000000"/><stop stop-color="#000000"/>')).toBe('<path stroke="#4d4d4d"/><stop stop-color="#4d4d4d"/>');
	});
});
