import fs from 'node:fs/promises';
import path from 'node:path';
import type { Locator } from '@playwright/test';
import {
	changesList,
	clickOnHover,
	editor,
	expect,
	expectPage,
	holdCalls,
	png,
	settled,
	showChanges,
	sidebar,
	sidebarTab,
	test,
	windowTabs
} from '../test';

test.describe('pages', () => {
	test('should leave the file unchanged when opening a page', async ({ page, workspace }) => {
		const before = await workspace.read('welcome.md');
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Welcome' }).click();
		await expect(editor(page)).toContainText('one jar of marmalade');

		// A save the open made would have been made by now
		await settled(page);
		expect(await workspace.read('welcome.md')).toBe(before);
		// Nothing waits for the person: Versions carries no dot
		await expect(sidebarTab(page, 'Versions').locator('[data-state]')).toHaveCount(0);
		await showChanges(page);
		await expect(changesList(page).getByRole('treeitem')).toHaveCount(0);
	});

	test('should show a page a link in a page opens at once, read as the button went down on the link', async ({
		page,
		workspace
	}) => {
		await workspace.write('trips.md', '---\ntitle: Trips\n---\nWhere we went.\n');
		await workspace.write('plans.md', '---\ntitle: Plans\n---\nSee [[Trips]] first.\n');
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Plans' }).click();
		const link = editor(page).locator('a[data-type="wikilink"]', { hasText: 'Trips' });
		await link.hover();
		await page.mouse.down();
		await settled(page, 0);
		const release = await holdCalls(page, 'read_page');
		await page.mouse.up();
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveText('Trips');
		await expect(editor(page)).toContainText('Where we went.');
		release();
	});

	test('should show a page at once when opened again or pressed in the sidebar, and read it again behind', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		const tree = sidebar(page);
		const title = page.getByRole('textbox', { name: 'Page title' });

		// Pressed: the page is read as the button goes down, so the click shows it without waiting for a read
		const row = tree.getByRole('treeitem', { name: 'Garden plan' });
		await row.hover();
		await page.mouse.down();
		await settled(page, 0);
		const releaseFirst = await holdCalls(page, 'read_page');
		await page.mouse.up();
		await expect(title).toHaveText('Garden plan');
		await expect(editor(page)).toContainText('Tomatoes along the fence.');
		releaseFirst();
		await page.unroute('**/invoke/read_page');

		// Opened again: the page as it was read last shows at once
		await tree.getByRole('treeitem', { name: 'Welcome' }).click();
		await expect(editor(page)).toContainText('one jar of marmalade');
		await settled(page);
		const release = await holdCalls(page, 'read_page');
		await tree.getByRole('treeitem', { name: 'Garden plan' }).click();
		await expect(title).toHaveText('Garden plan');
		await expect(editor(page)).toContainText('Tomatoes along the fence.');

		// Its file is read again behind it, so a change since shows once the read answers
		await workspace.write('garden-plan.md', '---\ntitle: Garden plan\n---\nBeans by the shed.\n');
		release();
		await expect(editor(page)).toContainText('Beans by the shed.');
	});

	test('should save typing to disk and into a version @smoke', async ({ page, workspace }) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click();
		await editor(page).getByText('Tomatoes along the fence.').click();
		await page.keyboard.press('End');
		await page.keyboard.type(' Beans by the shed.');
		await expectPage(workspace, 'garden-plan.md', {
			title: 'Garden plan',
			body: 'Tomatoes along the fence. Beans by the shed.\n'
		});

		await showChanges(page);
		await expect(
			changesList(page).getByRole('button', { name: 'Garden plan', exact: true })
		).toBeVisible();
		await sidebar(page).getByRole('button', { name: 'Save version' }).click();

		await expect
			.poll(() => workspace.versions())
			.toEqual(['Edited Garden plan', 'Create workspace']);
		// Back at the pages, the page's row no longer has a dot
		await sidebarTab(page, 'Pages').click();
		await expect(
			sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).locator('[data-state]')
		).toBeHidden();
	});

	test('should create, rename and delete a page @smoke', async ({ page, workspace }) => {
		await workspace.open(page);
		await sidebar(page).getByRole('button', { name: 'New page' }).click();
		const title = page.getByRole('textbox', { name: 'Page title' });
		await expect(title).toHaveText('');
		await expect.poll(() => workspace.exists('untitled.md')).toBe(true);

		// The new page's title takes the keys once it is ready, as typing right after New page does
		await expect(title).toBeFocused();
		await title.fill('Shopping list');
		await title.press('Enter');
		await expect.poll(() => workspace.exists('shopping-list.md')).toBe(true);
		expect(await workspace.exists('untitled.md')).toBe(false);
		const item = sidebar(page).getByRole('treeitem', { name: 'Shopping list' });
		await expect(item).toBeVisible();
		// The rename's answer and the tree read after it, which redraw the row, are done before its menu opens
		await settled(page);

		// Moving to Trash happens at once, as in Notion: "Moved to Trash", and the toast's Restore brings the page back
		await clickOnHover(item, item.getByRole('button', { name: 'More' }));
		await page.getByRole('menuitem', { name: 'Move to Trash' }).click();
		await expect.poll(() => workspace.exists('shopping-list.md')).toBe(false);
		await expect(item).toBeHidden();
		// The toast uses the menu's words, as Notion's does, and names the page
		await expect(page.getByText('Moved “Shopping list” to Trash', { exact: true })).toBeVisible();
		await page.getByRole('button', { name: 'Restore' }).click();
		await expect.poll(() => workspace.exists('shopping-list.md')).toBe(true);
		await expect(item).toBeVisible();
		// Restore is the step's undo, so ⌘⇧Z moves it to Trash again, as after ⌘Z
		await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
		await page.keyboard.press('Meta+Shift+z');
		await expect.poll(() => workspace.exists('shopping-list.md')).toBe(false);
	});

	test('should name a page by its title and keep the title as typed', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		const title = page.getByRole('textbox', { name: 'Page title' });
		const newPage = async (): Promise<void> => {
			await sidebar(page).getByRole('button', { name: 'New page' }).click();
			await expect(title).toBeFocused();
		};

		// An untitled page is `untitled.md` with an empty `title:`
		await newPage();
		await expect.poll(() => workspace.exists('untitled.md')).toBe(true);
		await expectPage(workspace, 'untitled.md', { title: '', body: '' });

		// Its title takes every character typed, and the file follows it, named as kioku-format names files
		await title.fill('Trip: Lisbon / Porto?');
		await title.press('Enter');
		await expect.poll(() => workspace.pathOf('Trip: Lisbon / Porto?')).not.toBeNull();
		const file = (await workspace.pathOf('Trip: Lisbon / Porto?')) ?? '';
		// The rename moves the file, then writes its title, so the title is polled for
		await expectPage(workspace, file, { title: 'Trip: Lisbon / Porto?', body: '' });
		expect(await workspace.exists('untitled.md')).toBe(false);
		await expect(title).toHaveText('Trip: Lisbon / Porto?');
		await expect(
			sidebar(page).getByRole('treeitem', { name: 'Trip: Lisbon / Porto?', exact: true })
		).toBeVisible();
	});

	test('should rename the file when the title changes and keep the links to it working', async ({
		page,
		workspace
	}) => {
		await workspace.write(
			'notes.md',
			'---\ntitle: Notes\n---\nSee [[garden-plan]] and [[Garden plan|the plan]].\n'
		);
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan', exact: true }).click();
		const title = page.getByRole('textbox', { name: 'Page title' });
		await expect(title).toHaveText('Garden plan');

		await title.fill('Allotment');
		await title.press('ArrowDown');

		// The file and its links follow the title in one change. Its files land one after another, the moved file
		// before its new title, so each is waited for rather than read once after the first
		await expect.poll(() => workspace.exists('allotment.md')).toBe(true);
		expect(await workspace.exists('garden-plan.md')).toBe(false);
		await expectPage(workspace, 'allotment.md', {
			title: 'Allotment',
			body: 'Tomatoes along the fence.\n'
		});
		await expectPage(workspace, 'notes.md', {
			title: 'Notes',
			body: 'See [[allotment]] and [[allotment|the plan]].\n'
		});

		// The link opens the page under its new name
		await sidebar(page).getByRole('treeitem', { name: 'Notes' }).click();
		await editor(page).getByRole('link', { name: 'the plan' }).click();
		await expect(title).toHaveText('Allotment');
		await expect(editor(page)).toContainText('Tomatoes along the fence.');
	});

	test('should keep a day typed as text in a title as text, never in words', async ({
		page,
		workspace
	}) => {
		await workspace.write('2026-12-01.md', '---\ntitle: "2026-12-01"\n---\nPacked the van.\n');
		workspace.commit();
		await page.clock.setFixedTime(new Date('2026-12-02T10:00:00'));
		await workspace.open(page);
		// Only a date mention reads as a day in words; a title that is a day's text reads as written everywhere
		await sidebar(page).getByRole('treeitem', { name: '2026-12-01', exact: true }).click();
		const title = page.getByRole('textbox', { name: 'Page title' });
		await expect(title).toHaveText('2026-12-01');
		await expect(title.getByRole('button', { name: /^Date / })).toHaveCount(0);
		await expect(windowTabs(page).filter({ hasText: '2026-12-01' })).toBeVisible();
		await expect(sidebar(page).getByRole('treeitem', { name: 'Yesterday' })).toHaveCount(0);
	});

	test('should show a leading heading from another tool as the title once, and move it into title: when retitled', async ({
		page,
		workspace
	}) => {
		await workspace.write('project-notes.md', '# Project\n\nInstall with `make`.\n');
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Project', exact: true }).click();

		// The heading is the title, so the text doesn't show it again
		const title = page.getByRole('textbox', { name: 'Page title' });
		await expect(title).toHaveText('Project');
		await expect(editor(page)).toContainText('Install with make.');
		await expect(editor(page).getByRole('heading', { name: 'Project' })).toHaveCount(0);

		await title.fill('Project tools');
		await title.press('ArrowDown');
		// The file takes its new name before its title is written
		await expect
			.poll(() => workspace.read('project-tools.md').catch(() => null))
			.toBe('---\ntitle: Project tools\n---\nInstall with `make`.\n');
		await expect(editor(page)).toContainText('Install with make.');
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
		await expect(title).toHaveText('');
		await expect(title).toHaveAttribute('data-placeholder', 'New page');
		await expect(title).toBeFocused();
		await expect.poll(() => workspace.exists('untitled.md')).toBe(true);
		await expect(sidebar(page).getByRole('treeitem', { name: 'New page' })).toBeVisible();
		await expect(windowTabs(page).filter({ hasText: 'New page' })).toHaveCount(1);

		await page.keyboard.type('Packing list');
		await page.keyboard.press('Enter');
		await expect(editor(page)).toBeFocused();
		await page.keyboard.type('Socks and a towel');
		await expectPage(workspace, 'packing-list.md', {
			title: 'Packing list',
			body: 'Socks and a towel\n'
		});
		expect(await workspace.exists('untitled.md')).toBe(false);

		// Back in the title, Enter starts a text line above the first block; an emptied title is untitled again
		await title.click();
		await page.keyboard.press('Meta+a');
		await page.keyboard.press('Backspace');
		await expect(title).toHaveText('');
		await title.press('Enter');
		await expect.poll(() => workspace.exists('untitled.md')).toBe(true);
		await expect(title).toHaveText('');
		await expect(editor(page)).toBeFocused();
		await page.keyboard.type('Pack tonight');
		await expectPage(workspace, 'untitled.md', {
			title: '',
			body: 'Pack tonight\n\nSocks and a towel\n'
		});
	});

	test('should give keys typed right after ⌘N to the new page, with its shortcuts and / menu, never to the page left', async ({
		page,
		workspace
	}) => {
		const before = await workspace.read('garden-plan.md');
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click();
		await editor(page).getByText('Tomatoes along the fence.').click();
		await page.keyboard.press('End');

		// No waits: the new page's file isn't written yet as the keys come, and the title's Enter renames it as a
		// person types on, through a Markdown shortcut and the / menu
		await page.keyboard.press('Meta+n');
		await page.keyboard.type('Packing list');
		await page.keyboard.press('Enter');
		await page.keyboard.type('## Plan');
		await page.keyboard.press('Enter');
		await page.keyboard.type('/todo');
		await page.keyboard.press('Enter');
		await page.keyboard.type('Socks and a towel');

		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveText('Packing list');
		await expect(editor(page).locator('[data-kind="heading"]', { hasText: 'Plan' })).toBeVisible();
		await expectPage(workspace, 'packing-list.md', {
			title: 'Packing list',
			body: '## Plan\n\n- [ ] Socks and a towel\n'
		});
		expect(await workspace.exists('untitled.md')).toBe(false);
		// Typing that reached the page left would be on disk by now
		await settled(page);
		expect(await workspace.read('garden-plan.md')).toBe(before);
	});

	test('should show a new page’s title in its tab and the sidebar as it is typed', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('button', { name: 'New page' }).click();
		await expect(page.getByRole('textbox', { name: 'Page title' })).toBeFocused();
		await page.keyboard.type('Packing list');

		// The title still has the caret, so the file is still untitled, as Notion names it everywhere at once
		await expect(windowTabs(page).filter({ hasText: 'Packing list' })).toHaveCount(1);
		await expect(sidebar(page).getByRole('treeitem', { name: 'Packing list' })).toBeVisible();
		await expect(windowTabs(page).filter({ hasText: 'New page' })).toHaveCount(0);
		await expect(sidebar(page).getByRole('treeitem', { name: 'New page' })).toHaveCount(0);
		expect(await workspace.exists('untitled.md')).toBe(true);

		await page.keyboard.press('Enter');
		await expect.poll(() => workspace.exists('packing-list.md')).toBe(true);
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
		await expectPage(workspace, 'shed-repairs.md', {
			title: 'Shed repairs',
			body: 'Fix the door\n'
		});
		await page.keyboard.press('Meta+n');
		await page.keyboard.type('Roof');
		await page.keyboard.press('Enter');
		await expect.poll(() => workspace.exists('roof.md')).toBe(true);
		// The panel's reads and the change list after the renames
		await settled(page);
		expect(errors).toEqual([]);
	});

	test('should open a page from search without a caret, so keys typed at once reach no page', async ({
		page,
		workspace
	}) => {
		const now = new Date();
		const pad = (n: number): string => String(n).padStart(2, '0');
		const today = `journal/${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.md`;
		await fs.mkdir(path.join(workspace.root, 'journal', '_templates'), { recursive: true });
		await workspace.write(
			'journal/database.yaml',
			'properties:\n  - name: Date\n    type: date\ntemplates:\n  repeat:\n    - template: daily\n      every: day\n'
		);
		// Longer than the window and ending in code, where a caret at the page's end once took the keys out of sight
		const lines = Array.from({ length: 60 }, (_, i) => `Line ${i + 1}`).join('\n\n');
		await workspace.write(
			'journal/_templates/daily.md',
			`---\ntitle: "@{{date}}"\n---\n${lines}\n\n- [ ] Check the \`Quick Notes\`\n`
		);
		workspace.commit();
		const garden = await workspace.read('garden-plan.md');
		await workspace.open(page);
		await expect.poll(() => workspace.exists(today)).toBe(true);
		const before = await workspace.read(today);
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click();
		await editor(page).getByText('Tomatoes along the fence.').click();

		await page.keyboard.press('Meta+k');
		const palette = page.getByRole('dialog', { name: 'Search' });
		await palette.getByRole('textbox', { name: 'Search pages or type a command' }).fill('Today');
		await expect(palette.getByRole('group', { name: 'Pages' })).toContainText('Today');
		// No waits, as a person types right after picking the page
		await page.keyboard.press('Enter');
		await page.keyboard.type('zz');
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveText('@Today');
		await expect(editor(page)).not.toBeFocused();
		// Keys that reached either page would be on disk by now
		await settled(page);
		expect(await workspace.read(today)).toBe(before);
		expect(await workspace.read('garden-plan.md')).toBe(garden);
	});

	test('should mention a date in the title as in the text: its chip, its picker, Backspace and the whole date on hover', async ({
		page,
		workspace
	}) => {
		await page.clock.setFixedTime(new Date('2026-12-03T10:00:00'));
		await workspace.open(page);
		await sidebar(page).getByRole('button', { name: 'New page' }).click();
		const title = page.getByRole('textbox', { name: 'Page title' });
		await expect(title).toBeFocused();

		// `@` opens the text's mention menu, and the day goes in as the text's chip, the whole date on hover
		await page.keyboard.type('Plan @tod');
		await page
			.getByRole('listbox', { name: 'Mention' })
			.getByRole('option', { name: 'Today' })
			.click();
		const chip = title.getByRole('button', { name: 'Date Today' });
		await expect(chip).toBeVisible();
		await expect(chip).toHaveAttribute('title', 'December 3, 2026');
		await expect(title).toHaveText(/^Plan @Today\s*$/);

		// The file is named by the day as written, and the sidebar and the tab say it in words
		await page.keyboard.press('Enter');
		await expectPage(workspace, 'plan-2026-12-03.md', { title: 'Plan @2026-12-03', body: '' });
		await expect(
			sidebar(page).getByRole('treeitem', { name: 'Plan Today', exact: true })
		).toBeVisible();
		await expect(windowTabs(page).filter({ hasText: 'Plan Today' })).toBeVisible();

		// A click on the chip opens the date picker on its day, and another day renames the page
		await chip.click();
		const field = page.getByRole('textbox', { name: 'Date', exact: true });
		await expect(field).toHaveValue('Dec 3, 2026');
		await page.getByRole('gridcell', { name: 'Dec 4, 2026', exact: true }).click();
		await expect(title.getByRole('button', { name: 'Date Tomorrow' })).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(field).toBeHidden();
		await page.keyboard.press('Escape');
		await expectPage(workspace, 'plan-2026-12-04.md', { title: 'Plan @2026-12-04', body: '' });
		await expect(
			sidebar(page).getByRole('treeitem', { name: 'Plan Tomorrow', exact: true })
		).toBeVisible();

		// Backspace right after the chip deletes the mention as one
		await title.click();
		await page.keyboard.press('End');
		await page.keyboard.press('Backspace');
		await expect(title.getByRole('button', { name: /^Date / })).toHaveCount(0);
		await expect(title).toHaveText(/^Plan\s*$/);
		await page.keyboard.press('Escape');
		await expectPage(workspace, 'plan.md', { title: 'Plan', body: '' });
	});

	test('should link a page in the title, its link showing the page’s title in the title, the sidebar and the tab', async ({
		page,
		workspace
	}) => {
		await workspace.write('garden-plan.md', '---\ntitle: Garden plan\n---\nBeds.\n');
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('button', { name: 'New page' }).click();
		const title = page.getByRole('textbox', { name: 'Page title' });
		await expect(title).toBeFocused();
		await page.keyboard.type('Review of [[gard');
		await page
			.getByRole('listbox', { name: 'Link to page' })
			.getByRole('option', { name: 'Garden plan' })
			.click();
		await expect(title.getByRole('link', { name: 'Garden plan' })).toBeVisible();
		await page.keyboard.press('Escape');

		// The link is written as the text writes one, and the page is named and shown by its words
		await expectPage(workspace, 'review-of-garden-plan.md', {
			title: 'Review of [[garden-plan]]',
			body: ''
		});
		await expect(
			sidebar(page).getByRole('treeitem', { name: 'Review of Garden plan', exact: true })
		).toBeVisible();
		await expect(windowTabs(page).filter({ hasText: 'Review of Garden plan' })).toBeVisible();

		// The link opens its page, as in the text
		await title.getByRole('link', { name: 'Garden plan' }).click();
		await expect(title).toHaveText('Garden plan');
	});

	test('should keep the caret in the text when a click there renames the page', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click();
		const title = page.getByRole('textbox', { name: 'Page title' });
		// The page shown before it may still hold the title field as the click lands
		await expect(title).toHaveText('Garden plan');
		await title.fill('Allotment');
		await editor(page).getByText('Tomatoes along the fence.').click();
		await expect.poll(() => workspace.exists('allotment.md')).toBe(true);
		await expect(title).toHaveText('Allotment');
		await expect(editor(page)).toBeFocused();
		await page.keyboard.press('End');
		await page.keyboard.type(' Beans.');
		await expectPage(workspace, 'allotment.md', {
			title: 'Allotment',
			body: 'Tomatoes along the fence. Beans.\n'
		});
	});

	test('should match Notion: jump the emoji picker to a category from its bar, marking the one in view, and hide the bar while searching', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click();
		await clickOnHover(
			page.getByRole('textbox', { name: 'Page title' }),
			page.getByRole('button', { name: 'Add icon' })
		);
		const filter = page.getByRole('searchbox', { name: 'Filter emoji' });
		await expect(filter).toBeFocused();
		const bar = page.getByRole('toolbar', { name: 'Emoji categories' });
		const category = (name: string): Locator => bar.getByRole('button', { name, exact: true });
		await expect(category('People')).toHaveAttribute('aria-current', 'true');

		// A click jumps the list to the category and marks it
		await category('Food & drink').click();
		await expect(page.getByRole('gridcell', { name: 'Grapes', exact: true })).toBeInViewport();
		await expect(category('Food & drink')).toHaveAttribute('aria-current', 'true');
		await expect(category('People')).not.toHaveAttribute('aria-current', 'true');

		// Scrolling marks the category in view
		await page
			.locator('[frimousse-viewport]')
			.evaluate((viewport) => (viewport.scrollTop = viewport.scrollHeight));
		await expect(category('Flags')).toHaveAttribute('aria-current', 'true');

		// From the keyboard: the bar is one Tab stop, the arrows move along it and Enter jumps
		await category('Flags').focus();
		await page.keyboard.press('ArrowLeft');
		await expect(category('Symbols')).toBeFocused();
		await page.keyboard.press('Enter');
		await expect(category('Symbols')).toHaveAttribute('aria-current', 'true');
		await expect(category('Symbols')).toHaveAttribute('tabindex', '0');

		// A search lists only matches, without the bar, and its matches still pick
		await filter.fill('seedling');
		await expect(bar).toBeHidden();
		await page.getByRole('gridcell', { name: 'Seedling' }).click();
		await expect.poll(() => workspace.read('garden-plan.md')).toMatch(/\nicon: 🌱\n/);
	});

	test('should give a page an icon and a cover in its frontmatter', async ({ page, workspace }) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click();
		await clickOnHover(
			page.getByRole('textbox', { name: 'Page title' }),
			page.getByRole('button', { name: 'Add icon' })
		);
		await expect
			.poll(() => workspace.read('garden-plan.md'))
			.toMatch(/^---\ntitle: Garden plan\nicon: .+\n---\n/);

		// Matches Notion: the picker opens on the icon Add icon picked, to choose another
		await expect(page.getByRole('searchbox', { name: 'Filter emoji' })).toBeFocused();
		await page.getByRole('searchbox', { name: 'Filter emoji' }).fill('seedling');
		await page.getByRole('gridcell', { name: 'Seedling' }).click();
		await expectPage(workspace, 'garden-plan.md', {
			title: 'Garden plan',
			properties: { icon: '🌱' },
			body: 'Tomatoes along the fence.\n'
		});
		// The sidebar and the breadcrumb show it too
		await expect(sidebar(page).getByRole('treeitem', { name: 'Garden plan' })).toContainText('🌱');

		await clickOnHover(
			page.getByRole('textbox', { name: 'Page title' }),
			page.getByRole('button', { name: 'Add cover' })
		);
		await expect.poll(() => workspace.read('garden-plan.md')).toMatch(/\ncover: \w+\n/);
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
		// The cover's own Remove, shown on hover beside Change cover, once the icon picker and its Remove are gone
		await expect(page.getByRole('searchbox', { name: 'Filter emoji' })).toBeHidden();
		await clickOnHover(
			page.getByRole('button', { name: 'Change cover' }),
			page.getByRole('button', { name: 'Remove', exact: true })
		);
		await expectPage(workspace, 'garden-plan.md', {
			title: 'Garden plan',
			properties: { icon: '🌱' },
			body: 'Tomatoes along the fence.\n'
		});
	});

	test('should show Add icon and Add cover in a line above a database’s title too, beside its icon or not', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list', exact: true }).click();
		const title = page.getByRole('textbox', { name: 'Database title' });
		const addCover = page.getByRole('button', { name: 'Add cover' });
		const isAbove = async (): Promise<boolean> => {
			const [button, line] = [await addCover.boundingBox(), await title.boundingBox()];
			return button != null && line != null && button.y + button.height <= line.y + 1;
		};
		await title.hover();
		await expect.poll(isAbove).toBe(true);
		await clickOnHover(title, page.getByRole('button', { name: 'Add icon' }));
		await page.keyboard.press('Escape');
		await expect(page.getByRole('button', { name: 'Change icon' })).toBeVisible();
		await expect.poll(isAbove).toBe(true);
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
		await fs.mkdir(path.join(workspace.root, 'garden-plan'), { recursive: true });
		await fs.writeFile(path.join(workspace.root, 'garden-plan/beds.png'), png);
		await workspace.write(
			'garden-plan.md',
			'---\ntitle: Garden plan\ncover: garden-plan/beds.png\n---\nTomatoes along the fence.\n'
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
			.poll(() => workspace.read('garden-plan.md'))
			.toBe(
				'---\ntitle: Garden plan\ncover: garden-plan/beds.png\ncover_position: 0.4\n---\nTomatoes along the fence.\n'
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
			.poll(() => workspace.read('garden-plan.md'))
			.toBe(
				'---\ntitle: Garden plan\ncover: https://127.0.0.1:9/beds.png\n---\nTomatoes along the fence.\n'
			);
	});

	test('should show the old title everywhere once ⌘Z takes a typed rename back', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan', exact: true }).click();
		const title = page.getByRole('textbox', { name: 'Page title' });
		await expect(title).toHaveText('Garden plan');
		await title.click();
		await page.keyboard.press('End');
		await page.keyboard.type(': spring');
		await page.keyboard.press('Escape');
		await expect.poll(() => workspace.exists('garden-plan-spring.md')).toBe(true);

		await page.keyboard.press('Meta+z');
		await expect.poll(() => workspace.exists('garden-plan.md')).toBe(true);
		await expect(title).toHaveText('Garden plan');
		await expect(windowTabs(page).filter({ hasText: 'Garden plan' })).toHaveText('Garden plan');
		await expect(
			page.getByRole('navigation', { name: 'Breadcrumb' }).getByText('Garden plan', { exact: true })
		).toBeVisible();
		await expect(
			sidebar(page).getByRole('treeitem', { name: 'Garden plan', exact: true })
		).toBeVisible();
		await expect(page.getByText('spring')).toHaveCount(0);
	});

	test('should upload an image as a page icon', async ({ page, workspace }) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click();
		await clickOnHover(
			page.getByRole('textbox', { name: 'Page title' }),
			page.getByRole('button', { name: 'Add icon' })
		);
		// The tabs are one Tab stop whose arrows choose a tab, each naming the panel it shows
		const emojiTab = page.getByRole('tab', { name: 'Emoji' });
		const uploadTab = page.getByRole('tab', { name: 'Upload' });
		await expect(emojiTab).toHaveAttribute('aria-selected', 'true');
		await expect(uploadTab).toHaveAttribute('tabindex', '-1');
		await emojiTab.focus();
		await page.keyboard.press('ArrowRight');
		await expect(uploadTab).toBeFocused();
		await expect(uploadTab).toHaveAttribute('aria-selected', 'true');
		const panel = page.getByRole('tabpanel', { name: 'Upload' });
		await expect(panel.getByRole('button', { name: 'Upload an image' })).toBeVisible();
		await expect(uploadTab).toHaveAttribute(
			'aria-controls',
			(await panel.getAttribute('id')) ?? ''
		);
		await page.keyboard.press('ArrowLeft');
		await expect(emojiTab).toHaveAttribute('aria-selected', 'true');
		await expect(page.getByRole('searchbox', { name: 'Filter emoji' })).toBeVisible();

		await uploadTab.click();
		await expect(page.getByRole('button', { name: 'Upload an image' })).toBeVisible();
		await page
			.getByLabel('Upload icon')
			.setInputFiles({ name: 'sprout.png', mimeType: 'image/png', buffer: png(1, 1) });

		await expect
			.poll(() => workspace.read('garden-plan.md'))
			.toContain('icon: garden-plan/sprout.png');
		expect(await workspace.exists('garden-plan/sprout.png')).toBe(true);
		// Shown as an image in the header and the sidebar
		await expect(page.getByRole('button', { name: 'Change icon' }).locator('img')).toBeVisible();
		await expect(
			sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).locator('img')
		).toBeVisible();
	});
});
