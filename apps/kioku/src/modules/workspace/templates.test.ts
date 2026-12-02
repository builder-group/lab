import { describe, expect, it } from 'vitest';
import { templateDatabase } from './templates';

// Templates, their names and rendering and their periods are Rust's, see src-tauri/src/modules/templates/
describe('templates', () => {
	it('should find the database a template belongs to', () => {
		const databases = ['areas/daily', 'projects'];
		expect(templateDatabase('areas/daily/_templates/today.md', databases)).toBe('areas/daily');
		expect(templateDatabase('_templates/today.md', databases)).toBeNull();
		expect(templateDatabase('other/_templates/today.md', databases)).toBeNull();
		expect(templateDatabase('areas/daily/today.md', databases)).toBeNull();
	});
});
