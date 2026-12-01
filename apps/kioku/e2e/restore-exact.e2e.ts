import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, openTrash, sidebar, test, type TWorkspace } from './test';

// Bytes no text editor writes, so a restore that changed them shows
const PHOTO = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0xff, 0xfe, 0x80]);

/** `Trips.md`, a subpage, and an image whose name Kioku would never give an added file, saved in a version */
async function trips(workspace: TWorkspace): Promise<void> {
	await workspace.write('Trips.md', 'Where to next.\n\n![](Trips/Plan%20%231.PNG)\n');
	await workspace.write('Trips/Lisbon.md', 'Trams up the hill.\n');
	await fs.writeFile(path.join(workspace.root, 'Trips/Plan #1.PNG'), PHOTO);
	workspace.commit();
}

async function photo(workspace: TWorkspace): Promise<Buffer | null> {
	return fs.readFile(path.join(workspace.root, 'Trips/Plan #1.PNG')).catch(() => null);
}

async function moveToTrash(page: Page, title: string): Promise<void> {
	const item = sidebar(page).getByRole('treeitem', { name: title, exact: true }).first();
	await item.hover();
	await item.getByRole('button', { name: 'More' }).click();
	await page.getByRole('menuitem', { name: 'Move to Trash' }).click();
	await expect(item).toBeHidden();
}

// What comes back from a delete is what was deleted, byte for byte and under its own name
test.describe('bringing back what was deleted', () => {
	test('should bring back every file of a deleted page with Restore in the toast', async ({
		page,
		workspace
	}) => {
		await trips(workspace);
		await workspace.open(page);

		await moveToTrash(page, 'Trips');
		await expect.poll(() => workspace.exists('Trips')).toBe(false);
		await page.getByRole('button', { name: 'Restore' }).click();

		// The page and its folder come back one after the other, as one undo step
		await expect.poll(() => workspace.read('Trips.md').catch(() => '')).toContain('Where to next.');
		await expect.poll(() => photo(workspace)).toEqual(PHOTO);
		expect(await workspace.read('Trips/Lisbon.md')).toBe('Trams up the hill.\n');
		await expect(sidebar(page).getByRole('treeitem', { name: 'Trips', exact: true })).toBeVisible();
	});

	test('should restore an attachment from Trash under its own name after the version that deleted it', async ({
		page,
		workspace
	}) => {
		await trips(workspace);
		// Deleted in a version, so Trash brings it back from history
		execFileSync('git', ['-C', workspace.root, 'rm', '-q', '-r', 'Trips.md', 'Trips']);
		workspace.commit('Tidy up');
		await workspace.open(page);

		const trash = await openTrash(page);
		await trash
			.getByRole('listitem', { name: 'Trips', exact: true })
			.getByRole('button', { name: 'Restore' })
			.click();

		await expect.poll(() => photo(workspace)).toEqual(PHOTO);
		expect(await workspace.read('Trips/Lisbon.md')).toBe('Trams up the hill.\n');
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveValue('Trips');
	});
});
