import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { Locator } from '@playwright/test';
import {
	box,
	expect,
	moveToTrash,
	openPalette,
	openTrash,
	pageOf,
	settled,
	sidebar,
	test,
	toasts
} from '../test';

/*
 * Trash, like Notion's: deleted pages newest first with where they were, search, restore and Delete forever, read
 * from history and the changes not in a version yet. See `modules/trash`.
 */
test.describe('trash', () => {
	test('should list a deleted page, find it, restore it and delete another forever @smoke', async ({
		page,
		workspace
	}) => {
		await workspace.write('trips.md', '---\ntitle: Trips\n---\nWhere to next.\n');
		workspace.commit();
		await workspace.open(page);

		// Deleted from the sidebar, it is in Trash at once and after its version
		await moveToTrash(page, 'Garden plan');
		await expect.poll(() => workspace.exists('garden-plan.md')).toBe(false);
		const trash = await openTrash(page);
		await expect(trashRow(trash, 'Garden plan')).toBeVisible();
		await page.keyboard.press('Escape');
		await page.keyboard.press('Meta+s');
		await expect.poll(() => workspace.versions()[0]).toContain('Garden plan');
		await moveToTrash(page, 'Trips');
		await openTrash(page);
		await expect(trash.getByRole('listitem')).toHaveCount(2);
		await expect(trash.getByRole('listitem').first()).toHaveAccessibleName('Trips');

		// Search narrows the list
		await trash.getByRole('searchbox', { name: 'Search pages in Trash' }).fill('garden');
		await expect(trash.getByRole('listitem')).toHaveCount(1);
		await expect(trashRow(trash, 'Garden plan')).toBeVisible();

		// Restore brings the file back as it was and opens it
		await trashRow(trash, 'Garden plan').getByRole('button', { name: 'Restore' }).click();
		await expect.poll(() => workspace.exists('garden-plan.md')).toBe(true);
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveText('Garden plan');
		await expect(sidebar(page).getByRole('treeitem', { name: 'Garden plan' })).toBeVisible();

		// Delete forever asks first, then takes it off the list, also after a version
		await openTrash(page);
		await expect(trash.getByRole('listitem')).toHaveCount(1);
		await trashRow(trash, 'Trips').getByRole('button', { name: 'Delete forever' }).click();
		await page
			.getByRole('alertdialog', { name: 'Delete “Trips” forever?' })
			.getByRole('button', { name: 'Delete forever' })
			.click();
		await expect(trash.getByText('No deleted pages yet')).toBeVisible();
		await page.keyboard.press('Escape');
		await page.keyboard.press('Meta+s');
		await expect.poll(() => workspace.versions()[0]).toContain('Trips');
		await page.reload();
		await openTrash(page);
		await expect(trash.getByText('No deleted pages yet')).toBeVisible();
		// History still has it
		const saved = execFileSync('git', ['-C', workspace.root, 'show', 'HEAD~1:trips.md'], {
			encoding: 'utf8'
		});
		expect(pageOf(saved)).toEqual({ title: 'Trips', properties: {}, body: 'Where to next.\n' });
	});

	test('should say where a row was by its database’s title, as Notion names a page’s parent', async ({
		page,
		workspace
	}) => {
		await fs.rm(path.join(workspace.root, 'reading-list/piranesi.md'));
		workspace.commit('Delete Piranesi');
		await workspace.open(page);

		const trash = await openTrash(page);
		await expect(trashRow(trash, 'Piranesi')).toContainText('Reading list');
		await trash.getByRole('searchbox', { name: 'Search pages in Trash' }).fill('reading');
		await expect(trashRow(trash, 'Piranesi')).toBeVisible();
	});

	test('should say where a page went when the folder it was in is gone', async ({
		page,
		workspace
	}) => {
		// The subpage goes first, then its parent with the folder
		await workspace.write('trips.md', '---\ntitle: Trips\n---\nWhere to next.\n');
		await workspace.write('trips/lisbon.md', '---\ntitle: Lisbon\n---\nTrams and tiles.\n');
		workspace.commit();
		await fs.rm(path.join(workspace.root, 'trips'), { recursive: true });
		workspace.commit('Delete Lisbon');
		await fs.rm(path.join(workspace.root, 'trips.md'));
		workspace.commit('Delete Trips');
		await workspace.open(page);

		const trash = await openTrash(page);
		await trashRow(trash, 'Lisbon').getByRole('button', { name: 'Restore' }).click();
		await expect.poll(() => workspace.exists('lisbon.md')).toBe(true);
		const toast = page.getByRole('dialog', { name: 'Restored “Lisbon”' });
		await expect(toast).toHaveAccessibleDescription(
			'trips is gone, so it is at the top level now.'
		);
	});

	test('should show one toast at a time and count the others, spreading them under the pointer, as macOS’s notifications do', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await moveToTrash(page, 'Garden plan');
		await moveToTrash(page, 'Welcome');
		await expect(toasts(page)).toHaveCount(2);
		const front = toasts(page).filter({ hasText: 'Welcome' });
		const behind = toasts(page).filter({ hasText: 'Garden plan' });
		// The newest shows, the other waits behind it unseen, counted on its corner
		await expect(front).toHaveCSS('opacity', '1');
		await expect(behind).toHaveCSS('opacity', '0');
		await expect(front.getByText('+1', { exact: true })).toBeVisible();
		// Under the pointer the stack spreads, each toast in view
		await front.hover();
		await expect(behind).toHaveCSS('opacity', '1');
		await expect(behind.getByRole('button', { name: 'Restore' })).toBeVisible();
	});

	test('should show on a toast’s × the time it has left as a ring that stops under the pointer and in the background, and closes it at its end', async ({
		page,
		workspace
	}) => {
		await page.addInitScript(() => {
			(window as { kiokuToastTimeout?: number }).kiokuToastTimeout = 6000;
		});
		await workspace.open(page);
		await moveToTrash(page, 'Welcome');
		const toast = toasts(page);
		// The × shows without the pointer over it, and its ring stands still while the pointer is over the toast
		// By its label, since Base UI hides it from the accessibility tree until the stack is hovered or has the focus
		const close = toast.locator('button[aria-label="Dismiss"]');
		await expect(close).toHaveCSS('opacity', '1');
		await toast.hover();
		// On the toast's top left corner, as macOS's notifications have it
		const [card, badge] = [await box(toast), await box(close)];
		expect(badge.x).toBeLessThan(card.x);
		expect(badge.y).toBeLessThan(card.y);
		const ring = (): Promise<{ state: string; at: number }> =>
			close.evaluate((element) => {
				const clock = element.getAnimations({ subtree: true })[0];
				return { state: clock?.playState ?? 'none', at: Number(clock?.currentTime ?? 0) };
			});
		await expect.poll(async () => (await ring()).state).toBe('paused');
		const { at } = await ring();
		await settled(page);
		expect((await ring()).at).toBe(at);

		// Away from it the time runs, until the window goes to the background
		const inFront = async (isInFront: boolean): Promise<void> =>
			page.evaluate((hasFocus) => {
				Object.defineProperty(document, 'hasFocus', { value: () => hasFocus, configurable: true });
				window.dispatchEvent(new Event(hasFocus ? 'focus' : 'blur'));
			}, isInFront);
		await inFront(false);
		await page.mouse.move(0, 0);
		expect((await ring()).state).toBe('paused');
		await inFront(true);
		await expect(toast).toHaveCount(0, { timeout: 15_000 });
	});

	test('should keep an error until it is closed, its × without a ring', async ({
		page,
		workspace
	}) => {
		await page.addInitScript(() => {
			(window as { kiokuToastTimeout?: number }).kiokuToastTimeout = 1000;
		});
		await workspace.open(page);
		const palette = await openPalette(page, 'Components: Overlays');
		await palette.getByRole('option', { name: /^Components: Overlays/ }).click();
		const main = page.getByRole('main', { name: 'Settings: Components' });
		await main.getByRole('button', { name: 'error', exact: true }).first().click();
		await main.getByRole('button', { name: 'success', exact: true }).first().click();
		const error = toasts(page).filter({ hasText: "Couldn't sync" });
		// The success goes by itself, and the error is still there after it
		await expect(toasts(page).filter({ hasText: 'Backed up' })).toHaveCount(0);
		await expect(error).toBeVisible();
		const close = error.locator('button[aria-label="Dismiss"]');
		await expect(close.locator('circle')).toHaveCount(0);
		await close.click();
		await expect(error).toHaveCount(0);
	});
});

function trashRow(trash: Locator, title: string): Locator {
	return trash.getByRole('listitem', { name: title, exact: true });
}
