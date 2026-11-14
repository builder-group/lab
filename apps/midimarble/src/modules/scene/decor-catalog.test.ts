import { describe, expect, it } from 'vitest';
import { packImportedNotice } from './concept-words';
import { DECOR_ITEMS, listedDecorItems } from './decor-catalog';

describe('Decor catalog', () => {
	it('should offer the Starter Pack from the start, whatever else is added', () => {
		expect(listedDecorItems([]).map((item) => item.label)).toEqual(['Sphere', 'Ring', 'Cube', 'Particles', 'Burst', 'Color Wash']);
		expect(listedDecorItems([]).every((item) => item.origin === 'Starter')).toBe(true);
	});

	it('should keep the Christmas items out until their Pack is added or the project has one, which offers them all', () => {
		const christmas = DECOR_ITEMS.filter((item) => item.origin === 'Christmas Pack').map((item) => item.label);
		expect(christmas).toEqual(['Red Bauble', 'Gold Bauble', 'Gold Snowflake', 'Fairy Light', 'Gift Box', 'Star']);
		expect(listedDecorItems([]).some((item) => christmas.includes(item.label))).toBe(false);
		expect(listedDecorItems([], new Set(['decor:star'])).map((item) => item.label)).toEqual(expect.arrayContaining(christmas));
	});
});

describe('packImportedNotice function', () => {
	it('should say what came and that nothing changed', () => {
		expect(packImportedNotice('Autumn', { themes: 1, skins: 4, decor: 8 })).toBe('Autumn Pack imported: 1 theme, 4 skins, 8 decor items. Nothing in your project changed.');
		expect(packImportedNotice('Autumn Pack', { themes: 0, skins: 0, decor: 1 })).toBe('Autumn Pack imported: 1 decor item. Nothing in your project changed.');
	});
});
