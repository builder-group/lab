import fs from 'node:fs/promises';
import path from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { expect, sidebar, test, type TWorkspace } from './test';

function pages(page: Page): Locator {
	return sidebar(page).getByRole('group', { name: 'Pages' });
}

function row(group: Locator, title: string): Locator {
	return group.locator(`:scope > [role="button"][aria-label="${title}"]`);
}

/** The titles of the rows in `group`, top to bottom, nested ones included */
async function titles(group: Locator): Promise<string[]> {
	return group
		.locator(':scope > [role="button"]')
		.evaluateAll((rows) => rows.map((r) => r.getAttribute('aria-label') ?? ''));
}

/**
 * Drags the row `from` over `to`: onto its upper edge to go before it, its middle to go inside it, or its lower edge
 * to go after it. With `isCancelled`, Escape ends the drag before the button comes up.
 */
async function drag(
	page: Page,
	from: Locator,
	to: Locator,
	where: 'before' | 'inside' | 'after',
	isCancelled = false
): Promise<void> {
	const start = await from.boundingBox();
	const end = await to.boundingBox();
	if (start == null || end == null) {
		throw new Error("The rows to drag between aren't shown");
	}
	const y = { before: 0.12, inside: 0.5, after: 0.88 }[where];
	await page.mouse.move(start.x + 40, start.y + start.height / 2);
	await page.mouse.down();
	await page.mouse.move(end.x + 40, end.y + end.height * y, { steps: 8 });
	await page.mouse.move(end.x + 41, end.y + end.height * y);
	if (isCancelled) {
		await page.keyboard.press('Escape');
	}
	await page.mouse.up();
}

async function trips(workspace: TWorkspace): Promise<void> {
	await fs.mkdir(path.join(workspace.root, 'Trips'));
	await workspace.write('Trips.md', 'Where we went.\n');
	await workspace.write('Trips/Lisbon.md', 'Trams.\n');
	await workspace.write('Trips/Porto.md', 'Bridges.\n');
	await workspace.write('Notes.md', 'Notes.\n');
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
		await expect.poll(() => workspace.exists('Untitled.md')).toBe(true);
		await expect(title).toHaveValue('');
		await title.fill('Apples');
		await title.press('Enter');
		await expect.poll(() => workspace.exists('Apples.md')).toBe(true);
		await expect.poll(async () => (await titles(tree)).at(-1)).toBe('Apples');

		// Inside a page, which keeps the order
		await row(tree, 'Trips').hover();
		await row(tree, 'Trips').getByRole('button', { name: 'New page inside' }).click();
		await expect.poll(() => workspace.exists('Trips/Untitled.md')).toBe(true);
		await expect(title).toHaveValue('');
		await title.fill('Algarve');
		await title.press('Enter');
		await expect.poll(() => workspace.exists('Trips/Algarve.md')).toBe(true);
		await expect
			.poll(async () =>
				(await titles(tree)).filter((t) => ['Algarve', 'Lisbon', 'Porto'].includes(t))
			)
			.toEqual(['Lisbon', 'Porto', 'Algarve']);
		await expect
			.poll(() => workspace.read('Trips.md'))
			.toBe('---\norder:\n  - Lisbon\n  - Porto\n  - Algarve\n---\nWhere we went.\n');
	});

	test('should reorder, nest and unnest pages, keeping the order in the parent', async ({
		page,
		workspace
	}) => {
		await trips(workspace);
		await workspace.open(page);
		const tree = pages(page);
		await row(tree, 'Trips').hover();
		await row(tree, 'Trips').getByRole('button', { name: 'Show pages inside' }).click();
		await expect(row(tree, 'Lisbon')).toBeVisible();

		// Between two rows: the page takes that place, and its parent keeps the order
		await drag(page, row(tree, 'Porto'), row(tree, 'Lisbon'), 'before');
		await expect.poll(() => titles(tree)).toContain('Porto');
		await expect
			.poll(async () => (await titles(tree)).filter((t) => t === 'Porto' || t === 'Lisbon'))
			.toEqual(['Porto', 'Lisbon']);
		await expect
			.poll(() => workspace.read('Trips.md'))
			.toBe('---\norder:\n  - Porto\n  - Lisbon\n---\nWhere we went.\n');

		// On a page: it goes inside it
		await drag(page, row(tree, 'Notes'), row(tree, 'Garden plan'), 'inside');
		await expect.poll(() => workspace.exists('Garden plan/Notes.md')).toBe(true);
		await expect(row(tree, 'Notes')).toBeVisible();

		// Out to the top level, before a page there
		await drag(page, row(tree, 'Lisbon'), row(tree, 'Garden plan'), 'before');
		await expect.poll(() => workspace.exists('Lisbon.md')).toBe(true);
		await expect
			.poll(() => workspace.read('Trips.md'))
			.toBe('---\norder:\n  - Porto\n---\nWhere we went.\n');
		await expect
			.poll(async () => {
				const shown = await titles(tree);
				return shown.indexOf('Garden plan') - shown.indexOf('Lisbon');
			})
			.toBe(1);
		await expect
			.poll(() => workspace.read('kioku.yaml').catch(() => ''))
			.toContain('order:\n  - Lisbon\n  - Garden plan\n');

		// Never into itself or a page inside it
		await drag(page, row(tree, 'Trips'), row(tree, 'Porto'), 'inside');
		await expect(row(tree, 'Trips')).toBeVisible();
		expect(await workspace.exists('Trips.md')).toBe(true);

		// Escape puts it back where it was
		await drag(page, row(tree, 'Porto'), row(tree, 'Welcome'), 'inside', true);
		await expect(row(tree, 'Porto')).toBeVisible();
		expect(await workspace.exists('Trips/Porto.md')).toBe(true);
		expect(await workspace.exists('Welcome/Porto.md')).toBe(false);
	});

	test('should favourite a page dropped among Favorites, in that place', async ({
		page,
		workspace
	}) => {
		await workspace.write('kioku.yaml', 'kioku: workspace@1\nfavorites:\n  - Garden plan.md\n');
		workspace.commit('Pin the garden');
		await workspace.open(page);
		const favorites = sidebar(page).getByRole('group', { name: 'Favorites' });

		await drag(page, row(pages(page), 'Welcome'), row(favorites, 'Garden plan'), 'before');
		await expect.poll(() => titles(favorites)).toEqual(['Welcome', 'Garden plan']);
		await expect
			.poll(() => workspace.read('kioku.yaml').catch(() => ''))
			.toBe('kioku: workspace@1\nfavorites:\n  - Welcome.md\n  - Garden plan.md\n');
		// The page stays where it is
		await expect(row(pages(page), 'Welcome')).toBeVisible();

		// Favourites reorder among themselves
		await drag(page, row(favorites, 'Welcome'), row(favorites, 'Garden plan'), 'after');
		await expect.poll(() => titles(favorites)).toEqual(['Garden plan', 'Welcome']);
	});

	test('should keep expanded pages open after a reload', async ({ page, workspace }) => {
		await trips(workspace);
		await workspace.open(page);
		const tree = pages(page);
		await row(tree, 'Trips').hover();
		await row(tree, 'Trips').getByRole('button', { name: 'Show pages inside' }).click();
		await expect(row(tree, 'Lisbon')).toBeVisible();

		await page.reload();
		await expect(row(pages(page), 'Lisbon')).toBeVisible();
	});
});
