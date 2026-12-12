import fs from 'node:fs/promises';
import path from 'node:path';
import type { Locator, Page } from '@playwright/test';
import {
	box,
	clickOnHover,
	editor,
	expect,
	expectPage,
	settled,
	sidebar,
	test,
	type TWorkspace
} from '../test';

function pages(page: Page): Locator {
	return sidebar(page).getByRole('tree', { name: 'Pages' });
}

function row(group: Locator, title: string): Locator {
	return group.locator(`:scope > [role="treeitem"][aria-label="${title}"]`);
}

/** The titles of the rows in `group`, top to bottom, nested ones included */
async function titles(group: Locator): Promise<string[]> {
	return group
		.locator(':scope > [role="treeitem"]')
		.evaluateAll((rows) => rows.map((r) => r.getAttribute('aria-label') ?? ''));
}

/**
 * Drags the row `from` over `to`: onto its upper edge to go before it, its middle to go inside it, or its lower edge
 * to go after it. With `isCanceled`, Escape ends the drag before the button comes up.
 */
async function drag(
	page: Page,
	from: Locator,
	to: Locator,
	where: 'before' | 'inside' | 'after',
	isCanceled = false
): Promise<void> {
	const start = await box(from);
	const end = await box(to);
	const y = { before: 0.12, inside: 0.5, after: 0.88 }[where];
	await page.mouse.move(start.x + 40, start.y + start.height / 2);
	await page.mouse.down();
	await page.mouse.move(end.x + 40, end.y + end.height * y, { steps: 8 });
	await page.mouse.move(end.x + 41, end.y + end.height * y);
	if (isCanceled) {
		await page.keyboard.press('Escape');
	}
	await page.mouse.up();
}

/**
 * Holds the bridge's answers to `command` until the returned function is called, as a slow disk would, so a test sees
 * the window before Rust has moved anything
 */
async function hold(page: Page, command: string): Promise<() => void> {
	let release = (): void => undefined;
	const released = new Promise<void>((resolve) => {
		release = resolve;
	});
	await page.route(`**/invoke/${command}`, async (route) => {
		await released;
		await route.continue();
	});
	return release;
}

/** Answers `command` as a write the disk refused, without running it */
async function refuse(page: Page, command: string): Promise<void> {
	const origin = new URL(page.url()).origin;
	await page.route(`**/invoke/${command}`, (route) =>
		route.fulfill({
			status: 500,
			contentType: 'application/json',
			headers: { 'Access-Control-Allow-Origin': origin },
			body: JSON.stringify({ error: { kind: 'io', message: 'The disk is full.' } })
		})
	);
}

const TRIPS = '---\ntitle: Trips\n---\nWhere we went.\n';

async function trips(workspace: TWorkspace): Promise<void> {
	await fs.mkdir(path.join(workspace.root, 'trips'));
	await workspace.write('trips.md', TRIPS);
	await workspace.write('trips/lisbon.md', '---\ntitle: Lisbon\n---\nTrams.\n');
	await workspace.write('trips/porto.md', '---\ntitle: Porto\n---\nBridges.\n');
	await workspace.write('notes.md', '---\ntitle: Notes\n---\nNotes.\n');
	workspace.commit('Add trips');
}

test.describe('sidebar drag', () => {
	test('should put a new page last, as Notion does, and keep it there once titled', async ({
		page,
		workspace
	}) => {
		await trips(workspace);
		await workspace.open(page);
		const tree = pages(page);
		const title = page.getByRole('textbox', { name: 'Page title' });

		// At the top level, even where its title would sort first
		await sidebar(page).getByRole('button', { name: 'New page' }).click();
		await expect.poll(() => workspace.exists('untitled.md')).toBe(true);
		await expect(title).toHaveText('');
		await title.fill('Apples');
		await title.press('Enter');
		await expect.poll(() => workspace.exists('apples.md')).toBe(true);
		await expect.poll(async () => (await titles(tree)).at(-1)).toBe('Apples');

		// Inside a page, which keeps the order
		await clickOnHover(
			row(tree, 'Trips'),
			row(tree, 'Trips').getByRole('button', { name: 'New page inside' })
		);
		await expect.poll(() => workspace.exists('trips/untitled.md')).toBe(true);
		await expect(title).toHaveText('');
		await title.fill('Algarve');
		await title.press('Enter');
		await expect.poll(() => workspace.exists('trips/algarve.md')).toBe(true);
		await expect
			.poll(async () =>
				(await titles(tree)).filter((t) => ['Algarve', 'Lisbon', 'Porto'].includes(t))
			)
			.toEqual(['Lisbon', 'Porto', 'Algarve']);
		await expectPage(workspace, 'trips.md', {
			title: 'Trips',
			properties: { order: ['lisbon', 'porto', 'algarve'] },
			body: 'Where we went.\n'
		});
	});

	test('should reorder, nest and unnest pages, keeping the order in the parent @smoke', async ({
		page,
		workspace
	}) => {
		await trips(workspace);
		await workspace.open(page);
		const tree = pages(page);
		await clickOnHover(
			row(tree, 'Trips'),
			row(tree, 'Trips').getByRole('button', { name: 'Show pages inside' })
		);
		await expect(row(tree, 'Lisbon')).toBeVisible();

		// Between two rows: the page takes that place, and its parent lists only what the place needs
		await drag(page, row(tree, 'Porto'), row(tree, 'Lisbon'), 'before');
		await expect.poll(() => titles(tree)).toContain('Porto');
		await expect
			.poll(async () => (await titles(tree)).filter((t) => t === 'Porto' || t === 'Lisbon'))
			.toEqual(['Porto', 'Lisbon']);
		await expectPage(workspace, 'trips.md', {
			title: 'Trips',
			properties: { order: ['porto'] },
			body: 'Where we went.\n'
		});

		// On a page: it goes inside it
		await drag(page, row(tree, 'Notes'), row(tree, 'Garden plan'), 'inside');
		await expect.poll(() => workspace.exists('garden-plan/notes.md')).toBe(true);
		await expect(row(tree, 'Notes')).toBeVisible();

		// Out to the top level, before a page there
		await drag(page, row(tree, 'Lisbon'), row(tree, 'Garden plan'), 'before');
		await expect.poll(() => workspace.exists('lisbon.md')).toBe(true);
		await expectPage(workspace, 'trips.md', {
			title: 'Trips',
			properties: { order: ['porto'] },
			body: 'Where we went.\n'
		});
		await expect
			.poll(async () => {
				const shown = await titles(tree);
				return shown.indexOf('Garden plan') - shown.indexOf('Lisbon');
			})
			.toBe(1);
		await expect
			.poll(() => workspace.read('kioku.yaml').catch(() => ''))
			.toContain('order:\n  - lisbon\n');

		// Never into itself or a page inside it
		await drag(page, row(tree, 'Trips'), row(tree, 'Porto'), 'inside');
		await expect(row(tree, 'Trips')).toBeVisible();
		expect(await workspace.exists('trips.md')).toBe(true);

		// Escape puts it back where it was
		await drag(page, row(tree, 'Porto'), row(tree, 'Welcome'), 'inside', true);
		await expect(row(tree, 'Porto')).toBeVisible();
		expect(await workspace.exists('trips/porto.md')).toBe(true);
		expect(await workspace.exists('welcome/porto.md')).toBe(false);
	});

	test('should undo a drag with its parents as they were, and undo a Trash where it was trashed from', async ({
		page,
		workspace
	}) => {
		await trips(workspace);
		await workspace.open(page);
		const tree = pages(page);
		const undo = async (keys = 'Meta+z'): Promise<void> => {
			// ⌘Z on data, with the keys outside the page's text, which keeps its own undo
			await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
			await page.keyboard.press(keys);
		};

		// Onto a page that lists none: its file stays as it was, and ⌘Z and ⌘⇧Z move it out and in again
		await drag(page, row(tree, 'Notes'), row(tree, 'Trips'), 'inside');
		await expect.poll(() => workspace.exists('trips/notes.md')).toBe(true);
		await undo();
		await expect.poll(() => workspace.exists('notes.md')).toBe(true);
		expect(await workspace.exists('trips/notes.md')).toBe(false);
		await undo('Meta+Shift+z');
		await expect.poll(() => workspace.exists('trips/notes.md')).toBe(true);
		await undo();
		await expect.poll(() => workspace.exists('notes.md')).toBe(true);
		await settled(page);
		expect(await workspace.read('trips.md')).toBe(TRIPS);
		expect(await workspace.exists('kioku.yaml')).toBe(false);

		// Moved to Trash after the undo, ⌘Z brings it back at the top level, where it was trashed from
		await clickOnHover(
			row(tree, 'Notes'),
			row(tree, 'Notes').getByRole('button', { name: 'More' })
		);
		await page.getByRole('menuitem', { name: 'Move to Trash' }).click();
		await expect.poll(() => workspace.exists('notes.md')).toBe(false);
		await undo();
		await expect.poll(() => workspace.exists('notes.md')).toBe(true);
		await settled(page);
		expect(await workspace.exists('trips/notes.md')).toBe(false);

		// Between two pages: the parent lists only what the place needs, and ⌘Z leaves it byte for byte as it was.
		// Trips is open since the first drop.
		await expect(row(tree, 'Lisbon')).toBeVisible();
		await drag(page, row(tree, 'Notes'), row(tree, 'Lisbon'), 'before');
		await expectPage(workspace, 'trips.md', {
			title: 'Trips',
			properties: { order: ['notes'] },
			body: 'Where we went.\n'
		});
		await undo();
		await expect.poll(() => workspace.exists('notes.md')).toBe(true);
		await expect.poll(() => workspace.read('trips.md')).toBe(TRIPS);
	});

	test('should make a page dropped on a database one of its rows, and keep the database’s views in place', async ({
		page,
		workspace
	}) => {
		await trips(workspace);
		await workspace.open(page);
		const tree = pages(page);
		const database = row(tree, 'Reading list');
		await clickOnHover(database, database.getByRole('button', { name: 'Show views' }));
		await expect(row(tree, 'Finished')).toBeVisible();

		// Onto a view: after the database, as views stay with their database
		await drag(page, row(tree, 'Notes'), row(tree, 'Finished'), 'inside');
		await expect
			.poll(async () => {
				const shown = await titles(tree);
				return shown.indexOf('Notes') - shown.indexOf('Finished');
			})
			.toBe(1);
		expect(await workspace.exists('notes.md')).toBe(true);

		// Onto the database: a row of it, which the sidebar no longer lists, as Move to makes one
		await drag(page, row(tree, 'Notes'), database, 'inside');
		await expect.poll(() => workspace.exists('reading-list/notes.md')).toBe(true);
		expect(await workspace.exists('notes.md')).toBe(false);
		await expect(row(tree, 'Notes')).toHaveCount(0);
		await expect(row(tree, 'Finished')).toBeVisible();
	});

	test('should keep showing a database inside the open page as the page moves into another', async ({
		page,
		workspace
	}) => {
		await workspace.write(
			'trip.md',
			'---\ntitle: Trip\n---\n```kioku.view@1\ndatabase: trip/stops\n```\n'
		);
		await workspace.write('trip/stops/database.yaml', 'title: Stops\nproperties: {}\n');
		await workspace.write('trip/stops/lisbon.md', '---\ntitle: Lisbon\n---\n');
		await workspace.open(page);
		const tree = pages(page);
		await row(tree, 'Trip').click();
		const lisbon = editor(page).getByText('Lisbon', { exact: true });
		await expect(lisbon).toBeVisible();

		// Its block keeps showing the database, not even for a moment a loading status or that the database is gone,
		// whose field would take the keys
		await page.evaluate(() => {
			new MutationObserver(() => {
				const text = document.querySelector('[aria-label="Page text"]');
				if (
					document.body.textContent?.includes('No database named') === true ||
					text?.querySelector('[aria-busy="true"]') != null
				) {
					document.documentElement.dataset['lost'] = '';
				}
			}).observe(document.body, { subtree: true, childList: true, characterData: true });
		});
		await drag(page, row(tree, 'Trip'), row(tree, 'Welcome'), 'inside');
		await expect
			.poll(() => workspace.read('welcome/trip.md').catch(() => ''))
			.toContain('database: welcome/trip/stops\n');
		await expect(lisbon).toBeVisible();

		await page.keyboard.press('Meta+z');
		await expect
			.poll(() => workspace.read('trip.md').catch(() => ''))
			.toContain('database: trip/stops\n');
		await expect(lisbon).toBeVisible();
		await expect(page.locator('html')).not.toHaveAttribute('data-lost');
	});

	test('should favorite a page dropped among Favorites, in that place', async ({
		page,
		workspace
	}) => {
		await workspace.write('kioku.yaml', 'format: 1\nfavorites:\n  - garden-plan\n');
		workspace.commit('Pin the garden');
		await workspace.open(page);
		const favorites = sidebar(page).getByRole('tree', { name: 'Favorites' });

		await drag(page, row(pages(page), 'Welcome'), row(favorites, 'Garden plan'), 'before');
		await expect.poll(() => titles(favorites)).toEqual(['Welcome', 'Garden plan']);
		await expect
			.poll(() => workspace.read('kioku.yaml').catch(() => ''))
			.toBe('format: 1\nfavorites:\n  - welcome\n  - garden-plan\n');
		// The page stays where it is
		await expect(row(pages(page), 'Welcome')).toBeVisible();

		// Favorites reorder among themselves
		await drag(page, row(favorites, 'Welcome'), row(favorites, 'Garden plan'), 'after');
		await expect.poll(() => titles(favorites)).toEqual(['Garden plan', 'Welcome']);
	});

	test('should show a dragged page in its new place before Rust moves it, then follow its links, and ⌘Z', async ({
		page,
		workspace
	}) => {
		await trips(workspace);
		await workspace.write('notes.md', '---\ntitle: Notes\n---\nSee [[trips/lisbon]].\n');
		workspace.commit('Link Lisbon');
		await workspace.open(page);
		const tree = pages(page);
		await clickOnHover(
			row(tree, 'Trips'),
			row(tree, 'Trips').getByRole('button', { name: 'Show pages inside' })
		);
		await expect(row(tree, 'Lisbon')).toBeVisible();
		const release = await hold(page, 'place_path');

		// Out to the top level, before Notes: shown there while the write waits, as moving
		await drag(page, row(tree, 'Lisbon'), row(tree, 'Notes'), 'before');
		await expect(row(tree, 'Lisbon')).toHaveAttribute('aria-busy', 'true');
		await expect
			.poll(async () => {
				const shown = await titles(tree);
				return shown.indexOf('Notes') - shown.indexOf('Lisbon');
			})
			.toBe(1);
		await expect(row(tree, 'Lisbon')).toHaveAttribute('aria-level', '1');
		expect(await workspace.exists('trips/lisbon.md')).toBe(true);

		release();
		await expect.poll(() => workspace.exists('lisbon.md')).toBe(true);
		await expect(row(tree, 'Lisbon')).not.toHaveAttribute('aria-busy');
		await expect.poll(() => workspace.read('notes.md')).toContain('See [[lisbon]].');
		await page.unroute('**/invoke/place_path');

		// ⌘Z puts it back with its link, outside the page's text, which keeps its own undo
		await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
		await page.keyboard.press('Meta+z');
		await expect.poll(() => workspace.exists('trips/lisbon.md')).toBe(true);
		// Its name names it there again, so the link stays as the move wrote it
		expect(await workspace.read('notes.md')).toContain('See [[lisbon]].');
		await expect(row(tree, 'Lisbon')).toHaveAttribute('aria-level', '2');
	});

	test('should put a page back with a toast when its move fails', async ({ page, workspace }) => {
		await trips(workspace);
		await workspace.open(page);
		const tree = pages(page);
		// Open, as the drop opens it
		await clickOnHover(
			row(tree, 'Trips'),
			row(tree, 'Trips').getByRole('button', { name: 'Show pages inside' })
		);
		await expect(row(tree, 'Lisbon')).toBeVisible();
		const before = await titles(tree);
		await refuse(page, 'place_path');

		await drag(page, row(tree, 'Notes'), row(tree, 'Trips'), 'inside');

		await expect(page.getByText("Couldn't move the page")).toBeVisible();
		await expect.poll(() => titles(tree)).toEqual(before);
		await expect(row(tree, 'Notes')).not.toHaveAttribute('aria-busy');
		expect(await workspace.exists('notes.md')).toBe(true);
	});

	test('should keep expanded pages open after a reload', async ({ page, workspace }) => {
		await trips(workspace);
		await workspace.open(page);
		const tree = pages(page);
		await clickOnHover(
			row(tree, 'Trips'),
			row(tree, 'Trips').getByRole('button', { name: 'Show pages inside' })
		);
		await expect(row(tree, 'Lisbon')).toBeVisible();

		await page.reload();
		await expect(row(pages(page), 'Lisbon')).toBeVisible();
	});
});
