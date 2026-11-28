import { describe, expect, it } from 'vitest';
import {
	dailyPath,
	instantiateTemplate,
	isoWeek,
	journalDatabase,
	parseSettings,
	renderTemplate,
	templatePath,
	weeklyReviewPath,
	weekRange
} from './templates';

describe('templates', () => {
	it('names journal pages by day and reviews by ISO week', () => {
		const date = new Date(2026, 10, 27);
		expect(dailyPath(date)).toBe('Journal/2026-11-27.md');
		expect(weeklyReviewPath(date)).toBe('Reviews/2026-W48.md');
	});

	it('puts days around new year into the right ISO week', () => {
		expect(isoWeek(new Date(2027, 0, 1))).toBe('2026-W53');
		expect(isoWeek(new Date(2025, 11, 29))).toBe('2026-W01');
	});

	it('fills known variables and leaves unknown ones', () => {
		const text = renderTemplate('# {{weekday}} {{date:iso}} {{nope}}', new Date(2026, 10, 27), 'x');
		expect(text).toBe('# Friday 2026-11-27 {{nope}}');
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
});

describe('parseSettings function', () => {
	it('should read the journal databases and default to none', () => {
		expect(parseSettings('journal:\n  daily: Daily/\n  weekly: Weekly reviews\n').journal).toEqual({
			daily: 'Daily',
			weekly: 'Weekly reviews'
		});
		expect(parseSettings('').journal).toEqual({ daily: null, weekly: null });
		expect(parseSettings('journal: [broken').journal).toEqual({ daily: null, weekly: null });
	});
});

describe('journalDatabase function', () => {
	it('should find the default template and the first date property', () => {
		const schema =
			'properties:\n  - name: Focus\n    type: text\n  - name: Date\n    type: date\ndefault_template: Weekly review\n';
		expect(journalDatabase(schema)).toEqual({
			defaultTemplate: 'Weekly review',
			dateProperty: 'Date'
		});
		expect(journalDatabase('properties: []')).toEqual({
			defaultTemplate: null,
			dateProperty: null
		});
	});
});
