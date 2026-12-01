import { describe, expect, it } from 'vitest';
import { appendBlocks, changedProperties, pageText, pageTitle, parsePageFile } from './page-file';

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

	it('should keep untouched frontmatter byte-identical', () => {
		const text = '---\nStatus:   Reading # note\nAuthor: Le Guin\n---\n# Body\n';
		const file = parsePageFile(text);
		expect(file.properties).toEqual({ Status: 'Reading', Author: 'Le Guin' });
		expect(pageText(file)).toBe(text);
	});

	it('should split frontmatter where Rust does: at the first line that is `---`', () => {
		const crlf = parsePageFile('---\r\nStatus: Done\r\n---\r\nBody\r\n');
		expect(crlf.properties).toEqual({ Status: 'Done' });
		expect(crlf.body).toBe('Body\r\n');
		expect(parsePageFile('---\n---\nBody\n')).toEqual({
			properties: {},
			rawFrontmatter: '---\n---\n',
			isUnreadable: false,
			body: 'Body\n'
		});
		expect(parsePageFile('---\nA: 1\n----\n---\nBody').body).toBe('Body');
		expect(parsePageFile('---\nA: 1\n---').body).toBe('');
		// A lone carriage return ends a line, as in the page's body
		expect(parsePageFile('---\rA: 1\r---\rBody\r')).toMatchObject({
			properties: { A: 1 },
			body: 'Body\r'
		});
		expect(parsePageFile('---\nNot frontmatter\n').rawFrontmatter).toBeNull();
		// A byte order mark, as Windows editors write it, belongs to the opening line
		const bom = parsePageFile('\uFEFF---\nStatus: Done\n---\nBody\n');
		expect(bom.properties).toEqual({ Status: 'Done' });
		expect(pageText(bom)).toBe('\uFEFF---\nStatus: Done\n---\nBody\n');
	});

	it('should read pages without frontmatter as plain body', () => {
		expect(parsePageFile('# Hi\n')).toEqual({
			properties: {},
			rawFrontmatter: null,
			isUnreadable: false,
			body: '# Hi\n'
		});
	});

	it('should read frontmatter that isn’t properties as unreadable, keeping its text', () => {
		const text = '---\nStatus: Reading\nAuthor: [Le Guin\n---\nBody\n';
		const file = parsePageFile(text);
		expect(file.isUnreadable).toBe(true);
		expect(pageText(file)).toBe(text);
		// A list or a sentence where properties belong isn't properties either
		expect(parsePageFile('---\n- a\n- b\n---\n').isUnreadable).toBe(true);
		expect(parsePageFile('---\n# only a comment\n---\n').isUnreadable).toBe(false);
	});

	it('should show journal and review file names as dates', () => {
		expect(pageTitle('Journal/2026-11-27.md')).toBe('Friday, 27 November 2026');
		expect(pageTitle('Reviews/2026-W48.md')).toBe('Week 48, 2026');
		// The other device's copy that Keep both makes reads like its row
		expect(pageTitle('Journal/2026-11-27 (other device).md')).toBe(
			'Friday, 27 November 2026 (other device)'
		);
		expect(pageTitle('Ideas/Garden plan.md')).toBe('Garden plan');
	});
});

describe('changedProperties function', () => {
	it('should keep a renamed or emptied property in its place and add a new one last', () => {
		const properties = { status: 'draft', due: '2026-12-02', icon: '🍅' };

		const changed = changedProperties(properties, {
			rename: [{ from: 'status', to: 'Stage' }],
			empty: ['due', 'Owner'],
			set: { icon: null, Rating: 4 }
		});

		expect(Object.entries(changed)).toEqual([
			['Stage', 'draft'],
			['due', null],
			['Owner', null],
			['Rating', 4]
		]);
	});
});
