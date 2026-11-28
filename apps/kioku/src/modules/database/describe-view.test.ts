import { describe, expect, it } from 'vitest';
import { parseSchema } from './database';
import { describeEmbed, describeFilter, describeSchemaChange, describeView } from './describe-view';
import { parseEmbed } from './embed';

const MEDIA = `properties:
  - name: Status
    type: status
    options:
      - { name: Not started, group: todo }
      - { name: Done, group: done }
  - name: Date
    type: date
  - name: Rating
    type: number
`;

const VIEWS = `${MEDIA}
views:
  - name: Upcoming
    type: gallery
    filter:
      - property: Date
        within: next_7_days
    sort:
      - property: Date
        order: descending
`;

describe('describeView function', () => {
	it('should say a view like a sentence', () => {
		const schema = parseSchema(VIEWS);
		const [view] = schema.views;
		expect(view == null ? '' : describeView(view, schema.properties)).toBe(
			'Gallery · Date is within next 7 days · sorted by Date, newest first'
		);
	});

	it('should word groups, relative days and status groups', () => {
		const { properties } = parseSchema(MEDIA);
		expect(
			describeFilter(
				{
					any: [
						{ property: 'Date', op: 'on_or_after', value: 'today' },
						{ property: 'Status', op: 'in_group', value: 'done' },
						{ property: 'Rating', op: 'above', value: 3 }
					]
				},
				properties
			)
		).toBe('(Date is on or after today or Status is in group Complete or Rating > 3)');
		expect(describeFilter({ property: 'Date', op: 'below', value: '2026-11-27' }, properties)).toBe(
			'Date is before 27 Nov 2026'
		);
	});
});

describe('describeEmbed function', () => {
	it('should name the database and view, then what the block sets', () => {
		const { properties } = parseSchema(MEDIA);
		const spec = parseEmbed(
			'database: Media\nview: Upcoming\ntype: list\nfilter:\n  - property: Status\n    is_empty: true\ngroup_by: none\ncolumns: [Status]'
		);
		expect(describeEmbed(spec, properties)).toBe(
			'Media › Upcoming · List · Status is empty · not grouped · shows Status'
		);
	});
});

describe('describeSchemaChange function', () => {
	it('should list added views and changed properties in words', () => {
		const after = `${MEDIA.replace('type: number', 'type: number\n    format: percent').replace('- name: Date\n    type: date', '- name: Date\n    type: text')}
views:
  - name: Inbox
    filter:
      - property: Status
        is_empty: true
  - name: Active
    type: list
`;
		const changes = describeSchemaChange(MEDIA, after);
		expect(changes.map((c) => c.label)).toEqual([
			'Changes property Date',
			'Adds views: Inbox, Active'
		]);
		expect(changes[0]).toMatchObject({ before: 'Date (date)', after: 'Date (text)' });
		expect(changes[1]?.items).toEqual([
			{ name: 'Inbox', words: 'Table · Status is empty' },
			{ name: 'Active', words: 'List' }
		]);
	});

	it('should say nothing for a change only to comments or one that breaks the file', () => {
		expect(describeSchemaChange(MEDIA, `# Media\n${MEDIA}`)).toEqual([]);
		expect(describeSchemaChange(MEDIA, `${MEDIA}views: [unclosed`)).toEqual([]);
	});
});
