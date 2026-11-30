import { execFileSync } from 'node:child_process';
import type { Locator, Page } from '@playwright/test';
import { expect, invoke, sidebar, test } from './test';

/*
 * Trash, like Notion's: deleted pages newest first with where they were, search, restore and Delete forever, read
 * from history and the changes not in a version yet. See `modules/trash`.
 */
test.describe('trash', () => {
	test('should list a deleted page, find it, restore it and delete another forever', async ({
		page,
		workspace
	}) => {
		await workspace.write('Trips.md', 'Where to next.\n');
		workspace.commit();
		await workspace.open(page);

		// Deleted from the sidebar, it is in Trash at once and after its version
		await deleteFromSidebar(page, 'Garden plan');
		await expect.poll(() => workspace.exists('Garden plan.md')).toBe(false);
		const trash = await openTrash(page);
		await expect(trashRow(trash, 'Garden plan')).toBeVisible();
		await page.keyboard.press('Escape');
		await page.keyboard.press('Meta+s');
		await expect.poll(() => workspace.versions()[0]).toContain('Garden plan');
		await deleteFromSidebar(page, 'Trips');
		await openTrash(page);
		await expect(trash.getByRole('listitem')).toHaveCount(2);
		await expect(trash.getByRole('listitem').first()).toHaveAccessibleName('Trips');

		// Search narrows the list
		await trash.getByRole('textbox', { name: 'Search pages in Trash' }).fill('garden');
		await expect(trash.getByRole('listitem')).toHaveCount(1);
		await expect(trashRow(trash, 'Garden plan')).toBeVisible();

		// Restore brings the file back as it was and opens it
		await trashRow(trash, 'Garden plan').getByRole('button', { name: 'Restore' }).click();
		await expect.poll(() => workspace.exists('Garden plan.md')).toBe(true);
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveValue('Garden plan');
		await expect(sidebar(page).getByRole('button', { name: 'Garden plan' })).toBeVisible();

		// Delete forever asks first, then takes it off the list, also after a version
		await openTrash(page);
		await expect(trash.getByRole('listitem')).toHaveCount(1);
		await trashRow(trash, 'Trips').getByRole('button', { name: 'Delete forever' }).click();
		await trash.getByRole('button', { name: 'Delete forever' }).click();
		await expect(trash.getByText('Trash is empty')).toBeVisible();
		await page.keyboard.press('Escape');
		await page.keyboard.press('Meta+s');
		await expect.poll(() => workspace.versions()[0]).toContain('Trips');
		await page.reload();
		await openTrash(page);
		await expect(trash.getByText('Trash is empty')).toBeVisible();
		// History still has it
		const saved = execFileSync('git', ['-C', workspace.root, 'show', 'HEAD~1:Trips.md'], {
			encoding: 'utf8'
		});
		expect(saved).toBe('Where to next.\n');
	});

	test('should restore a page whose folder is gone at the top level', async ({
		page,
		workspace
	}) => {
		await workspace.write('Trips.md', 'Where to next.\n');
		await workspace.write('Trips/Lisbon.md', 'Trams up the hill.\n');
		workspace.commit();
		await workspace.open(page);

		// The subpage first, in a version of its own, then its parent
		await invoke('remove_path', { rootPath: workspace.root, path: 'Trips/Lisbon.md' });
		await page.keyboard.press('Meta+s');
		await expect.poll(() => workspace.versions()[0]).toContain('Lisbon');
		await deleteFromSidebar(page, 'Trips');
		await expect.poll(() => workspace.exists('Trips')).toBe(false);

		const trash = await openTrash(page);
		const lisbon = trashRow(trash, 'Lisbon');
		await expect(lisbon).toContainText('Trips');
		await lisbon.getByRole('button', { name: 'Restore' }).click();
		await expect.poll(() => workspace.exists('Lisbon.md')).toBe(true);
		expect(await workspace.read('Lisbon.md')).toBe('Trams up the hill.\n');
		expect(await workspace.exists('Trips')).toBe(false);
		await expect(page.getByText('it is at the top level now')).toBeVisible();
		await expect(sidebar(page).getByRole('button', { name: 'Lisbon' })).toBeVisible();

		// Trips is still there to restore, and Lisbon is no longer listed
		await openTrash(page);
		await expect(trash.getByRole('listitem')).toHaveCount(1);
		await expect(trashRow(trash, 'Trips')).toBeVisible();
	});
});

async function openTrash(page: Page): Promise<Locator> {
	await sidebar(page).getByRole('button', { name: 'Trash', exact: true }).click();
	const trash = page.getByRole('dialog', { name: 'Trash', exact: true });
	await expect(trash).toBeVisible();
	return trash;
}

function trashRow(trash: Locator, title: string): Locator {
	return trash.getByRole('listitem', { name: title, exact: true });
}

async function deleteFromSidebar(page: Page, title: string): Promise<void> {
	const item = sidebar(page).getByRole('button', { name: title, exact: true }).first();
	await item.hover();
	await item.getByRole('button', { name: 'More' }).click();
	await page.getByRole('menuitem', { name: 'Move to Trash' }).click();
	await expect(item).toBeHidden();
}
