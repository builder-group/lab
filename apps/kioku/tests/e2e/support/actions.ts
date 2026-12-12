import { expect, type Locator, type Page } from '@playwright/test';
import { invoke, settled } from './calls';
import { box } from './layout';
import { editor, historyList, sidebar, sidebarTab, tableRow, windowTabs } from './locators';
import { titled } from './page-files';
import type { TWorkspace } from './workspace';

/**
 * Clicks `control`, which shows while `hovered` is hovered, such as a row's More or a link's card. A redraw under
 * the pointer can hide it again before the click, as a save's answer or a re-sorted list does on a loaded run, so
 * it hovers again, coming from elsewhere, until the click lands. `options` are the click's, such as a right click.
 */
export async function clickOnHover(
	hovered: Locator,
	control: Locator,
	options: Parameters<Locator['click']>[0] = {}
): Promise<void> {
	await expect(async () => {
		// From elsewhere, since a pointer already resting there moves nowhere and shows nothing
		await hovered.page().mouse.move(0, 0);
		await hovered.hover();
		// eslint-disable-next-line e2e/hover-then-click -- this is the one place a hover is followed by a click
		await control.click({ timeout: 2000, ...options });
	}).toPass();
}

/**
 * Notes each block the editor tints as arrived from outside the app from now on, read by what it returns: the tint
 * lasts a moment, which a loaded run can miss
 */
export async function noteTints(page: Page): Promise<() => Promise<string[]>> {
	await editor(page).evaluate((element) => {
		const tinted = new Set<string>();
		Object.assign(window, { tinted });
		new MutationObserver(() => {
			for (const block of element.querySelectorAll('.kk-arrived')) {
				tinted.add(block.textContent ?? '');
			}
		}).observe(element, {
			subtree: true,
			childList: true,
			attributes: true,
			attributeFilter: ['class']
		});
	});
	return () => page.evaluate(() => [...((window as { tinted?: Set<string> }).tinted ?? [])]);
}

/** Opens a template's ⋯ menu in New's ▾ menu, from the ⋯ at its row's end, as a person clicks it */
export async function openTemplateMore(scope: Page | Locator, title: string): Promise<void> {
	await scope.getByRole('menuitem', { name: `More for ${title}` }).click();
}

/**
 * Moves the pointer onto `target` as a person's pointer does. Playwright's WebKit reports each move with no movement,
 * `movementX` and `movementY` 0, which Base UI's menus and selects take for content moving under a still pointer and
 * ignore, so their rows never highlight under Playwright's pointer alone; the move ends with the movement a real
 * pointer's last step has.
 */
export async function pointAt(target: Locator): Promise<void> {
	await target.hover();
	await target.dispatchEvent('mousemove', { movementX: 0, movementY: 1 });
}

/**
 * Opens ⌘K and returns it, with `query` typed when given. It waits for a ⌘K closed a moment ago to go, presses ⌘K
 * again when the window didn't take it, until its field has the keys, and types the query again until the field
 * still holds it once the window settled.
 */
export async function openPalette(page: Page, query?: string): Promise<Locator> {
	const palette = page.getByRole('dialog', { name: 'Search' });
	const field = palette.getByRole('textbox', { name: 'Search pages or type a command' });
	await expect(palette).toHaveCount(0);
	await expect(async () => {
		if ((await palette.count()) === 0) {
			await page.keyboard.press('Meta+k');
		}
		await expect(field).toBeFocused({ timeout: 5000 });
	}).toPass();
	if (query != null) {
		await expect(async () => {
			if ((await field.inputValue()) !== query) {
				await field.fill(query);
			}
			await settled(page, 0);
			await expect(field).toHaveValue(query, { timeout: 0 });
		}).toPass();
	}
	return palette;
}

/**
 * Opens `trigger`'s popup and picks `option`, again until `isPicked` holds, by default the trigger showing the
 * option's words: a write's answer can draw the popup again and close it between the two clicks, as a view's
 * filter saved a moment before does.
 */
export async function pick(
	trigger: Locator,
	option: Locator,
	isPicked?: () => Promise<void>
): Promise<void> {
	await expect(async () => {
		if (!(await option.isVisible())) {
			await trigger.click({ timeout: 2000 });
		}
		const words = ((await option.textContent({ timeout: 2000 })) ?? '').trim();
		await option.click({ timeout: 2000 });
		await (isPicked ?? (() => expect(trigger).toContainText(words, { timeout: 1000 })))();
	}).toPass();
}

/** Opens Trash from the workspace menu at the sidebar's foot and returns its popover */
export async function openTrash(page: Page): Promise<Locator> {
	await sidebar(page).locator('footer').getByRole('button').first().click();
	await page.getByRole('menuitem', { name: 'Trash', exact: true }).click();
	const trash = page.getByRole('dialog', { name: 'Trash', exact: true });
	await expect(trash).toBeVisible();
	return trash;
}

/** Shows Versions with ⇧⌘G, its Changes expanded, and returns the sidebar */
export async function showChanges(page: Page): Promise<Locator> {
	await page.keyboard.press('Meta+Shift+g');
	await expect(sidebarTab(page, 'Versions')).toHaveAttribute('aria-selected', 'true');
	return sidebar(page);
}

/** Shows Versions and returns History's list of versions by day */
export async function showHistory(page: Page): Promise<Locator> {
	await showChanges(page);
	return historyList(page);
}

/** Opens Welcome in the current tab and Garden plan in a tab behind it */
export async function openTwoTabs(page: Page): Promise<void> {
	await sidebar(page).getByRole('treeitem', { name: 'Welcome' }).click();
	await sidebar(page)
		.getByRole('treeitem', { name: 'Garden plan' })
		.click({ modifiers: ['Meta'] });
	await expect(windowTabs(page)).toHaveCount(2);
}

/** Moves the sidebar's row `title` to Trash from its More menu */
export async function moveToTrash(page: Page, title: string): Promise<void> {
	const item = sidebar(page).getByRole('treeitem', { name: title, exact: true }).first();
	await clickOnHover(item, item.getByRole('button', { name: 'More' }));
	await page.getByRole('menuitem', { name: 'Move to Trash' }).click();
	await expect(item).toBeHidden();
}

/**
 * Opens the app on `workspace` and the page `title` in it. With `text`, it first writes the page's file, `file` or
 * `<title>.md`, and saves it in a version, so the page opens as the person's own.
 */
export async function openPage(
	page: Page,
	workspace: TWorkspace,
	title: string,
	text?: string,
	file = `${title}.md`
): Promise<void> {
	if (text != null) {
		await workspace.write(file, text);
		workspace.commit();
	}
	await workspace.open(page);
	await sidebar(page).getByRole('treeitem', { name: title, exact: true }).click();
	await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveText(title);
	await expect(editor(page)).toBeVisible();
}

/**
 * `openPage` on a page Kioku made, `title:` first, in the file Rust names for its title, saved in a version so it opens
 * as the person's own
 */
export async function openTitledPage(
	page: Page,
	workspace: TWorkspace,
	title: string,
	text: string
): Promise<void> {
	await invoke('create_page', {
		rootPath: await workspace.opened(),
		folder: '',
		title,
		text: titled(title, text),
		lastAmong: null
	});
	workspace.commit();
	await openPage(page, workspace, title);
}

/** Puts the caret on a new empty line after the line reading `text` */
export async function newLine(page: Page, text: string): Promise<void> {
	await editor(page).getByText(text, { exact: true }).click();
	await page.keyboard.press('End');
	await page.keyboard.press('Enter');
}

/** Pastes as another app's copy would, since WebKit's clipboard can't be written in tests */
export async function paste(target: Locator, data: Record<string, string>): Promise<void> {
	await target.evaluate((element, entries) => {
		const transfer = new DataTransfer();
		for (const [type, value] of Object.entries(entries)) {
			transfer.setData(type, value);
		}
		element.dispatchEvent(
			new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true })
		);
	}, data);
}

/**
 * Opens a table's row `title` as Notion's is opened, from the Open its title shows on hover, with `modifiers` held
 * such as ⌘ for a tab behind; a click on the title renames it
 */
export async function openRow(
	page: Page,
	title: string,
	modifiers: ('Meta' | 'Shift')[] = []
): Promise<void> {
	const row = page
		.getByRole('grid', { name: 'Pages' })
		.getByRole('row')
		.filter({ has: page.locator('[data-row-title]', { hasText: title }) })
		.first();
	await clickOnHover(row, row.getByRole('button', { name: 'Open', exact: true }), { modifiers });
}

/** Opens the database `name` from the sidebar */
export async function openDatabase(page: Page, name: string): Promise<void> {
	await sidebar(page).getByRole('treeitem', { name, exact: true }).click();
	await expect(page.getByRole('heading', { name })).toBeVisible();
}

/**
 * Hovers the table row titled `title` until its ⋮⋮ shows, coming from elsewhere, as a redraw under the pointer can hide
 * it, and returns the handle
 */
export async function rowHandle(page: Page, title: string): Promise<Locator> {
	const handle = page.getByRole('button', { name: 'Drag to move, click to open menu' });
	await expect(async () => {
		await page.mouse.move(0, 0);
		await tableRow(page, title).locator('[data-row-title]').hover();
		await expect(handle).toBeVisible({ timeout: 1000 });
	}).toPass();
	return handle;
}

/** Drags the table row titled `title` by its ⋮⋮ onto the row titled `target`, at its top or its bottom */
export async function dragRow(
	page: Page,
	title: string,
	target: string,
	at: 'top' | 'bottom' = 'top'
): Promise<void> {
	const handle = await rowHandle(page, title);
	const from = await box(handle);
	const to = await box(tableRow(page, target));
	await drag(page, handle, {
		x: from.x + from.width / 2 + 40,
		y: at === 'top' ? to.y + 6 : to.y + to.height - 6
	});
}

/**
 * Drags `item` by its middle to `to` as a person does: presses, moves a little to lift it, moves there in steps, and
 * lets go once the drop line shows where it lands, since on a loaded run the moves can reach the window after a
 * release sent at once
 */
export async function drag(page: Page, item: Locator, to: { x: number; y: number }): Promise<void> {
	const from = await box(item);
	const x = from.x + from.width / 2;
	const y = from.y + from.height / 2;
	await page.mouse.move(x, y);
	await page.mouse.down();
	await page.mouse.move(x + 8, y + 8, { steps: 2 });
	await page.mouse.move(to.x, to.y, { steps: 8 });
	await expect(page.locator('[data-drop-line]')).toBeVisible();
	await page.mouse.up();
}

/**
 * Drags an item of a short list, a `SortableList`'s such as an option or a view's tab, by `grip`, its ⋮⋮ or the item
 * itself, to `to` as a person does: presses on its middle, moves there in steps, and lets go once the item is lifted,
 * since on a loaded run the moves can reach the window after a release sent at once. `isReleased: false` holds it there,
 * such as to look at the list mid-drag.
 */
export async function slide(
	page: Page,
	grip: Locator,
	to: { x: number; y: number },
	options: { isReleased?: boolean } = {}
): Promise<void> {
	const from = await box(grip);
	await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
	await page.mouse.down();
	await page.mouse.move(to.x, to.y, { steps: 8 });
	await expect(page.locator('[data-sortable-item][data-lifted]')).toBeVisible();
	if (options.isReleased !== false) {
		await page.mouse.up();
	}
}
