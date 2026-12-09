import { expect, type Locator, type Page } from '@playwright/test';

export function sidebar(page: Page): Locator {
	return page.getByRole('navigation', { name: 'Sidebar' });
}

/** The tab's pane in its card: its header, its page and the page panel, without the side peek docked beside it */
export function tabPane(page: Page): Locator {
	return page.getByRole('main').locator('[data-tab-pane]');
}

/**
 * What the tab's pane shows: the current tab's page, database or folder, or Versions, Settings or a review, without
 * the tabs kept mounted and hidden under it, whose text and headers a search of the whole pane would find too
 */
export function shownPane(page: Page): Locator {
	return tabPane(page).locator(':scope > :not([aria-hidden="true"])');
}

/** The tab's card, which holds the tab's pane and the side peek */
export function tabCard(page: Page): Locator {
	return page.getByRole('main').locator('[data-slot="card"]').first();
}

/** One of the sidebar's tabs, one per mode: Pages, Versions or Settings */
export function sidebarTab(page: Page, name: 'Pages' | 'Versions' | 'Workspace settings'): Locator {
	return sidebar(page).getByRole('tablist', { name: 'Sidebar tabs' }).getByRole('tab', { name });
}

/** The Kioku settings tab, in the window's own track after the workspace's, since it belongs to no workspace */
export function settingsTab(page: Page): Locator {
	return page
		.getByRole('tablist', { name: 'App', exact: true })
		.getByRole('tab', { name: 'Kioku settings', exact: true });
}

/** The workspace's tabs in the window, without the sidebar's or Kioku settings' */
export function windowTabs(page: Page): Locator {
	return page.getByRole('tablist', { name: 'Tabs', exact: true }).getByRole('tab');
}

/** A section of the Versions sidebar, Changes or History */
export function versionsPart(page: Page, name: 'Changes' | 'History'): Locator {
	return sidebar(page).getByRole('region', { name, exact: true });
}

/** Changes in the Versions sidebar: every file not in a version yet */
export function changesList(page: Page): Locator {
	return versionsPart(page, 'Changes');
}

/** History's versions by day, newest first */
export function historyList(page: Page): Locator {
	return versionsPart(page, 'History').getByRole('list', { name: 'Versions', exact: true });
}

/** The open page's editor */
export function editor(page: Page): Locator {
	return page.getByRole('textbox', { name: 'Page text' });
}

/** A window tab by its title, not one of the sidebar's */
export function windowTab(page: Page, name: string): Locator {
	return page
		.getByRole('tablist', { name: 'Tabs', exact: true })
		.getByRole('tab', { name, exact: true });
}

/** A changed file's row in Changes, by the title it shows */
export function changeRow(page: Page, title: string): Locator {
	return changesList(page)
		.getByRole('treeitem')
		.filter({ has: page.getByRole('button', { name: title, exact: true }) });
}

/** The open page's top-level or nested block of `kind`, such as `image` or `code` */
export function block(page: Page, kind: string): Locator {
	return editor(page).locator(`.kk-block[data-kind="${kind}"]`);
}

/** The table cell of a row's property, found by the column's header */
export async function cell(page: Page, title: string, column: string): Promise<Locator> {
	await expect(page.getByRole('columnheader', { name: column })).toBeVisible();
	const headers = (await page.getByRole('columnheader').allInnerTexts()).map((t) => t.trim());
	const index = headers.indexOf(column);
	expect(index, column).toBeGreaterThan(-1);
	return page.getByRole('row').filter({ hasText: title }).locator('td').nth(index);
}

/** The toasts on screen, each named by its title */
export function toasts(page: Page): Locator {
	return page.getByRole('region', { name: 'Notifications' }).getByRole('dialog');
}

/** The table row titled `title` */
export function tableRow(page: Page, title: string): Locator {
	return page
		.getByRole('grid', { name: 'Pages' })
		.locator('tr[data-row-path]')
		.filter({ has: page.locator('[data-row-title]').getByText(title, { exact: true }) });
}

/** Titles of the database rows in the table, top to bottom */
export async function rowTitles(page: Page): Promise<string[]> {
	const firstCells = page
		.getByRole('grid', { name: 'Pages' })
		.getByRole('row')
		.locator('td:first-child');
	// The title, without the Open button beside it
	const texts = await firstCells.locator('[data-row-title]').allInnerTexts();
	return texts.map((text) => text.trim()).filter((text) => text !== '');
}
