import type { Locator, Page } from '@playwright/test';
import {
	clickOnHover,
	editor,
	expect,
	linkedView,
	openDatabase,
	openPalette,
	sidebar,
	tableRow,
	test,
	titled,
	type TWorkspace
} from '../test';

/** The name of a row being typed in the table or on the card in `place` */
function rowName(place: Locator | Page): Locator {
	return place.getByRole('textbox', { name: 'Page title' });
}

/** The day, as a mention is written */
function isoToday(): string {
	return new Date().toLocaleDateString('sv');
}

/** The `@` menu, at the caret */
function mentions(page: Page): Locator {
	return page.getByRole('listbox', { name: 'Mention' });
}

// A book named for a day and a page
const NAMED = '---\ntitle: Piranesi @2026-12-03 and [[garden-plan]]\nStatus: Done\n---\n';

async function withNamedBook(workspace: TWorkspace): Promise<void> {
	await workspace.write('reading-list/piranesi.md', NAMED);
	workspace.commit();
}

test.describe('names typed in a database and the sidebar', () => {
	test('should mention a day and a page in a name typed in its cell with the menu its title has, as Notion does', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await openDatabase(page, 'Reading list');
		const grid = page.getByRole('grid', { name: 'Pages' });
		await grid.locator('[data-row-title]', { hasText: 'Piranesi' }).click();

		// `@` opens the menu; Escape closes it and leaves the name being typed, with the text as it is
		await page.keyboard.type(' @');
		// Whole, past the table's end
		await expect(mentions(page).getByRole('option', { name: 'Garden plan' })).toBeInViewport();
		await page.keyboard.type('tod');
		await expect(mentions(page).getByRole('option', { name: 'Today' })).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(mentions(page)).toBeHidden();
		await expect(rowName(grid)).toBeFocused();
		await expect(rowName(grid)).toHaveText('Piranesi @tod');

		// Enter picks in the menu and keeps the name without it
		for (let i = 0; i < '@tod'.length; i++) {
			await page.keyboard.press('Backspace');
		}
		await page.keyboard.type('@tod');
		await expect(mentions(page).getByRole('option', { name: 'Today' })).toBeVisible();
		await page.keyboard.press('Enter');
		await page.keyboard.type('and [[garden');
		await page
			.getByRole('listbox', { name: 'Link to page' })
			.getByRole('option', { name: 'Garden plan' })
			.click();
		await expect(rowName(grid)).toHaveText('Piranesi @Today and Garden plan ');
		await page.keyboard.press('Enter');

		await expect(tableRow(page, 'Piranesi @Today and Garden plan')).toBeVisible();
		await expect(rowName(grid)).toHaveCount(0);
		const written = `title: Piranesi @${isoToday()} and [[garden-plan]]\n`;
		const file = `reading-list/piranesi-${isoToday()}-and-garden-plan.md`;
		await expect.poll(() => workspace.read(file).catch(() => '')).toContain(written);

		// Typed on in the cell, its mention and link stay what they were
		await grid.locator('[data-row-title]', { hasText: 'Piranesi' }).click();
		await expect(rowName(grid)).toHaveText('Piranesi @Today and Garden plan');
		await page.keyboard.type('!');
		await page.keyboard.press('Enter');
		await expect(tableRow(page, 'Piranesi @Today and Garden plan!')).toBeVisible();
		await expect
			.poll(() => workspace.read(file).catch(() => ''))
			.toContain(`title: Piranesi @${isoToday()} and [[garden-plan]]!\n`);
	});

	test('should change a mention’s day from its cell and keep the name being typed', async ({
		page,
		workspace
	}) => {
		await page.clock.setFixedTime(new Date('2026-12-03T10:00:00'));
		await withNamedBook(workspace);
		await workspace.open(page);
		await openDatabase(page, 'Reading list');
		const grid = page.getByRole('grid', { name: 'Pages' });
		await grid.locator('[data-row-title]', { hasText: 'Piranesi' }).click();

		await rowName(grid).getByRole('button', { name: 'Date Today' }).click();
		await page.getByRole('gridcell', { name: 'Dec 4, 2026', exact: true }).click();
		await expect(rowName(grid)).toHaveText('Piranesi @Tomorrow and Garden plan');
		await expect(rowName(grid)).toBeFocused();
		await page.keyboard.press('Enter');
		await expect(tableRow(page, 'Piranesi @Tomorrow and Garden plan')).toBeVisible();
	});

	test('should keep a name’s mention and link where it is renamed in the sidebar, on a card and from the crumb', async ({
		page,
		workspace
	}) => {
		await page.clock.setFixedTime(new Date('2026-12-03T10:00:00'));
		await withNamedBook(workspace);
		await workspace.write(
			'shelf.md',
			titled(
				'Shelf of @2026-12-03',
				linkedView('Board', 'reading-list', 'type: board', 'group_by: Status')
			)
		);
		workspace.commit();
		await workspace.open(page);

		// The sidebar's field selects the whole name, and → goes to its end
		const row = sidebar(page).getByRole('treeitem', { name: 'Shelf of Today' });
		await clickOnHover(row, row.getByRole('button', { name: 'More' }));
		await page.getByRole('menuitem', { name: 'Rename' }).click();
		const field = sidebar(page).getByRole('textbox', { name: 'Name' });
		await expect(field).toHaveText('Shelf of @Today');
		await page.keyboard.press('ArrowRight');
		await page.keyboard.type(' too');
		await page.keyboard.press('Enter');
		await expect(sidebar(page).getByRole('treeitem', { name: 'Shelf of Today too' })).toBeVisible();
		await expect
			.poll(() => workspace.read('shelf-of-2026-12-03-too.md').catch(() => ''))
			.toContain('title: Shelf of @2026-12-03 too\n');

		// The open page's crumb
		await sidebar(page).getByRole('treeitem', { name: 'Shelf of Today too' }).click();
		await page
			.getByRole('navigation', { name: 'Breadcrumb' })
			.getByRole('button', { name: 'Shelf of Today too' })
			.click();
		await expect(page.getByRole('dialog').getByRole('textbox', { name: 'Name' })).toBeFocused();
		await page.keyboard.press('ArrowRight');
		await page.keyboard.type(' @');
		// The menu goes past the field's popover, and a press in it leaves the name being typed
		await mentions(page).getByRole('option', { name: 'Tomorrow' }).click();
		await page.keyboard.type('!');
		await page.keyboard.press('Enter');
		await expect
			.poll(() => workspace.read('shelf-of-2026-12-03-too-2026-12-04.md').catch(() => ''))
			.toContain('title: Shelf of @2026-12-03 too @2026-12-04 !\n');

		// A card
		const card = page.getByRole('link', { name: 'Piranesi Today and Garden plan' });
		await clickOnHover(card, card.getByRole('button', { name: 'Rename' }));
		await expect(rowName(card)).toHaveText('Piranesi @Today and Garden plan');
		await page.keyboard.type(' I');
		await page.keyboard.press('Enter');
		await expect(
			page.getByRole('link', { name: 'Piranesi Today and Garden plan I' })
		).toBeVisible();
		await expect
			.poll(() =>
				workspace.read('reading-list/piranesi-2026-12-03-and-garden-plan-i.md').catch(() => '')
			)
			.toContain('title: Piranesi @2026-12-03 and [[garden-plan]] I\n');

		// A new card, named for a day
		const done = page.getByRole('listitem', { name: 'Done', exact: true });
		await clickOnHover(done, done.getByRole('button', { name: /^New/ }).last());
		await expect(page.getByRole('textbox', { name: 'New page name' })).toBeFocused();
		await page.keyboard.type('Read by @tom');
		await expect(mentions(page)).toBeVisible();
		await page.keyboard.press('Enter');
		await page.keyboard.press('Enter');
		await expect(page.getByRole('link', { name: 'Read by Tomorrow' })).toBeVisible();
		await expect(page.getByRole('textbox', { name: 'New page name' })).toHaveText('');
		await expect
			.poll(() => workspace.read('reading-list/read-by-2026-12-04.md').catch(() => ''))
			.toContain('title: Read by @2026-12-04\n');
	});

	test('should show a name’s mention and link as its editor does, in a table, a board, a list and a gallery, moving nothing as it is typed', async ({
		page,
		workspace
	}) => {
		await page.clock.setFixedTime(new Date('2026-12-03T10:00:00'));
		await workspace.write('garden-plan.md', '---\ntitle: Garden plan\nicon: 🌱\n---\n');
		await workspace.write(
			'reading-list/piranesi.md',
			NAMED.replace('Piranesi ', 'A [[welcome]], ')
		);
		const block = (type: string): string =>
			linkedView(
				'Done',
				'reading-list',
				`type: ${type}`,
				'filter:',
				'  - { property: Status, is: Done }'
			);
		await workspace.write(
			'shelf.md',
			`---\ntitle: Shelf\n---\n${['table', 'board', 'list', 'gallery'].map(block).join('\n')}`
		);
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Shelf' }).click();

		for (const layout of ['table', 'board', 'list', 'gallery']) {
			const row = editor(page)
				.getByRole('region', { name: /^Reading list/ })
				.nth(['table', 'board', 'list', 'gallery'].indexOf(layout))
				.locator('[data-row-path="reading-list/piranesi.md"]');
			const drawn = row.locator('a.kioku-wikilink, .kioku-wikilink-icon, .kioku-date-mention-chip');
			await expect(drawn).toHaveCount(5);
			await expect(drawn.last().locator('xpath=..')).toHaveCSS('text-decoration-line', 'none');
			// From the row's corner, as a press on a control scrolls it into view
			const boxes = (): Promise<{ x: number; y: number }[]> =>
				drawn.evaluateAll((all) =>
					all.map((el) => {
						const box = el.getBoundingClientRect();
						const from = el.closest('[data-row-path]')?.getBoundingClientRect();
						return { x: box.x - (from?.x ?? 0), y: box.y - (from?.y ?? 0) };
					})
				);
			const before = await boxes();
			if (layout === 'table') {
				// On the link, which edits the name as anywhere on it
				await drawn.first().click();
			} else {
				await clickOnHover(row, row.getByRole('button', { name: 'Rename' }));
			}
			await expect(rowName(row)).toBeFocused();
			await expect(drawn).toHaveCount(5);
			for (const [i, after] of (await boxes()).entries()) {
				expect(Math.abs(after.x - (before[i]?.x ?? 0)), `${layout} ${i} x`).toBeLessThan(0.6);
				expect(Math.abs(after.y - (before[i]?.y ?? 0)), `${layout} ${i} y`).toBeLessThan(0.6);
			}
			await page.keyboard.press('Escape');
		}

		// ⌘-click follows the link, a click opens the card
		const card = editor(page)
			.locator('section')
			.last()
			.getByRole('link', { name: /Garden plan/ });
		await card
			.first()
			.locator('a.kioku-wikilink')
			.last()
			.click({ modifiers: ['Meta'] });
		await expect(page.getByRole('tab', { name: 'Garden plan' })).toBeVisible();
	});

	test('should mention a day and a page in a database’s own title, wherever it is typed, as in a page’s', async ({
		page,
		workspace
	}) => {
		await workspace.write(
			'shelf.md',
			'---\ntitle: Shelf\n---\n```kioku.view@1\ndatabase: reading-list\n```\n'
		);
		workspace.commit();
		await workspace.open(page);
		await openDatabase(page, 'Reading list');
		const title = page.getByRole('textbox', { name: 'Database title' });
		const yaml = (folder: string): Promise<string> =>
			workspace.read(`${folder}/database.yaml`).catch(() => '');

		// On its page: Escape closes the menu, and Enter picks in it, then renames the database
		await title.click();
		await page.keyboard.press('End');
		await page.keyboard.type(' of @tod');
		await expect(mentions(page).getByRole('option', { name: 'Today' })).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(title).toBeFocused();
		for (let i = 0; i < '@tod'.length; i++) {
			await page.keyboard.press('Backspace');
		}
		await page.keyboard.type('@tod');
		await expect(mentions(page)).toBeVisible();
		await page.keyboard.press('Enter');
		await page.keyboard.type('and [[garden');
		await page
			.getByRole('listbox', { name: 'Link to page' })
			.getByRole('option', { name: 'Garden plan' })
			.click();
		await expect(title).toHaveText('Reading list of @Today and Garden plan ');
		await page.keyboard.press('Enter');
		const folder = `reading-list-of-${isoToday()}-and-garden-plan`;
		await expect
			.poll(() => yaml(folder))
			.toContain(`title: Reading list of @${isoToday()} and [[garden-plan]]\n`);

		// It reads so wherever the database is named
		const words = 'Reading list of Today and Garden plan';
		const breadcrumb = page.getByRole('navigation', { name: 'Breadcrumb' });
		await expect(page.getByRole('heading', { name: words })).toBeVisible();
		await expect(sidebar(page).getByRole('treeitem', { name: words })).toBeVisible();
		await expect(page.getByRole('tab', { name: words })).toBeVisible();
		const palette = await openPalette(page, 'list of today');
		await expect(palette.getByRole('option', { name: words, exact: true })).toBeVisible();
		await page.keyboard.press('Escape');

		// From its crumb, with nothing of it lost
		await breadcrumb.getByRole('button', { name: words }).click();
		const field = page.getByRole('dialog').getByRole('textbox', { name: 'Name' });
		await expect(field).toHaveText('Reading list of @Today and Garden plan');
		await expect(field).toBeFocused();
		await page.keyboard.press('ArrowRight');
		await page.keyboard.type('!');
		await page.keyboard.press('Enter');
		await expect
			.poll(() => yaml(folder))
			.toContain(`title: Reading list of @${isoToday()} and [[garden-plan]]!\n`);

		// Over its view in a page, whose block follows it
		await sidebar(page).getByRole('treeitem', { name: 'Shelf' }).click();
		const block = editor(page).getByRole('textbox', { name: 'Database title' });
		await expect(block).toHaveText('Reading list of @Today and Garden plan!');
		// On its text, beside its link, which a click opens
		await block.click({ position: { x: 8, y: 8 } });
		await page.keyboard.press('End');
		await page.keyboard.type('!');
		await page.keyboard.press('Enter');
		await expect
			.poll(() => yaml(folder))
			.toContain(`title: Reading list of @${isoToday()} and [[garden-plan]]!!\n`);
		await expect.poll(() => workspace.read('shelf.md')).toContain(`database: ${folder}\n`);

		// The page it links says so, and the link follows the page's rename
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan', exact: true }).click();
		await page.keyboard.press('Meta+Shift+i');
		await expect(
			page
				.getByRole('region', { name: 'Linked from' })
				.getByRole('listitem', { name: `${words}!!` })
		).toBeVisible();
		await page.getByRole('textbox', { name: 'Page title' }).click();
		await page.keyboard.press('End');
		await page.keyboard.type('s');
		await page.keyboard.press('Enter');
		await expect
			.poll(() => yaml(folder))
			.toContain(`title: Reading list of @${isoToday()} and [[garden-plans]]!!\n`);
		await expect(
			sidebar(page).getByRole('treeitem', { name: 'Reading list of Today and Garden plans!!' })
		).toBeVisible();
	});
});
