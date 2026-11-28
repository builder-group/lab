import { describe, expect, it } from 'vitest';
import {
	appendBlocks,
	fileNameFromTitle,
	pageTitle,
	parsePageFile,
	serializePageFile,
	UnreadableFrontmatterError,
	withProperty
} from './page-file';

describe('page files', () => {
	it('should add moved blocks after a blank line, keeping the frontmatter as written', () => {
		expect(appendBlocks('---\nStatus:  Draft\n---\nBody\n\n', '- Milk\n')).toBe(
			'---\nStatus:  Draft\n---\nBody\n\n- Milk\n'
		);
		expect(appendBlocks('---\nStatus: Draft\n---\n', '# Moved')).toBe(
			'---\nStatus: Draft\n---\n# Moved\n'
		);
		expect(appendBlocks('', 'Moved')).toBe('Moved\n');
	});

	it('keeps untouched frontmatter byte-identical', () => {
		const text = '---\nStatus:   Reading # note\nAuthor: Le Guin\n---\n# Body\n';
		const file = parsePageFile(text);
		expect(file.properties).toEqual({ Status: 'Reading', Author: 'Le Guin' });
		expect(serializePageFile(file)).toBe(text);
	});

	it('rewrites frontmatter only when a property changes', () => {
		const file = withProperty(parsePageFile('---\nStatus: To read\n---\nBody\n'), 'Status', 'Done');
		expect(serializePageFile(file)).toBe('---\nStatus: Done\n---\nBody\n');
		expect(serializePageFile(withProperty(file, 'Status', ''))).toBe('Body\n');
	});

	it('should write changed frontmatter in the style older YAML readers read the same', () => {
		const text =
			'---\nDue: 2026-09-10\nWeek: "[[2026-W37]]"\nResolved: "No"\nAt: "10:30"\nTags:\n  - a\n---\n';
		const file = withProperty(parsePageFile(text), 'Note', 'Two\nlines');
		expect(serializePageFile(file)).toBe(
			"---\nDue: 2026-09-10\nWeek: '[[2026-W37]]'\nResolved: 'No'\nAt: '10:30'\nTags:\n  - a\nNote: \"Two\\nlines\"\n---\n"
		);
	});

	it('reads pages without frontmatter as plain body', () => {
		expect(parsePageFile('# Hi\n')).toEqual({
			properties: {},
			rawFrontmatter: null,
			isUnreadable: false,
			body: '# Hi\n'
		});
	});

	it('should refuse property edits that would drop unreadable frontmatter', () => {
		const text = '---\nStatus: Reading\nAuthor: [Le Guin\n---\nBody\n';
		const file = parsePageFile(text);
		expect(file.isUnreadable).toBe(true);
		expect(serializePageFile(file)).toBe(text);
		expect(() => withProperty(file, 'Status', 'Done')).toThrow(UnreadableFrontmatterError);
		// A list or a sentence where properties belong isn't properties either
		expect(parsePageFile('---\n- a\n- b\n---\n').isUnreadable).toBe(true);
		expect(parsePageFile('---\n# only a comment\n---\n').isUnreadable).toBe(false);
	});

	it('shows journal and review file names as dates', () => {
		expect(pageTitle('Journal/2026-11-27.md')).toBe('Friday, 27 November 2026');
		expect(pageTitle('Reviews/2026-W48.md')).toBe('Week 48, 2026');
		expect(pageTitle('Ideas/Garden plan.md')).toBe('Garden plan');
	});

	it('makes titles safe as file names', () => {
		expect(fileNameFromTitle('  a/b: c?  ')).toBe('a b c');
		expect(fileNameFromTitle('...')).toBe('Untitled');
	});
});
