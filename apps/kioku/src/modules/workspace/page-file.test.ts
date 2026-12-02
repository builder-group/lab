import { describe, expect, it, vi } from 'vitest';
import { commands } from '@/environment';
import { appendBlocks, changedProperties, pageTitle } from './page-file';

vi.mock('@/environment', async (importOriginal) => {
	const original = await importOriginal<typeof import('@/environment')>();
	return { ...original, commands: { readPageFile: vi.fn() } };
});

describe('page files', () => {
	it('should add moved blocks after a blank line, keeping the frontmatter as written', async () => {
		// Prepare: the page as Rust splits it
		const frontmatter = '---\nStatus:  Draft\n---\n';
		vi.mocked(commands.readPageFile).mockResolvedValue({
			properties: { Status: 'Draft' },
			frontmatter,
			isUnreadable: false,
			body: 'Body\n\n'
		});

		// Act
		const text = await appendBlocks(`${frontmatter}Body\n\n`, '- Milk\n');

		// Assert
		expect(text).toBe(`${frontmatter}Body\n\n- Milk\n`);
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
