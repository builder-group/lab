import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { Locator } from '@playwright/test';
import { expect, moveToTrash, openTrash, pageOf, sidebar, test, toasts } from '../test';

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
		await trash.getByRole('button', { name: 'Delete forever' }).click();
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
});

function trashRow(trash: Locator, title: string): Locator {
	return trash.getByRole('listitem', { name: title, exact: true });
}
