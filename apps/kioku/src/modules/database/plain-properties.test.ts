import { describe, expect, it } from 'vitest';
import {
	plainListValue,
	plainProperty,
	readPlainTypes,
	withPlainOption,
	withPlainType
} from './plain-properties';

describe('plainProperty function', () => {
	it('should type a value by its YAML form when the workspace has no type for its name', () => {
		const typeOf = (value: unknown): string => {
			const plain = plainProperty('x', value, new Map());
			return plain.kind === 'field' ? plain.property.type : plain.kind;
		};

		expect(typeOf(true)).toBe('checkbox');
		expect(typeOf(3)).toBe('number');
		expect(typeOf('2026-12-02')).toBe('date');
		expect(typeOf('draft')).toBe('text');
		expect(typeOf(null)).toBe('text');
		expect(typeOf('https://example.com/a')).toBe('url');
		expect(typeOf('[[Garden plan]]')).toBe('links');
		expect(typeOf(['[[A]]', '[[B]]'])).toBe('links');
		expect(typeOf(['a', '[[B]]'])).toBe('list');
		expect(typeOf({ a: 1 })).toBe('other');
	});

	it("should take the workspace's type and options for its name, also without a value", () => {
		const types = readPlainTypes(
			'properties:\n  Due: date\n  Mood: { type: select, options: [Good, { name: Bad, color: red }] }\n'
		);

		expect(plainProperty('Due', null, types)).toEqual({
			kind: 'field',
			property: { name: 'Due', type: 'date', options: [], colors: null }
		});
		expect(plainProperty('Mood', 'Good', types)).toEqual({
			kind: 'field',
			property: { name: 'Mood', type: 'select', options: ['Good', 'Bad'], colors: { Bad: 'red' } }
		});
	});
});

describe('readPlainTypes function', () => {
	it('should leave out types a page outside a database can not have and a file that does not parse', () => {
		const types = readPlainTypes('properties:\n  Owner: relation\n  Done: checkbox\n  Odd: 3\n');

		expect([...types.keys()]).toEqual(['Done']);
		expect(readPlainTypes('properties: [unclosed').size).toBe(0);
	});
});

describe('withPlainType function', () => {
	it("should add a name's type to kioku.yaml, keeping the file's other lines", () => {
		const settings = 'kioku: workspace@1\n# my sidebar\nfavorites:\n  - Garden.md\n';

		const added = withPlainType(settings, 'Due', 'date');

		expect(added).toBe(`${settings}properties:\n  Due: date\n`);
		expect(withPlainType(added, 'Due', 'text')).toBe(`${settings}properties:\n  Due: text\n`);
		expect(withPlainType('', 'Due', 'date')).toBe('kioku: workspace@1\nproperties:\n  Due: date\n');
	});

	it("should keep a select's options when it becomes a multi-select", () => {
		const settings = withPlainOption('properties:\n  Mood: select\n', 'Mood', 'Good');

		expect(settings).toBe('properties:\n  Mood: { type: select, options: [Good] }\n');
		expect(withPlainOption(settings, 'Mood', 'Bad')).toBe(
			'properties:\n  Mood: { type: select, options: [Good, Bad] }\n'
		);
		expect(withPlainType(settings, 'Mood', 'multi_select')).toBe(
			'properties:\n  Mood: { type: multi_select, options: [Good] }\n'
		);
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
