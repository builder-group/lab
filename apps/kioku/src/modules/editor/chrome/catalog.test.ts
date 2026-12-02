import { describe, expect, it } from 'vitest';
import { BUILT_IN_BLOCKS } from '../blocks';
import { BUILT_IN_INLINES } from '../inline/inline';
import { BlockRegistry } from '../spec/registry';
import { filterBlocks, MenuCatalog } from './catalog';

const { entries } = new MenuCatalog(new BlockRegistry(BUILT_IN_BLOCKS), BUILT_IN_INLINES);

describe('filterBlocks function', () => {
	it('should offer every block in the menu without a query', () => {
		const ids = filterBlocks('', entries).map((entry) => entry.id);
		expect(ids).toEqual(
			expect.arrayContaining(['text', 'h1', 'todo', 'callout', 'view', 'page-link'])
		);
	});

	it('should rank names that start with the query first', () => {
		const ids = filterBlocks('to', entries).map((entry) => entry.id);
		expect(ids.slice(0, 2)).toEqual(['todo', 'toggle']);
	});

	it('should match other words, keywords and Markdown shortcuts', () => {
		expect(filterBlocks('list', entries)[0]?.id).toBe('bullet');
		expect(filterBlocks('database', entries)[0]?.id).toBe('view');
		expect(filterBlocks('---', entries)[0]?.id).toBe('divider');
		expect(filterBlocks('zzz', entries)).toEqual([]);
	});
});
