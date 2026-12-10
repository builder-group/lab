import { describe, expect, it } from 'vitest';
import { linkedByName, relationChange } from './related-rows';

const found = (title: string): { path: string; title: string } => ({
	path: `projects/${title}.md`,
	title
});
const site = found('Website');
const garden = found('Beds, paths');
const ROWS = new Map([
	['website', site],
	['beds, paths', garden]
]);

describe('linkedByName function', () => {
	it('should find rows by title, also one holding a comma, each once', () => {
		expect(linkedByName('website, Beds, paths,Website', ROWS)).toEqual([site, garden]);
	});

	it('should name none when a part names no row', () => {
		expect(linkedByName('Website, Shed', ROWS)).toBeNull();
	});
});

describe('relationChange function', () => {
	it('should tell the rows to link and unlink', () => {
		expect(relationChange([site], [garden])).toEqual({
			link: [garden.path],
			unlink: [site.path]
		});
		expect(relationChange([site], null)).toEqual({ link: [], unlink: [site.path] });
	});
});
