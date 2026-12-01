import fs from 'node:fs/promises';
import path from 'node:path';
import {
	changesList,
	clickOnHover,
	editor,
	expect,
	invoke,
	settled,
	showChanges,
	sidebar,
	sidebarTab,
	test,
	windowTabs
} from './test';

test.describe('pages', () => {
	test('should leave the file unchanged when opening a page', async ({ page, workspace }) => {
		const before = await workspace.read('Welcome.md');
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Welcome' }).click();
		await expect(editor(page)).toContainText('one jar of marmalade');

		// A save the open made would have been made by now
		await settled(page);
		expect(await workspace.read('Welcome.md')).toBe(before);
		// Nothing waits for the person: Versions carries no dot
		await expect(sidebarTab(page, 'Versions').locator('[data-state]')).toHaveCount(0);
		await showChanges(page);
		await expect(changesList(page).getByRole('treeitem')).toHaveCount(0);
	});

	test('should save typing to disk and into a version', async ({ page, workspace }) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click();
		await editor(page).getByText('Tomatoes along the fence.').click();
		await page.keyboard.press('End');
		await page.keyboard.type(' Beans by the shed.');
		await expect
			.poll(() => workspace.read('Garden plan.md'))
			.toBe('Tomatoes along the fence. Beans by the shed.\n');

		const panel = await showChanges(page);
		await expect(
			changesList(page).getByRole('button', { name: 'Garden plan', exact: true })
		).toBeVisible();
		await panel.getByRole('button', { name: 'Save version' }).click();

		await expect
			.poll(() => workspace.versions())
			.toEqual(['Edited Garden plan', 'Create workspace']);
		// Back at the pages, the page's row no longer has a dot
		await sidebarTab(page, 'Home').click();
		await expect(
			sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).locator('[data-state]')
		).toBeHidden();
	});

	test('should create, rename and delete a page', async ({ page, workspace }) => {
		await workspace.open(page);
		await sidebar(page).getByRole('button', { name: 'New page' }).click();
		const title = page.getByRole('textbox', { name: 'Page title' });
		await expect(title).toHaveValue('');
		await expect.poll(() => workspace.exists('Untitled.md')).toBe(true);

		await title.fill('Shopping list');
		await title.press('Enter');
		await expect.poll(() => workspace.exists('Shopping list.md')).toBe(true);
		expect(await workspace.exists('Untitled.md')).toBe(false);
		const item = sidebar(page).getByRole('treeitem', { name: 'Shopping list' });
		await expect(item).toBeVisible();

		// Moving to Trash happens at once, as in Notion: "Moved to Trash", and the toast's Restore brings the page back
		await item.hover();
		await item.getByRole('button', { name: 'More' }).click();
		await page.getByRole('menuitem', { name: 'Move to Trash' }).click();
		await expect.poll(() => workspace.exists('Shopping list.md')).toBe(false);
		await expect(item).toBeHidden();
		// The toast uses the menu's words, as Notion's does, and names the page
		await expect(page.getByText('Moved “Shopping list” to Trash', { exact: true })).toBeVisible();
		await page.getByRole('button', { name: 'Restore' }).click();
		await expect.poll(() => workspace.exists('Shopping list.md')).toBe(true);
		await expect(item).toBeVisible();
		// Restore is the step's undo, so ⌘⇧Z moves it to Trash again, as after ⌘Z
		await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
		await page.keyboard.press('Meta+Shift+z');
		await expect.poll(() => workspace.exists('Shopping list.md')).toBe(false);
	});

	test('should name pages from odd titles as agents and imports name them', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		const title = page.getByRole('textbox', { name: 'Page title' });
		const newPage = async (): Promise<void> => {
			await sidebar(page).getByRole('button', { name: 'New page' }).click();
			await expect(title).toBeFocused();
		};

		// `:` and `/` stay as lookalikes a file name holds, so the title reads as typed; a character no name can hold
		// becomes a space, and a quiet note says so rather than losing it without a word
		await newPage();
		await expect.poll(() => workspace.exists('Untitled.md')).toBe(true);
		await title.fill('Trip: Lisbon / Porto?');
		await title.press('Enter');
		await expect.poll(() => workspace.exists('Trip\uA789 Lisbon \u2215 Porto.md')).toBe(true);
		await expect(title).toHaveValue('Trip\uA789 Lisbon \u2215 Porto');
		await expect(page.getByText("A title can't hold “?”, so it became a space")).toBeVisible();

		// A title too long for a file name is cut, at a whole character
		await newPage();
		await title.fill('Ä'.repeat(150));
		await title.press('Enter');
		const long = 'Ä'.repeat(100);
		await expect.poll(() => workspace.exists(`${long}.md`)).toBe(true);
		await expect(sidebar(page).getByRole('treeitem', { name: long, exact: true })).toBeVisible();

		// A copy, and a new page beside an untitled one, get ` 2`
		await page.getByRole('button', { name: 'Page actions' }).click();
		await page.getByRole('menuitem', { name: 'Duplicate' }).click();
		await expect.poll(() => workspace.exists(`${long} 2.md`)).toBe(true);
		await expect(title).toHaveValue(`${long} 2`);
		await newPage();
		await expect.poll(() => workspace.exists('Untitled.md')).toBe(true);
		await newPage();
		await expect.poll(() => workspace.exists('Untitled 2.md')).toBe(true);
	});

	test('should save today’s page opened with ⌘J when its repeat makes it before the first edit', async ({
		page,
		workspace
	}) => {
		// No fixed clock: the editor's change events are debounced by the time
		const now = new Date();
		const pad = (n: number): string => String(n).padStart(2, '0');
		const day = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
		const today = `Journal/${day}.md`;
		// Due only from a minute before midnight, so ⌘J opens it before it is made
		await fs.mkdir(path.join(workspace.root, 'Journal'));
		await workspace.write(
			'Journal/database.yaml',
			'properties:\n  - name: Date\n    type: date\ntemplates:\n  repeat:\n    - template: Daily\n      every: day\n      at: "23:59"\n'
		);
		await fs.mkdir(path.join(workspace.root, 'Templates', 'Journal'));
		await workspace.write('Templates/Journal/Daily.md', '## What happened\n');
		workspace.commit();
		await workspace.open(page);
		await expect(sidebar(page).getByRole('button', { name: 'Search' })).toBeVisible();
		await page.keyboard.press('Meta+j');
		await editor(page).getByText('What happened').click();
		await page.keyboard.press('End');
		expect(await workspace.exists(today)).toBe(false);

		// The repeat comes due while the page waits in memory, as at its time, through `kioku mcp` or a pull
		await invoke('run_repeats', { rootPath: workspace.root, now: `${day}T23:59` });
		await expect.poll(() => workspace.exists(today)).toBe(true);
		await page.keyboard.type('Slept well');

		await expect.poll(() => workspace.read(today)).toContain('Slept well');
		expect(await workspace.read(today)).toMatch(
			/^---\nDate: \d{4}-\d{2}-\d{2}\n---\n## What happened/
		);
		await expect(page.getByText("Couldn't save this page")).toBeHidden();
	});

	test('should start a new page with its title empty and focused, and Enter going on in its text', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('button', { name: 'New page' }).click();
		const title = page.getByRole('textbox', { name: 'Page title' });
		// Like Notion: no title yet, "New page" as the placeholder and as its name in the sidebar and its tab, and the
		// caret in it
		await expect(title).toHaveValue('');
		await expect(title).toHaveAttribute('placeholder', 'New page');
		await expect(title).toBeFocused();
		await expect.poll(() => workspace.exists('Untitled.md')).toBe(true);
		await expect(sidebar(page).getByRole('treeitem', { name: 'New page' })).toBeVisible();
		await expect(windowTabs(page).filter({ hasText: 'New page' })).toHaveCount(1);

		await page.keyboard.type('Packing list');
		await page.keyboard.press('Enter');
		await expect(editor(page)).toBeFocused();
		await page.keyboard.type('Socks and a towel');
		await expect
			.poll(() => workspace.read('Packing list.md').catch(() => ''))
			.toBe('Socks and a towel\n');
		expect(await workspace.exists('Untitled.md')).toBe(false);

		// Back in the title, Enter starts a text line above the first block; an emptied title is Untitled again
		await title.fill('');
		await title.press('Enter');
		await expect.poll(() => workspace.exists('Untitled.md')).toBe(true);
		await expect(title).toHaveValue('');
		await expect(editor(page)).toBeFocused();
		await page.keyboard.type('Pack tonight');
		await expect
			.poll(() => workspace.read('Untitled.md'))
			.toBe('Pack tonight\n\nSocks and a towel\n');
	});

	test('should give keys typed right after ⌘N to the new page, never to the page left', async ({
		page,
		workspace
	}) => {
		const before = await workspace.read('Garden plan.md');
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click();
		await editor(page).getByText('Tomatoes along the fence.').click();
		await page.keyboard.press('End');

		// No waits: the new page's file isn't written yet as the keys come
		await page.keyboard.press('Meta+n');
		await page.keyboard.type('Packing list');
		await page.keyboard.press('Enter');
		await page.keyboard.type('Socks and a towel');

		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveValue('Packing list');
		await expect
			.poll(() => workspace.read('Packing list.md').catch(() => ''))
			.toBe('Socks and a towel\n');
		expect(await workspace.exists('Untitled.md')).toBe(false);
		// Typing that reached the page left would be on disk by now
		await settled(page);
		expect(await workspace.read('Garden plan.md')).toBe(before);
	});

	test('should apply Markdown shortcuts and the / menu to keys typed right after a new page’s title', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click();

		// No waits, as a person types on through the title's Enter, which renames the page
		await page.keyboard.press('Meta+n');
		await page.keyboard.type('Weekend');
		await page.keyboard.press('Enter');
		await page.keyboard.type('## Plan');
		await page.keyboard.press('Enter');
		await page.keyboard.type('/todo');
		await page.keyboard.press('Enter');
		await page.keyboard.type('Buy seeds');

		await expect(editor(page).locator('[data-kind="heading"]', { hasText: 'Plan' })).toBeVisible();
		await expect
			.poll(() => workspace.read('Weekend.md').catch(() => ''))
			.toBe('## Plan\n\n- [ ] Buy seeds\n');
		expect(await workspace.exists('Untitled.md')).toBe(false);
	});

	test('should show a new page’s title in its tab and the sidebar as it is typed', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('button', { name: 'New page' }).click();
		await expect(page.getByRole('textbox', { name: 'Page title' })).toBeFocused();
		await page.keyboard.type('Packing list');

		// The title still has the caret, so the file is still Untitled, as Notion names it everywhere at once
		await expect(windowTabs(page).filter({ hasText: 'Packing list' })).toHaveCount(1);
		await expect(sidebar(page).getByRole('treeitem', { name: 'Packing list' })).toBeVisible();
		await expect(windowTabs(page).filter({ hasText: 'New page' })).toHaveCount(0);
		await expect(sidebar(page).getByRole('treeitem', { name: 'New page' })).toHaveCount(0);
		expect(await workspace.exists('Untitled.md')).toBe(true);

		await page.keyboard.press('Enter');
		await expect.poll(() => workspace.exists('Packing list.md')).toBe(true);
		await expect(sidebar(page).getByRole('treeitem', { name: 'Packing list' })).toBeVisible();
		await expect(sidebar(page).getByRole('treeitem', { name: 'New page' })).toHaveCount(0);
	});

	test('should rename a page with its panel open without an error', async ({ page, workspace }) => {
		const errors: string[] = [];
		page.on('console', (message) => {
			if (message.type() === 'error') {
				errors.push(message.text());
			}
		});
		page.on('response', (response) => {
			if (response.status() >= 500) {
				errors.push(`${response.status()} ${response.url()}`);
			}
		});
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click();
		await page.keyboard.press('Meta+Shift+i');
		await expect(page.getByRole('complementary', { name: 'Page panel' })).toBeVisible();

		await page.keyboard.press('Meta+n');
		await page.keyboard.type('Shed repairs');
		await page.keyboard.press('Enter');
		await page.keyboard.type('Fix the door');
		await expect
			.poll(() => workspace.read('Shed repairs.md').catch(() => ''))
			.toBe('Fix the door\n');
		await page.keyboard.press('Meta+n');
		await page.keyboard.type('Roof');
		await page.keyboard.press('Enter');
		await expect.poll(() => workspace.exists('Roof.md')).toBe(true);
		// The panel's reads and the change list after the renames
		await settled(page);
		expect(errors).toEqual([]);
	});

	test('should open today’s page with ⌘J without a caret, so keys typed at once reach no page', async ({
		page,
		workspace
	}) => {
		const now = new Date();
		const pad = (n: number): string => String(n).padStart(2, '0');
		const today = `Journal/${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.md`;
		await fs.mkdir(path.join(workspace.root, 'Journal'));
		await workspace.write(
			'Journal/database.yaml',
			'properties:\n  - name: Date\n    type: date\ntemplates:\n  repeat:\n    - template: Daily\n      every: day\n'
		);
		// Longer than the window and ending in code, where a caret at the page's end once took the keys out of sight
		const lines = Array.from({ length: 60 }, (_, i) => `Line ${i + 1}`).join('\n\n');
		await fs.mkdir(path.join(workspace.root, 'Templates', 'Journal'));
		await workspace.write(
			'Templates/Journal/Daily.md',
			`${lines}\n\n- [ ] Check the \`Quick Notes\`\n`
		);
		workspace.commit();
		const garden = await workspace.read('Garden plan.md');
		await workspace.open(page);
		await expect.poll(() => workspace.exists(today)).toBe(true);
		const before = await workspace.read(today);
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click();
		await editor(page).getByText('Tomatoes along the fence.').click();

		// No waits, as a person types right after ⌘J
		await page.keyboard.press('Meta+j');
		await page.keyboard.type('zz');
		await expect(page.getByRole('heading', { level: 1 })).toContainText(String(now.getFullYear()));
		await expect(editor(page)).not.toBeFocused();
		// Keys that reached either page would be on disk by now
		await settled(page);
		expect(await workspace.read(today)).toBe(before);
		expect(await workspace.read('Garden plan.md')).toBe(garden);
	});

	test('should mention a date in the title, naming the file by it and showing Today', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('button', { name: 'New page' }).click();
		const title = page.getByRole('textbox', { name: 'Page title' });
		await expect(title).toBeFocused();
		await page.keyboard.type('Plan @tod');
		await page
			.getByRole('listbox', { name: 'Mention' })
			.getByRole('option', { name: 'Today' })
			.click();
		const today = await page.evaluate(() => {
			const now = new Date();
			const pad = (n: number): string => String(n).padStart(2, '0');
			return `${String(now.getFullYear())}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
		});
		await expect(title).toHaveValue(`Plan ${today}`);
		await page.keyboard.press('Enter');
		await expect.poll(() => workspace.exists(`Plan ${today}.md`)).toBe(true);
		await expect(title).toHaveValue('Plan Today');
	});

	test('should keep the caret in the text when a click there renames the page', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click();
		const title = page.getByRole('textbox', { name: 'Page title' });
		await title.fill('Allotment');
		await editor(page).getByText('Tomatoes along the fence.').click();
		await expect.poll(() => workspace.exists('Allotment.md')).toBe(true);
		await expect(title).toHaveValue('Allotment');
		await expect(editor(page)).toBeFocused();
		await page.keyboard.press('End');
		await page.keyboard.type(' Beans.');
		await expect
			.poll(() => workspace.read('Allotment.md'))
			.toBe('Tomatoes along the fence. Beans.\n');
	});

	test('should give a page an icon and a cover in its frontmatter', async ({ page, workspace }) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click();
		await page.getByRole('textbox', { name: 'Page title' }).hover();
		await page.getByRole('button', { name: 'Add icon' }).click();
		await expect.poll(() => workspace.read('Garden plan.md')).toMatch(/^---\nicon: .+\n---\n/);

		// Matches Notion: the picker opens on the icon Add icon picked, to choose another
		await expect(page.getByRole('searchbox', { name: 'Filter emoji' })).toBeFocused();
		await page.getByRole('searchbox', { name: 'Filter emoji' }).fill('seedling');
		await page.getByRole('gridcell', { name: 'Seedling' }).click();
		await expect
			.poll(() => workspace.read('Garden plan.md'))
			.toBe('---\nicon: 🌱\n---\nTomatoes along the fence.\n');
		// The sidebar and the breadcrumb show it too
		await expect(sidebar(page).getByRole('treeitem', { name: 'Garden plan' })).toContainText('🌱');

		await page.getByRole('textbox', { name: 'Page title' }).hover();
		await page.getByRole('button', { name: 'Add cover' }).click();
		await expect.poll(() => workspace.read('Garden plan.md')).toMatch(/\ncover: \w+\n/);
		// The icon sits over the cover's bottom edge, drawn on top of it, as in Notion
		const icon = page.getByRole('button', { name: 'Change icon' });
		const box = await icon.boundingBox();
		expect(box).not.toBeNull();
		if (box != null) {
			const atTop = await page.evaluate(
				({ x, y }) => document.elementFromPoint(x, y)?.closest('button')?.ariaLabel ?? null,
				{ x: box.x + box.width / 2, y: box.y + 8 }
			);
			expect(atTop).toBe('Change icon');
		}
		await page.getByRole('button', { name: 'Remove' }).click({ force: true });
		await expect
			.poll(() => workspace.read('Garden plan.md'))
			.toBe('---\nicon: 🌱\n---\nTomatoes along the fence.\n');
	});

	test('should reposition an image cover with the keys, and set a cover from an https link only', async ({
		page,
		workspace
	}) => {
		// A 1×1 PNG, so a cover's width shows only a slice of its height
		const png = Buffer.from(
			'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
			'base64'
		);
		await fs.mkdir(path.join(workspace.root, 'Garden plan'), { recursive: true });
		await fs.writeFile(path.join(workspace.root, 'Garden plan/beds.png'), png);
		await workspace.write(
			'Garden plan.md',
			'---\ncover: Garden plan/beds.png\n---\nTomatoes along the fence.\n'
		);
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click();
		const cover = page.locator('.group\\/cover');

		// Matches Notion: Reposition, then Save position; ↑ and ↓ move it as a drag does
		await clickOnHover(cover, page.getByRole('button', { name: 'Reposition' }));
		await expect(page.getByText('Drag image to reposition')).toBeVisible();
		await page.keyboard.press('ArrowDown');
		await page.keyboard.press('ArrowDown');
		await page.getByRole('button', { name: 'Save position' }).click();
		await expect
			.poll(() => workspace.read('Garden plan.md'))
			.toBe(
				'---\ncover: Garden plan/beds.png\ncover_position: 0.4\n---\nTomatoes along the fence.\n'
			);

		// A link replaces the cover, and its place starts in the middle again; only https loads in the window
		await clickOnHover(cover, page.getByRole('button', { name: 'Change cover' }));
		const link = page.getByRole('textbox', { name: 'Image link' });
		await link.fill('http://127.0.0.1:9/beds.png');
		await page.getByRole('button', { name: 'Add', exact: true }).click();
		await expect(page.getByText('Use a link that starts with https://')).toBeVisible();
		await link.fill('https://127.0.0.1:9/beds.png');
		await page.getByRole('button', { name: 'Add', exact: true }).click();
		await expect
			.poll(() => workspace.read('Garden plan.md'))
			.toBe('---\ncover: https://127.0.0.1:9/beds.png\n---\nTomatoes along the fence.\n');
	});

	test('should show the old title everywhere once ⌘Z takes a typed rename back', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan', exact: true }).click();
		const title = page.getByRole('textbox', { name: 'Page title' });
		await expect(title).toHaveValue('Garden plan');
		await title.click();
		await page.keyboard.press('End');
		await page.keyboard.type(': spring');
		await page.keyboard.press('Escape');
		await expect.poll(() => workspace.exists('Garden plan\uA789 spring.md')).toBe(true);

		await page.keyboard.press('Meta+z');
		await expect.poll(() => workspace.exists('Garden plan.md')).toBe(true);
		await expect(title).toHaveValue('Garden plan');
		await expect(windowTabs(page).filter({ hasText: 'Garden plan' })).toHaveText('Garden plan');
		await expect(
			page.getByRole('navigation', { name: 'Breadcrumb' }).getByText('Garden plan', { exact: true })
		).toBeVisible();
		await expect(sidebar(page).getByRole('treeitem', { name: 'Garden plan', exact: true })).toBeVisible();
		await expect(page.getByText('spring')).toHaveCount(0);
	});
});
