import { describe, expect, it } from 'vitest';
import { optionValue, settingChange, withOption } from './options';
import { defineBlock, type TBlockOption } from './types';

const ALIGN: TBlockOption = {
	key: 'align',
	label: 'Align',
	icon: 'square-dashed',
	type: 'choice',
	choices: [
		{ value: 'left', label: 'Left' },
		{ value: 'center', label: 'Center' }
	],
	default: 'center',
	stored: 'attribute'
};
const KIND: TBlockOption = { ...ALIGN, key: 'kind', stored: 'setting' };
const WIDE: TBlockOption = {
	key: 'wide',
	label: 'Wide',
	icon: 'square-dashed',
	type: 'boolean',
	default: false,
	stored: 'attribute'
};

describe('block options', () => {
	it('should read an option from attributes or settings, a value it doesn’t take as its default', () => {
		expect(optionValue(ALIGN, { align: 'left' }, null)).toBe('left');
		expect(optionValue(ALIGN, { align: 'middle' }, null)).toBe('center');
		expect(optionValue(ALIGN, {}, null)).toBe('center');
		expect(optionValue(KIND, {}, { kind: 'left' })).toBe('left');
		expect(optionValue(WIDE, { wide: true }, null)).toBe(true);
		expect(optionValue(WIDE, { wide: 'yes' }, null)).toBe(false);
	});

	it('should write the default as nothing, in attributes and in settings', () => {
		expect(withOption({ align: 'left', width: 3 }, ALIGN, 'center')).toEqual({
			align: undefined,
			width: 3
		});
		expect(withOption({}, ALIGN, 'left')).toEqual({ align: 'left' });
		expect(settingChange(KIND, 'center')).toEqual({ kind: null });
		expect(settingChange(KIND, 'left')).toEqual({ kind: 'left' });
	});

	it('should refuse an option its block can’t store', () => {
		const block = {
			id: 'box',
			label: 'Box',
			description: 'A box of blocks.',
			examples: [],
			icon: 'square-dashed',
			markdown: { directive: 'box', owner: 'acme', version: 1 },
			content: { line: 'richText', holds: 'blocks' },
			attrs: { align: { type: 'string' }, wide: { type: 'number' } }
		} as const;
		expect(() => defineBlock({ ...block, options: [ALIGN] })).not.toThrow();
		expect(() => defineBlock({ ...block, options: [WIDE] })).toThrow(
			'its option wide names no boolean attribute'
		);
		expect(() => defineBlock({ ...block, options: [KIND] })).toThrow(
			"is a setting, which only a fence's YAML holds"
		);
		expect(() => defineBlock({ ...block, options: [{ ...ALIGN, default: 'right' }] })).toThrow(
			"has a default that isn't one of its choices"
		);
		expect(() =>
			defineBlock({ ...block, options: [{ ...ALIGN, place: 'toolbar' }] })
		).not.toThrow();
		expect(() => defineBlock({ ...block, options: [{ ...WIDE, place: 'toolbar' }] })).toThrow(
			'is in the toolbar, which draws a choice stored as an attribute'
		);
	});
});
