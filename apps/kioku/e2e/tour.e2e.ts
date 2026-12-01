import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { editor, expect, invoke, settled, sidebar, test } from './test';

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

/** A tour page's file name, its title as a slug */
function fileOf(title: string): string {
	return title.toLowerCase().replaceAll(' ', '-');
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
			// A new workspace opens on the welcome page rather than today's journal page
			await expect(title).toHaveValue('Welcome to Kioku');
			await expectLinksResolve(root, 'welcome-to-kioku.md');

			for (const name of TOUR) {
				await editor(page).getByRole('link', { name, exact: true }).click();
				await expect(title).toHaveValue(name);
				await expect(editor(page)).not.toBeEmpty();
				await expectLinksResolve(root, `welcome-to-kioku/${fileOf(name)}.md`);
				await sidebar(page)
					.getByRole('treeitem', { name: 'Welcome to Kioku', exact: true })
					.click();
				await expect(title).toHaveValue('Welcome to Kioku');
			}

			// The database page's view shows the reading list's books
			await editor(page).getByRole('link', { name: 'Databases and views', exact: true }).click();
			await expect(page.getByText('Piranesi').first()).toBeVisible();

			await settled(page);
			await expect(page.getByRole('alert')).toHaveCount(0);
			expect(errors).toEqual([]);
			// Reading the tour writes nothing: no page made by a link, no page saved
			const files = await fs.readdir(path.join(root, 'welcome-to-kioku'));
			expect(files.sort()).toEqual(
				[...TOUR.map((name) => `${fileOf(name)}.md`), 'images-and-files'].sort()
			);
			// The media page's files are the tour's own: its bookmark and embed fetched nothing on open
			const media = await fs.readdir(path.join(root, 'welcome-to-kioku/images-and-files'));
			expect(media.sort()).toEqual(
				[
					'Lake at dawn.svg',
					'Morning chime.m4a',
					'Packing list.pdf',
					'Trip budget.csv',
					'en.wikipedia.org The_Great_Wave_off_Kanagawa.jpg',
					'en.wikipedia.org.ico',
					'youtube.com aqz-KE-bpKQ.jpg'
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
