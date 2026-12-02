import { describe, expect, it } from 'vitest';
import { shownTitle, titleLabel } from './page-file';

// A Wednesday
const TODAY = '2026-12-02';

describe('page files', () => {
	it('should show a title as written, with its near days in words as Notion shows a date mention', () => {
		expect(shownTitle('2026-12-02', TODAY)).toBe('Today');
		expect(shownTitle('Plan for 2026-12-03', TODAY)).toBe('Plan for Tomorrow');
		expect(shownTitle('2026-11-27', TODAY)).toBe('2026-11-27');
		expect(shownTitle('2026-W48', TODAY)).toBe('2026-W48');
		// The other device's copy that Keep both makes reads like its row
		expect(shownTitle('2026-12-01 (other device)', TODAY)).toBe('Yesterday (other device)');
		expect(shownTitle('Garden plan', TODAY)).toBe('Garden plan');
		expect(shownTitle('', TODAY)).toBe('Untitled');
	});

	it('should label a title in its field as everywhere else it is named', () => {
		for (const title of ['2026-12-02', '2026-11-27', 'Trip 2026-12-01', 'Garden plan']) {
			expect(titleLabel(title, TODAY)).toBe(shownTitle(title, TODAY));
		}
	});
});
