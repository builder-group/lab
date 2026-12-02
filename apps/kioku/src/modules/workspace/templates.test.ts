import { describe, expect, it } from 'vitest';
import { hasViewOfThis, templateDatabase, templatePath } from './templates';

// Rendering templates and their periods is Rust's, see src-tauri/src/modules/templates/
describe('templates', () => {
	it('should find a database’s templates in its own _templates folder', () => {
		expect(templatePath('areas/weekly-reviews', 'weekly-review')).toBe(
			'areas/weekly-reviews/_templates/weekly-review.md'
		);
	});

	it('should find the database a template belongs to', () => {
		const databases = ['areas/daily', 'projects'];
		expect(templateDatabase('areas/daily/_templates/today.md', databases)).toBe('areas/daily');
		expect(templateDatabase('_templates/today.md', databases)).toBeNull();
		expect(templateDatabase('other/_templates/today.md', databases)).toBeNull();
		expect(templateDatabase('areas/daily/today.md', databases)).toBeNull();
	});
});

describe('hasViewOfThis function', () => {
	it('should find a view block filtering on this page, also in a tab and inside a callout', () => {
		const inTab =
			'```kioku-view\ndatabase: Habits\ntabs:\n  - name: Today\n    filter:\n      Day:\n        contains: $this\n```\n';
		const inCallout =
			'> [!note]\n> ```kioku-view\n> database: Habits\n> filter: { any: [{ Day: { contains: $this } }] }\n> ```\n';

		expect(hasViewOfThis(inTab)).toBe(true);
		expect(hasViewOfThis(inCallout)).toBe(true);
	});

	it('should leave out a view that names this only in a comment, a value or another block', () => {
		const commented =
			'```kioku-view\ndatabase: Habits # all of this\nfilter:\n  Name:\n    contains: this week\n```\n';
		const code = '```yaml\nfilter:\n  Day:\n    contains: $this\n```\n';
		// The word `this` is only a word
		const word = '```kioku-view\ndatabase: Habits\nfilter:\n  Day:\n    contains: this\n```\n';

		expect(hasViewOfThis(commented)).toBe(false);
		expect(hasViewOfThis(code)).toBe(false);
		expect(hasViewOfThis(word)).toBe(false);
	});
});
