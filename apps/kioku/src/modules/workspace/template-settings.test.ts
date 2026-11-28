import { describe, expect, it } from 'vitest';
import {
	readTemplateSettings,
	withDefaultTemplate,
	withRepeat,
	withTemplateRemoved,
	withTemplateRenamed
} from './template-settings';

const SCHEMA = `properties:
  - name: Date
    type: date # the day or the week

templates:
  default: Daily
  repeat:
    - template: Daily
      every: day
    - template: Weekly
      every: week
      on: [monday, thursday]
      at: "08:00"
`;

describe('template settings', () => {
	it('should read the default and the repeats', () => {
		expect(readTemplateSettings(SCHEMA)).toEqual({
			default: 'Daily',
			repeats: [
				{ template: 'Daily', every: 'day' },
				{ template: 'Weekly', every: 'week', weekdays: ['monday', 'thursday'], at: '08:00' }
			]
		});
	});

	it('should read an old default_template and skip repeats it doesn’t understand', () => {
		const text =
			'default_template: Today\ntemplates:\n  repeat:\n    - template: X\n      every: fortnight\n    - template: Y\n      every: month\n      on: 15\n';
		expect(readTemplateSettings(text)).toEqual({
			default: 'Today',
			repeats: [{ template: 'Y', every: 'month', day: 15 }]
		});
	});

	it('should set the default, moving an old default_template, and keep comments', () => {
		const text = 'properties: [] # none yet\ndefault_template: Today\n';
		expect(withDefaultTemplate(text, 'Plan')).toBe(
			'properties: [] # none yet\ntemplates:\n  default: Plan\n'
		);
		expect(withDefaultTemplate(withDefaultTemplate(text, 'Plan'), null)).toBe(
			'properties: [] # none yet\n'
		);
	});

	it('should add, replace and remove a template’s repeat', () => {
		const added = withRepeat('properties: []\n', 'Monthly', {
			template: 'Monthly',
			every: 'month',
			day: 3
		});
		expect(added).toBe(
			'properties: []\ntemplates:\n  repeat:\n    - template: Monthly\n      every: month\n      on: 3\n'
		);
		const weekly = withRepeat(SCHEMA, 'Weekly', {
			template: 'Weekly',
			every: 'week',
			weekdays: ['friday']
		});
		expect(weekly).toContain('    - template: Weekly\n      every: week\n      on: [friday]\n');
		expect(weekly).toContain('type: date # the day or the week');
		expect(withRepeat(added, 'Monthly', null)).toBe('properties: []\n');
	});

	it('should follow a template’s rename and removal', () => {
		const renamed = withTemplateRenamed(SCHEMA, 'Daily', 'Today');
		expect(readTemplateSettings(renamed).default).toBe('Today');
		expect(readTemplateSettings(renamed).repeats[0]?.template).toBe('Today');
		expect(withTemplateRenamed(SCHEMA, 'Other', 'X')).toBe(SCHEMA);
		const removed = readTemplateSettings(withTemplateRemoved(SCHEMA, 'Daily'));
		expect(removed).toEqual({
			default: null,
			repeats: [expect.objectContaining({ template: 'Weekly' })]
		});
	});

	it('should refuse to rewrite a file that does not parse', () => {
		expect(() => withDefaultTemplate('properties: [open', 'X')).toThrow(/syntax error/);
	});
});
