import { describe, expect, it } from 'vitest';
import { templateDatabase, templatePath } from './templates';

// Rendering templates and their periods is Rust's, see src-tauri/src/modules/templates/
describe('templates', () => {
	it('should find a database’s templates in its folder under Templates', () => {
		expect(templatePath('Areas/Weekly reviews', 'Weekly review')).toBe(
			'Templates/Weekly reviews/Weekly review.md'
		);
	});

	it('should find the database a template belongs to', () => {
		const databases = ['Areas/Daily', 'Projects'];
		expect(templateDatabase('Templates/Daily/Today.md', databases)).toBe('Areas/Daily');
		expect(templateDatabase('Templates/Daily.md', databases)).toBeNull();
		expect(templateDatabase('Templates/Other/Today.md', databases)).toBeNull();
	});
});
