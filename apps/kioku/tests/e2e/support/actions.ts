import { expect, type Locator, type Page } from '@playwright/test';
import { invoke } from './calls';
import { editor, historyList, sidebar, sidebarTab, windowTabs } from './locators';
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
		// eslint-disable-next-line no-restricted-syntax -- this is the one place a hover is followed by a click
		await control.click({ timeout: 2000, ...options });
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
