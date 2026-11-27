import { describe, expect, it } from 'vitest';
import type { TChange } from '@/environment';
import { describeChanges } from './describe-changes';

function change(path: string, state: TChange['state'] = 'modified'): TChange {
	return { path, state, origin: 'you', base: null, id: null };
}

describe('describeChanges', () => {
	it('names journal days, database rows and pages in plain words', () => {
		expect(
			describeChanges([
				change('Journal/2026-11-27.md'),
				change('Reading list/Dune.md', 'added'),
				change('Ideas.md')
			])
		).toBe('Edit journal for 27 Nov, add Dune to Reading list and edit Ideas');
	});

	it('summarizes long lists', () => {
		const many = ['A.md', 'B.md', 'C.md', 'D.md'].map((p) => change(p));
		expect(describeChanges(many)).toBe('Edit A, edit B and 2 more');
	});

	it('describes column changes of a database', () => {
		expect(describeChanges([change('Reading list/database.yaml')])).toBe(
			'Change Reading list columns or views'
		);
	});
});
