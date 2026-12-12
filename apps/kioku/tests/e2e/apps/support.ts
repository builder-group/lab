import type { FrameLocator, Locator, Page } from '@playwright/test';
import { expect, sidebarTab } from '../test';

/** The app's page inside the frame Kioku shows it in, the shell's frame around it; the `nth` of its kind on the page */
export function appFrame(page: Page, title: string, nth = 0): FrameLocator {
	return page.locator(`iframe[title="${title}"]`).nth(nth).contentFrame().frameLocator('iframe');
}

/** The app's page in Settings › Apps, by its header */
export function appPage(page: Page, id: string): Locator {
	return page.locator(`[data-app-page="${id}"]`);
}

/** Opens the app list, Workspace settings › Apps */
export async function openApps(page: Page): Promise<void> {
	await sidebarTab(page, 'Workspace settings').click();
	await page
		.getByRole('navigation', { name: 'Settings sections' })
		.getByRole('button', { name: 'Apps' })
		.click();
}

/** Opens the app's page from the app list and allows it there */
export async function allowFromSettings(page: Page, id: string): Promise<void> {
	await openApps(page);
	await page.locator(`[data-app="${id}"]`).click();
	await page.getByRole('button', { name: 'Allow on this device' }).click();
	await expect(page.locator('[data-app-state="on"]')).toBeVisible();
}

/** Opens the app's page from the app list */
export async function openAppPage(page: Page, id: string): Promise<void> {
	await openApps(page);
	await page.locator(`[data-app="${id}"]`).click();
	await expect(page.locator(`[data-app-page="${id}"]`)).toBeVisible();
}
