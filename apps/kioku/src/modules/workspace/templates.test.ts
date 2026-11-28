import { describe, expect, it } from 'vitest';
import { parsePageFile } from './page-file';
import {
	instantiateTemplate,
	isoWeek,
	periodRange,
	renderTemplate,
	templateDatabase,
	templatePath,
	weekRange,
	withTemplate
} from './templates';

describe('templates', () => {
	it('puts days around new year into the right ISO week', () => {
		expect(isoWeek(new Date(2027, 0, 1))).toBe('2026-W53');
		expect(isoWeek(new Date(2025, 11, 29))).toBe('2026-W01');
	});

	it('fills known variables and leaves unknown ones', () => {
		const text = renderTemplate('# {{weekday}} {{date:iso}} {{nope}}', new Date(2026, 10, 27), 'x');
		expect(text).toBe('# Friday 2026-11-27 {{nope}}');
	});

	it('should turn a template’s @Today mention into the day the page is for', () => {
		const page = instantiateTemplate(
			'---\nArchived: false\n---\nStarted @{{date:iso}}, due @{{ date:iso }}.\n',
			new Date(2026, 10, 30),
			'2026-11-30'
		);
		expect(page.body).toBe('Started @2026-11-30, due @2026-11-30.\n');
	});

	it('should name months, quarters and years', () => {
		const text = renderTemplate('{{month}} {{quarter}} {{year}}', new Date(2026, 10, 27), '');
		expect(text).toBe('2026-11 2026-Q4 2026');
	});

	it('should fill every variable, also in frontmatter', () => {
		const text = renderTemplate(
			'---\nWeek: "{{week}}"\n---\n{{title}} on {{date}} ({{ weekday }})',
			new Date(2026, 10, 27),
			'Standup'
		);
		expect(text).toBe('---\nWeek: "2026-W48"\n---\nStandup on 27 November 2026 (Friday)');
	});

	it('should turn a template into preset properties and a body that keeps `this`', () => {
		const page = instantiateTemplate(
			'---\nArchived: false\nDay: "{{date:iso}}"\n---\n## {{title}}\n\n```kioku-view\ndatabase: Daily Tracking\nfilter:\n  - property: Day\n    contains: this\n```\n',
			new Date(2026, 10, 27),
			'2026-11-27'
		);
		expect(page.properties).toEqual({ Archived: false, Day: '2026-11-27' });
		expect(page.body).toBe(
			'## 2026-11-27\n\n```kioku-view\ndatabase: Daily Tracking\nfilter:\n  - property: Day\n    contains: this\n```\n'
		);
	});

	it('should keep a template’s properties when the title breaks its YAML, and refuse unreadable ones', () => {
		const date = new Date(2026, 10, 27);
		const page = instantiateTemplate('---\nTopic: "{{title}}"\n---\nBody\n', date, 'Say "hi"');
		expect(page.properties).toEqual({ Topic: 'Say "hi"' });
		expect(() => instantiateTemplate('---\nTopic: [open\n---\n', date, 'x')).toThrow(
			"can't be read"
		);
	});

	it('should find a database’s templates in its folder under Templates', () => {
		expect(templatePath('Areas/Weekly reviews', 'Weekly review')).toBe(
			'Templates/Weekly reviews/Weekly review.md'
		);
	});

	it('should give the Monday to Sunday of a week', () => {
		expect(weekRange(new Date(2026, 10, 1))).toEqual({ start: '2026-10-26', end: '2026-11-01' });
		expect(weekRange(new Date(2026, 9, 26))).toEqual({ start: '2026-10-26', end: '2026-11-01' });
	});

	it('should give the first and last day of a month, quarter and year', () => {
		const date = new Date(2026, 1, 11);
		expect(periodRange('month', date)).toEqual({ start: '2026-02-01', end: '2026-02-28' });
		expect(periodRange('quarter', date)).toEqual({ start: '2026-01-01', end: '2026-03-31' });
		expect(periodRange('year', date)).toEqual({ start: '2026-01-01', end: '2026-12-31' });
	});

	it('should find the database a template belongs to', () => {
		const databases = ['Areas/Daily', 'Projects'];
		expect(templateDatabase('Templates/Daily/Today.md', databases)).toBe('Areas/Daily');
		expect(templateDatabase('Templates/Daily.md', databases)).toBeNull();
		expect(templateDatabase('Templates/Other/Today.md', databases)).toBeNull();
	});

	it('should start a page from a template, keeping the values it has', () => {
		const page = parsePageFile('---\nStatus: Doing\nTags: ""\n---\n');
		const next = withTemplate(
			page,
			'---\nStatus: Todo\nTags: [Daily]\n---\n## {{date:iso}}\n',
			new Date(2026, 10, 27),
			'Plan'
		);
		expect(next.properties).toEqual({ Status: 'Doing', Tags: ['Daily'] });
		expect(next.body).toBe('## 2026-11-27\n');
	});
});
