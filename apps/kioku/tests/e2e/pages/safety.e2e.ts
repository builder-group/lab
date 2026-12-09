import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
	changesList,
	clickOnHover,
	editor,
	expect,
	expectPage,
	holdCalls,
	moveToTrash,
	openRow,
	openTrash,
	settled,
	showChanges,
	sidebar,
	sidebarTab,
	test
} from '../test';

test.describe('data safety', () => {
	test('should keep the files of a folder without versions and save them as a first one', async ({
		page
	}) => {
		const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'kioku-e2e-vault-')));
		const files: Record<string, string> = {
			'Notes.md': 'My notes\n',
			'AGENTS.md': 'My own agent rules\n',
			'Templates/Daily.md': 'My daily template\n',
			'.gitignore': 'build/\n',
			'.obsidian/app.json': '{}\n'
		};
		for (const [file, content] of Object.entries(files)) {
			await fs.mkdir(path.dirname(path.join(root, file)), { recursive: true });
			await fs.writeFile(path.join(root, file), content);
		}
		// A fresh repository, as `git init` leaves it
		execFileSync('git', ['-C', root, 'init', '-q', '-b', 'main']);

		try {
			await page.goto(`/?workspace=${encodeURIComponent(root)}`);
			await expect(sidebar(page).getByRole('treeitem', { name: 'Notes' })).toBeVisible();
			for (const [file, content] of Object.entries(files)) {
				expect(await fs.readFile(path.join(root, file), 'utf8')).toBe(content);
			}
			await expect(fs.access(path.join(root, 'Welcome to Kioku.md'))).rejects.toThrow();
			const log = (): string =>
				execFileSync('git', ['-C', root, 'log', '--format=%s'], { encoding: 'utf8' }).trim();
			await expect.poll(log).toBe('Start versions');
			const tracked = execFileSync('git', ['-C', root, 'ls-files'], { encoding: 'utf8' });
			expect(tracked.trim().split('\n').sort()).toEqual([
				'.gitignore',
				'AGENTS.md',
				'Notes.md',
				'Templates/Daily.md'
			]);
		} finally {
			await page.close();
			await fs.rm(root, { recursive: true, force: true, maxRetries: 5 });
		}
	});

	test('should show unreadable frontmatter read-only and leave it as written @smoke', async ({
		page,
		workspace
	}) => {
		const text = '---\nStatus: Done\nAuthor: [Susanna Clarke\nRating: 5\n---\nA house of tides.\n';
		await workspace.write('reading-list/piranesi.md', text);
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		await openRow(page, 'Piranesi');

		// The row opens in the side peek
		const peek = page.getByRole('complementary', { name: 'Side peek' });
		await expect(peek.getByText("Frontmatter can't be read")).toBeVisible();
		// Properties don't open for editing, and typing in the page keeps the frontmatter as written
		await peek.locator('[data-property="Rating"]').click();
		await expect(peek.getByRole('textbox', { name: 'Page title' })).toBeVisible();
		await expect(peek.locator('[data-property="Rating"] input')).toHaveCount(0);
		await editor(page).getByText('A house of tides.').click();
		await page.keyboard.press('End');
		await page.keyboard.type(' Statues.');
		await expect
			.poll(() => workspace.read('reading-list/piranesi.md'))
			.toBe(text.replace('tides.', 'tides. Statues.'));
	});

	test("should merge typing with an agent's edit of the same page", async ({ page, workspace }) => {
		await workspace.write(
			'garden-plan.md',
			'---\ntitle: Garden plan\n---\nTomatoes along the fence.\n\nPeas by the gate.\n\nWater on Sundays.\n'
		);
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click();
		await editor(page).getByText('Tomatoes along the fence.').click();
		await page.keyboard.press('End');
		// The agent writes while the typing still waits for its save, which is held until then, as a busy Mac's agent
		// could be slower than the save
		const release = await holdCalls(page, 'save_page');
		await page.keyboard.type(' Beans.');
		await workspace
			.agent()
			.edit(
				'garden-plan.md',
				'---\ntitle: Garden plan\n---\nTomatoes along the fence.\n\nPeas by the gate.\n\nWater on Sundays and Wednesdays.\n',
				'Dry summer'
			);
		release();

		const both =
			'---\ntitle: Garden plan\n---\nTomatoes along the fence. Beans.\n\nPeas by the gate.\n\nWater on Sundays and Wednesdays.\n';
		await expect.poll(() => workspace.read('garden-plan.md')).toBe(both);
		await expect(editor(page)).toContainText('Wednesdays');
		await settled(page);
		expect(await workspace.read('garden-plan.md')).toBe(both);
		await expect(editor(page)).toContainText('Beans.');
	});

	test("should keep an agent's edit that lands between a cell's read and its write", async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		const withNote =
			'---\ntitle: Piranesi\nStatus: Done\nAuthor: Susanna Clarke\nRating: 5\n---\nA house of tides.\n';
		// The cell has read the row; the agent writes it before the cell's write reaches Rust
		await page.route(
			'**/invoke/set_properties',
			async (route) => {
				await workspace.agent().edit('reading-list/piranesi.md', withNote, 'Add a note');
				await route.continue();
			},
			{ times: 1 }
		);

		const row = page.getByRole('row').filter({ hasText: 'Piranesi' });
		await row.locator('[data-property="Author"]').click();
		await page.keyboard.press('Meta+a');
		await page.keyboard.type('Ursula');
		await page.keyboard.press('Enter');

		await expect
			.poll(() => workspace.read('reading-list/piranesi.md'))
			.toBe(
				'---\ntitle: Piranesi\nStatus: Done\nAuthor: Ursula\nRating: 5\n---\nA house of tides.\n'
			);
	});

	test("should refuse a cell's pick over an agent's value the table doesn't show yet", async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		const status = page
			.getByRole('row')
			.filter({ hasText: 'Piranesi' })
			.locator('[data-property="Status"]');
		await expect(status).toContainText('Done');
		// The table reads its rows again only after the person's pick, so it still shows Done
		let release = (): void => {};
		const released = new Promise<void>((resolve) => {
			release = resolve;
		});
		await page.route('**/invoke/query_rows', async (route) => {
			await released;
			await route.continue();
		});
		await workspace
			.agent()
			.replace('reading-list/piranesi.md', 'Status: Done', 'Status: Reading', 'Started again');

		await status.click();
		await page.getByRole('option', { name: 'To read' }).click();

		await expect(page.getByText("Couldn't change Status")).toBeVisible();
		release();
		await expect(status).toContainText('Reading');
		expect(await workspace.read('reading-list/piranesi.md')).toContain('Status: Reading\n');
	});

	test('should offer the typing back when an agent deletes the page while it saves', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click();
		await page.route(
			'**/invoke/save_page',
			async (route) => {
				await workspace.agent().call('delete_page', { path: 'garden-plan.md', reason: 'Tidy up' });
				await route.continue();
			},
			{ times: 1 }
		);
		await editor(page).getByText('Tomatoes along the fence.').click();
		await page.keyboard.press('End');
		await page.keyboard.type(' Beans.');

		await page.getByRole('button', { name: 'Write it again' }).click();
		await expectPage(workspace, 'garden-plan.md', {
			title: 'Garden plan',
			body: 'Tomatoes along the fence. Beans.\n'
		});
		await expect(editor(page)).toContainText('Beans.');
	});

	test('should delete a folder with an attachment and undo it', async ({ page, workspace }) => {
		// Bytes that aren't UTF-8, as in any image
		const photo = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0xff, 0xd8, 0x00, 0xfe]);
		await fs.mkdir(path.join(workspace.root, 'Trip'));
		await workspace.write('Trip/Packing.md', 'Tent\n');
		await fs.writeFile(path.join(workspace.root, 'Trip/photo.png'), photo);
		workspace.commit();
		await workspace.open(page);

		const item = sidebar(page).getByRole('treeitem', { name: 'Trip', exact: true });
		await clickOnHover(item, item.getByRole('button', { name: 'More' }));
		await page.getByRole('menuitem', { name: 'Move to Trash' }).click();
		await expect.poll(() => workspace.exists('Trip')).toBe(false);

		await page.getByRole('button', { name: 'Restore' }).click();
		await expect.poll(() => workspace.exists('Trip/Packing.md')).toBe(true);
		expect(await workspace.read('Trip/Packing.md')).toBe('Tent\n');
		// The attachment comes back byte for byte as it was deleted
		await expect.poll(() => workspace.exists('Trip/photo.png')).toBe(true);
		expect(await fs.readFile(path.join(workspace.root, 'Trip/photo.png'))).toEqual(photo);
	});

	test('should bring deleted pages back as they were deleted, once their toasts are dismissed', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);

		// A page made today, in no version yet
		await sidebar(page).getByRole('button', { name: 'New page' }).click();
		const title = page.getByRole('textbox', { name: 'Page title' });
		await expect(title).toHaveText('');
		await title.fill('Shopping list');
		await title.press('Enter');
		await expect.poll(() => workspace.exists('shopping-list.md')).toBe(true);
		await editor(page).click();
		await page.keyboard.type('Eggs and milk');
		await expect.poll(() => workspace.read('shopping-list.md').catch(() => '')).toContain('milk');
		const made = await workspace.read('shopping-list.md');
		expect(made).toMatch(/^---\ntitle: Shopping list\n/);
		// A page in the last version, with edits since
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click();
		await editor(page).getByText('Tomatoes along the fence.').click();
		await page.keyboard.press('End');
		await page.keyboard.type(' Beans.');
		const edited = '---\ntitle: Garden plan\n---\nTomatoes along the fence. Beans.\n';
		await expect.poll(() => workspace.read('garden-plan.md')).toBe(edited);

		await moveToTrash(page, 'Shopping list');
		await expect.poll(() => workspace.exists('shopping-list.md')).toBe(false);
		await moveToTrash(page, 'Garden plan');
		await expect.poll(() => workspace.exists('garden-plan.md')).toBe(false);
		// Their toasts' Restore is one way back; dismissed, the pages come back from Changes and Trash
		// By its label, since a toast behind the front one is hidden from the accessibility tree
		const dismiss = page.locator('button[aria-label="Dismiss"]');
		await expect(async () => {
			// Straight to each, since a toast behind the front one is covered by it
			for (const button of await dismiss.all()) {
				await button.dispatchEvent('click');
			}
			await expect(dismiss).toHaveCount(0, { timeout: 1000 });
		}).toPass();
		await expect(page.getByRole('button', { name: 'Restore' })).toHaveCount(0);

		// A page in the last version comes back from Changes
		await showChanges(page);
		const row = changesList(page)
			.getByRole('treeitem')
			.filter({ has: page.getByRole('button', { name: 'Garden plan', exact: true }) });
		await clickOnHover(row, row.getByRole('button', { name: 'Discard changes' }));
		await expect.poll(() => workspace.read('garden-plan.md').catch(() => '')).toBe(edited);
		// One never in a version is no change to it, so only Trash lists it
		await expect(
			changesList(page).getByRole('button', { name: 'Shopping list', exact: true })
		).toHaveCount(0);
		await sidebarTab(page, 'Pages').click();
		const trash = await openTrash(page);
		await trash
			.getByRole('listitem', { name: 'Shopping list', exact: true })
			.getByRole('button', { name: 'Restore' })
			.click();
		await expect.poll(() => workspace.read('shopping-list.md').catch(() => '')).toBe(made);
	});

	test('should edit a row that changed outside Kioku, keeping that change', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		const changed = '---\nStatus: Done\nAuthor: Susanna Clarke\nRating: 4\n---\n';
		await workspace.write('reading-list/piranesi.md', changed);

		const row = page.getByRole('row').filter({ hasText: 'Piranesi' });
		// The row shows the other app's rating, so the cell's edit is made from it
		await expect(row.locator('[data-property="Rating"]')).toHaveText('4');
		await row.locator('[data-property="Rating"]').click();
		await page.keyboard.press('Meta+a');
		await page.keyboard.type('5');
		await page.keyboard.press('Enter');
		await expect
			.poll(() => workspace.read('reading-list/piranesi.md'))
			.toBe(changed.replace('Rating: 4', 'Rating: 5'));
	});
});
