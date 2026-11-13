import { describe, expect, it } from 'vitest';
import { resolveSkinLook } from './skin-catalog';
import { contrastRatio, MARBLE_CONTRAST, marbleContrast, noteColor, themeMarble, themePlatformColor, themeWall, TOY_PALETTE, toyColor, toyPieceColors } from './display-colors';
import { marbleColors } from '@/modules/project';

describe('the app look', () => {
	it("should paint a marble's pieces in their toy color on birch pegs, and plain birch without a marble", () => {
		expect(toyPieceColors('platform', '#8ac6d6')).toEqual({ bar: '#8ac6d6', nub: '#d1b895' });
		expect(toyPieceColors('windmill', null)).toEqual({ bar: '#d1b895', nub: '#d1b895' });
		// A Tunnel's rim is a shade of its body
		expect(toyPieceColors('tunnel', '#ff9943').nub).not.toBe('#ff9943');
	});

	it("should draw rails and Bowls as the Silver Rail's satin silver wires and ties, whatever the marble", () => {
		const silver = { bar: '#a9aeb6', nub: '#a9aeb6' };
		for (const toy of [...TOY_PALETTE, null]) {
			expect(toyPieceColors('rail', toy)).toEqual(silver);
			expect(toyPieceColors('bowl', toy)).toEqual(silver);
		}
	});

	it("should paint one marble's pieces in a mix of sky, orange and butter, and several marbles' each in their own swatch", () => {
		const mix = ['piece-1', 'piece-2', 'piece-3', 'piece-4', 'piece-5', 'piece-6'].map((id) => toyColor('#3478f6', id, 1));
		expect(new Set(mix).size).toBe(3);
		for (const color of mix) expect(TOY_PALETTE.slice(0, 3)).toContain(color);
		expect(toyColor('#3478f6', 'piece-1', 1)).toBe(toyColor('#ff9f0a', 'piece-1', 1));
		expect(['#3478f6', '#ff9f0a', '#30d158', '#bf5af2', '#ff375f', '#808080'].map((color) => toyColor(color, 'piece-1', 2))).toEqual(['#8ac6d6', '#ff9943', '#a8dcb6', '#bba7e0', '#f4978e', '#ffeead']);
	});
});

describe('theme colors', () => {
	it('should use the Blender note wheel by pitch class, C red and G teal', () => {
		expect(noteColor(60)).toBe('#db1f1f');
		expect(noteColor(67)).toBe(noteColor(55));
		expect(noteColor(67)).toBe('#1f9e9e');
	});

	it("should color a theme's platform by its skin and Color, whatever the theme", () => {
		const platform = { color: '#3478f6', notePitch: 60 };
		expect(themePlatformColor('studio', { ...platform, skin: { colorSource: 'note' } })).toBe(noteColor(60));
		expect(themePlatformColor('studio', { ...platform, skin: { colorSource: 'marble' } })).toBe('#3478f6');
		expect(themePlatformColor('neon', { ...platform, skin: { glowColor: '#00ff88' } })).toBe('#00ff88');
		expect(themePlatformColor('neon', { ...platform, skin: null }, {}, { platform: { skin: 'platform:copper' } })).toBe(themePlatformColor('studio', { ...platform, skin: { assetId: 'platform:copper' } }));
		// The toy palette's swatch for the marble's color on Pegboard, Gift's paper in any theme
		expect(themePlatformColor('pegboard', { ...platform, skin: null })).toBe('#8ac6d6');
		expect(themePlatformColor('neon', { ...platform, skin: { assetId: 'platform:gift' } })).toBe('#a01522');
		// A chosen skin keeps its color under Color by Note; Studio's Gold spelled out is still its default
		expect(themePlatformColor('studio', { ...platform, skin: { assetId: 'platform:copper' } }, {}, { platform: { colorSource: 'note' } })).toBe(themePlatformColor('studio', { ...platform, skin: { assetId: 'platform:copper' } }));
		expect(themePlatformColor('studio', { ...platform, skin: { assetId: 'platform:gold' } }, {}, { platform: { colorSource: 'note' } })).toBe(noteColor(60));
	});

	it('should glow Neon platforms in their saturated hue, a gray marble cool blue-white', () => {
		const platform = { color: '#3478f6', skin: null, notePitch: 60 };
		expect(themePlatformColor('neon', platform)).toBe('#1f6dff');
		expect(themePlatformColor('neon', platform, {}, { platform: { colorSource: 'note' } })).toBe('#ff1f1f');
		expect(themePlatformColor('neon', { ...platform, color: '#808080' })).toBe('#d1e6ff');
	});

	it('should give Pegboard peg holes, Studio a plain wall and Neon a dark navy one', () => {
		expect(themeWall('pegboard').holes).not.toBeNull();
		expect(themeWall('studio').holes).toBeNull();
		expect(themeWall('neon')).toEqual({ color: '#141a2a', holes: null });
		expect(themeWall('unknown')).toEqual(themeWall('pegboard'));
		expect(themeWall('pegboard', {}, 'plain').holes).toBeNull();
	});
});

describe('marble look', () => {
	it('should keep a default marble in its hue on a warm wall, not near-black, with the numbers the film has', () => {
		// `check_marble_look.py` holds the same numbers
		expect(themeMarble('studio', '#3478f6').body).toBe('#103782');
		// A light wall's deep marble stops at luminance 0.07, so Pegboard's stays 3:1 from a lit orange piece in the film too
		expect(themeMarble('studio', '#ff1a2e', { wallColor: '#ffefc8' }).body).toBe('#960f1b');
		expect(themeMarble('pegboard', '#34c759').body).toBe('#0a571e');
		for (const color of ['#3478f6', '#ff1a2e', '#22ff66']) expect(marbleContrast('studio', color, { wallColor: '#ffefc8' })).toBeGreaterThanOrEqual(MARBLE_CONTRAST);
	});

	it('should follow marble skins', () => {
		const look = (assetId: string, fields = {}) => resolveSkinLook('pegboard', null, 'marble', { assetId, ...fields });
		expect(themeMarble('neon', '#3478f6', {}, look('marble:deep')).tone).toBe('deep');
		expect(themeMarble('pegboard', '#3478f6', {}, look('marble:pearl')).tone).toBe('pearl');
		expect(themeMarble('pegboard', '#3478f6', {}, look('marble:magic')).rim).not.toBeNull();
		// The theme's default still chooses by contrast
		expect(themeMarble('pegboard', '#3478f6', {}, resolveSkinLook('pegboard', null, 'marble')).tone).toBe(themeMarble('pegboard', '#3478f6').tone);
	});

	it('should draw Neon marbles pearl white with a rim in their hue, apart from their own glowing platforms', () => {
		for (const color of ['#3478f6', '#f08a24', '#d94f4f', '#808080']) {
			const marble = themeMarble('neon', color);
			const glow = themePlatformColor('neon', { color, skin: null });
			expect(marble.rim).toBe(glow);
			// A bright glow can be as light as white, so the marble stands apart from it by color: near-white against a strong hue
			expect(saturation(marble.body)).toBeLessThan(0.25);
			expect(saturation(glow)).toBeGreaterThan(color === '#808080' ? 0.15 : 0.8);
			expect(contrastRatio(marble.body, themeWall('neon').color)).toBeGreaterThanOrEqual(3);
		}
	});

	it('should keep every marble 3:1 apart from its wall and its own pieces in every theme', () => {
		for (const theme of ['pegboard', 'studio', 'neon']) {
			for (const color of [...marbleColors, '#808080']) {
				const marble = themeMarble(theme, color);
				expect(contrastRatio(marble.body, themeWall(theme).color)).toBeGreaterThanOrEqual(MARBLE_CONTRAST);
				// Pegboard paints a marble's pieces in any swatch of the toy palette, and rolls it between a Silver Rail's wires
				if (theme === 'pegboard') for (const swatch of [...TOY_PALETTE, toyPieceColors('rail', null).bar]) expect(contrastRatio(marble.body, swatch)).toBeGreaterThanOrEqual(MARBLE_CONTRAST);
				expect(marbleContrast(theme, color)).toBeGreaterThanOrEqual(MARBLE_CONTRAST);
			}
		}
		// Light walls get deep marbles in the marble's hue, Studio Deep Glass in every color, the dark Neon wall pearl ones with a rim
		expect(themeMarble('pegboard', '#3478f6').tone).toBe('deep');
		expect(themeMarble('studio', '#ff9f0a').tone).toBe('deep');
		expect(themeMarble('neon', '#ff9f0a').tone).toBe('pearl');
		expect(themeMarble('studio', '#3478f6').rim).toBeNull();
	});

	it('should keep a Pegboard marble deep on a dark project wall, as its pale toy pieces would hide a pearl one', () => {
		// Pearl or deep, whichever reads more against the wall and the pieces: pale pieces outweigh a dark wall
		expect(themeMarble('pegboard', '#3478f6', { wallColor: '#1a1a1a' }).tone).toBe('deep');
	});
});

function saturation(color: string): number {
	const value = Number.parseInt(color.slice(1, 7), 16);
	const channels = [(value >> 16) & 255, (value >> 8) & 255, value & 255];
	const max = Math.max(...channels);
	return max === 0 ? 0 : (max - Math.min(...channels)) / max;
}
