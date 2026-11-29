import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import {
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

// Note: Rust reads the section (`definition.rs`); these tests cover the edits

/** The section as plain YAML */
function templates(text: string): unknown {
	return (parse(text, { schema: 'core' }) as { templates?: unknown }).templates;
}

describe('template settings', () => {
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
		expect(templates(renamed)).toMatchObject({
			default: 'Today',
			repeat: [{ template: 'Today', every: 'day' }, { template: 'Weekly' }]
		});
		expect(withTemplateRenamed(SCHEMA, 'Other', 'X')).toBe(SCHEMA);
		const old = 'default_template: Today\nproperties: []\n';
		expect(templates(withTemplateRenamed(old, 'Today', 'Plan'))).toEqual({ default: 'Plan' });
		expect(templates(withTemplateRemoved(SCHEMA, 'Daily'))).toEqual({
			repeat: [{ template: 'Weekly', every: 'week', on: ['monday', 'thursday'], at: '08:00' }]
		});
	});

	it('should refuse to rewrite a file that does not parse', () => {
		expect(() => withDefaultTemplate('properties: [open', 'X')).toThrow(/syntax error/);
	});
});
