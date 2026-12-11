import { describe, expect, it } from 'vitest';
import { pageName } from './page-file';

describe('page files', () => {
	it('should name a page without a title New page, as Notion does', () => {
		expect(pageName(' ')).toBe('New page');
		expect(pageName('Today')).toBe('Today');
	});
});
