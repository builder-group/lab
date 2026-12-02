import { describe, expect, it } from 'vitest';
import type { TProperty } from '../database';
import { plainListValue, plainNames, plainProperty } from './plain-properties';

describe('plainProperty function', () => {
	it('should type a value by its YAML form when the workspace has no type for its name', () => {
		const typeOf = (value: unknown): string => {
			const plain = plainProperty('x', value, new Map(), undefined);
			return plain.kind === 'field' ? plain.property.type : plain.kind;
		};

		expect(typeOf(true)).toBe('checkbox');
		expect(typeOf(3)).toBe('number');
		expect(typeOf('2026-12-02')).toBe('date');
		expect(typeOf('draft')).toBe('text');
		expect(typeOf(null)).toBe('text');
		expect(typeOf('https://example.com/a')).toBe('url');
		expect(typeOf(['a', '[[B]]'])).toBe('list');
		expect(typeOf({ a: 1 })).toBe('other');
	});

	it('should show page links where Rust reads only page links in the value', () => {
		const links = [{ text: '[[Garden plan]]', name: 'Garden plan' }];

		expect(plainProperty('x', '[[Garden plan]]', new Map(), links)).toEqual({
			kind: 'links',
			links
		});
	});

	it("should take the workspace's type for its name, also without a value", () => {
		const mood: TProperty = { name: 'Mood', type: 'select', options: ['Good', 'Bad'] };
		const types = new Map([['Mood', mood]]);

		expect(plainProperty('Mood', null, types, undefined)).toEqual({
			kind: 'field',
			property: mood
		});
	});
});

describe('plainListValue function', () => {
	it('should split items at commas outside links and keep one item plain', () => {
		expect(plainListValue('a, b ,c', true)).toEqual(['a', 'b', 'c']);
		expect(plainListValue('[[One, two]], [[Three]]', true)).toEqual(['[[One, two]]', '[[Three]]']);
		expect(plainListValue('[[Only]]', false)).toBe('[[Only]]');
		expect(plainListValue(' , ', true)).toBeNull();
	});
});

describe('plainNames function', () => {
	it("should leave the page's own keys out of its properties, its title and aliases included", () => {
		const names = plainNames({
			title: 'Garden plan',
			icon: '🌱',
			aliases: ['Beds'],
			full_width: true,
			Due: '2026-12-04',
			Tags: ['garden']
		});
		expect(names).toEqual(['Due', 'Tags']);
	});
});
