import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { editor, expect, invoke, settled, sidebar, test } from '../test';

// The tour's pages, in the order the welcome page links them
const TOUR = [
	'Pages and blocks',
	'Databases and views',
	'Links and search',
	'Images and files',
	'Versions and history',
	'Agents',
	'Backup'
];

/** The file of the page titled `title` in the workspace at `root`, as Rust lists its titles */
async function fileOf(root: string, title: string): Promise<string> {
	const titles = await invoke<{ shown: Record<string, string> }>('page_titles', {
		rootPath: root,
		// This machine's day, `YYYY-MM-DD`
		today: new Date().toLocaleDateString('sv')
	});
	const file = Object.entries(titles.shown).find(([, named]) => named === title)?.[0];
	if (file == null) {
		throw new Error(`No page is titled ${title}`);
	}
	return file;
}

test.describe('tour', () => {
	test('should open a new workspace on the tour and show every page of it without errors', async ({
		page
	}) => {
		const errors: string[] = [];
		page.on('pageerror', (error) => errors.push(error.message));
		page.on('console', (message) => {
			if (message.type() === 'error') {
				errors.push(message.text());
			}
		});
		const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'kioku-e2e-tour-')));
		const title = page.getByRole('textbox', { name: 'Page title' });
		try {
			await page.goto(`/?workspace=${encodeURIComponent(root)}`);
			// A new workspace opens on the welcome page, the sidebar's first
			await expect(title).toHaveText('Welcome to Kioku');
			const welcome = await fileOf(root, 'Welcome to Kioku');
			await expectLinksResolve(root, welcome);

			for (const name of TOUR) {
				await editor(page).getByRole('link', { name, exact: true }).click();
				await expect(title).toHaveText(name);
				await expect(editor(page)).not.toBeEmpty();
				await expectLinksResolve(root, await fileOf(root, name));
				await sidebar(page)
					.getByRole('treeitem', { name: 'Welcome to Kioku', exact: true })
					.click();
				await expect(title).toHaveText('Welcome to Kioku');
			}

			// The database page's view shows the reading list's books
			await editor(page).getByRole('link', { name: 'Databases and views', exact: true }).click();
			await expect(page.getByText('Piranesi').first()).toBeVisible();

			await settled(page);
			await expect(page.getByRole('alert')).toHaveCount(0);
			expect(errors).toEqual([]);
			// Reading the tour writes nothing: no page made by a link, no page saved
			const subpages = welcome.replace(/\.md$/, '');
			const files = await fs.readdir(path.join(root, subpages));
			const tour = await Promise.all(TOUR.map((name) => fileOf(root, name)));
			const media = (await fileOf(root, 'Images and files')).replace(/\.md$/, '');
			expect(files.map((file) => `${subpages}/${file}`).sort()).toEqual([...tour, media].sort());
			// The media page's files are the tour's own: its bookmark and embed fetched nothing on open
			const mediaFiles = await fs.readdir(path.join(root, media));
			expect(mediaFiles.sort()).toEqual(
				[
					'lake-at-dawn.svg',
					'morning-chime.m4a',
					'packing-list.pdf',
					'trip-budget.csv',
					'great-wave.png',
					'globe.png',
					'meadow-at-sunrise.png'
				].sort()
			);
		} finally {
			await page.close();
			await fs.rm(root, { recursive: true, force: true, maxRetries: 5 });
		}
	});
});

/** Every page link in the page at `file` names exactly one page, as Kioku resolves it */
async function expectLinksResolve(root: string, file: string): Promise<void> {
	const text = await fs.readFile(path.join(root, file), 'utf8');
	const links = [...text.matchAll(/\[\[([^[\]\n]+)\]\]/g)].map((match) => match[1] ?? '');
	const targets = await invoke<{ kind: string }[]>('resolve_links', {
		rootPath: root,
		from: file,
		links
	});
	expect(
		targets.map((target, i) => `${links[i]}: ${target.kind}`),
		`links in ${file}`
	).toEqual(links.map((link) => `${link}: page`));
}
