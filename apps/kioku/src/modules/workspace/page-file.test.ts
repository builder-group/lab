import { describe, expect, it } from 'vitest';
import { pageName, titleOrUntitled } from './page-file';

describe('page files', () => {
	it('should show an empty title as Untitled, and name an untitled page New page as Notion does', () => {
		expect(titleOrUntitled('')).toBe('Untitled');
		expect(titleOrUntitled('Today')).toBe('Today');
		expect(pageName(titleOrUntitled(''))).toBe('New page');
	});
});
