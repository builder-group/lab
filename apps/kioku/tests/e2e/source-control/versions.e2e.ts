import type { Page } from '@playwright/test';
import {
	box,
	changeRow,
	changesList,
	clickOnHover,
	editor,
	expect,
	expectPage,
	historyList,
	holdCalls,
	settled,
	showChanges,
	showHistory,
	shownPane,
	sidebar,
	sidebarTab,
	test,
	toasts,
	versionsPart,
	windowTabs
} from '../test';

/** Types at the end of a page's first paragraph, and waits until it is on disk */
async function typeOn(page: Page, title: string, first: string, text: string): Promise<void> {
	await sidebar(page).getByRole('treeitem', { name: title, exact: true }).click();
	await editor(page).getByText(first).click();
	await page.keyboard.press('End');
	await page.keyboard.type(text);
}

/** Shortens the idle break, which the development build reads when it checks for a break, as on focus */
async function setIdle(page: Page, idleMs: number): Promise<void> {
	await page.evaluate((ms) => {
		(window as { kiokuVersionTimers?: { idleMs: number } }).kiokuVersionTimers = { idleMs: ms };
		window.dispatchEvent(new Event('focus'));
	}, idleMs);
}

test.describe('versions', () => {
	test('should make one version of edits on two pages after a pause @smoke', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await typeOn(page, 'Garden plan', 'Tomatoes along the fence.', ' Beans by the shed.');
		await typeOn(page, 'Welcome', 'one jar of marmalade.', ' And honey.');
		await expect.poll(() => workspace.read('welcome.md')).toContain('And honey.');
		// Nothing counts down: the edits wait in Changes, which says nothing about when
		const changes = await showChanges(page);
		await expect(
			changesList(page).getByRole('button', { name: 'Welcome', exact: true })
		).toBeVisible();
		await expect(changes.getByRole('timer')).toHaveCount(0);
		expect(workspace.versions()).toEqual(['Create workspace']);

		await setIdle(page, 500);
		await expect
			.poll(() => workspace.versions())
			.toEqual(['Edited Garden plan and Welcome', 'Create workspace']);
		await expect(changesList(page).getByRole('treeitem')).toHaveCount(0);
	});

	test('should list every change with who made it, and count them in its title', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await typeOn(page, 'Garden plan', 'Tomatoes along the fence.', ' Beans by the shed.');
		await expect.poll(() => workspace.read('garden-plan.md')).toContain('Beans');
		await workspace
			.agent()
			.edit('welcome.md', '---\ntitle: Welcome\n---\nNo marmalade left.\n', 'You ate it');
		await workspace.write('Compost.md', 'Turn it weekly.\n');

		await showChanges(page);
		const row = (title: string) =>
			changesList(page)
				.getByRole('treeitem')
				.filter({ has: page.getByRole('button', { name: title, exact: true }) });
		await expect(row('Welcome').getByRole('img', { name: 'Claude Code' })).toBeVisible();
		await expect(row('Compost').getByRole('img', { name: 'Changed outside Kioku' })).toBeVisible();
		// What happened shows as VS Code's letters, named in words for the hover and assistive tech
		await expect(row('Compost').getByLabel('New')).toHaveText('N');
		await expect(row('Garden plan').getByLabel('Edited')).toHaveText('E');
		await expect(row('Garden plan').getByRole('img', { name: 'Kioku Test' })).toBeVisible();
		await expect(sidebar(page).getByRole('button', { name: 'Save version' })).toBeEnabled();
		// No captions: the sections say what they hold by their names
		for (const part of ['Changes', 'History'] as const) {
			await expect(versionsPart(page, part).getByRole('paragraph')).toHaveCount(0);
		}
	});

	test('should stack Changes above History, each folding, Changes counting its files', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await workspace
			.agent()
			.edit('welcome.md', '---\ntitle: Welcome\n---\nNo marmalade left.\n', 'You ate it');
		await workspace.write('Compost.md', 'Turn it weekly.\n');
		await showChanges(page);

		const title = changesList(page).getByRole('button', { name: 'Changes', exact: true });
		// The title on the left, the count on the right
		await expect(title.locator('xpath=..')).toHaveText(/^Changes\s*2$/);
		await expect(versionsPart(page, 'History')).toBeVisible();
		await expect(
			versionsPart(page, 'History').getByRole('listitem', { name: /^Today · 1 version$/ })
		).toBeVisible();

		await title.click();
		await expect(title).toHaveAttribute('aria-expanded', 'false');
		await expect(changesList(page).getByRole('treeitem')).toHaveCount(0);
		// Kept folded on this device, and ⇧⌘G opens it again
		await workspace.open(page);
		await sidebarTab(page, 'Versions').click();
		await expect(title).toHaveAttribute('aria-expanded', 'false');
		await page.keyboard.press('Meta+Shift+g');
		await expect(title).toHaveAttribute('aria-expanded', 'true');
		await expect(changesList(page).getByRole('treeitem')).toHaveCount(2);

		// History folds too, kept on this device, and Changes takes the room
		const history = versionsPart(page, 'History').getByRole('button', {
			name: 'History',
			exact: true
		});
		await history.click();
		await expect(history).toHaveAttribute('aria-expanded', 'false');
		await expect(historyList(page)).toHaveCount(0);
		await workspace.open(page);
		await sidebarTab(page, 'Versions').click();
		await expect(history).toHaveAttribute('aria-expanded', 'false');
		await history.click();
		await expect(historyList(page)).toBeVisible();
	});

	test('should resize Changes against History and keep the size', async ({ page, workspace }) => {
		await page.setViewportSize({ width: 1200, height: 800 });
		for (let i = 1; i <= 24; i++) {
			await workspace.write(`Note ${i}.md`, `Note ${i}.\n`);
		}
		await workspace.open(page);
		await showChanges(page);
		const changes = changesList(page);
		await expect(changes.getByRole('treeitem')).toHaveCount(24);
		const before = (await changes.boundingBox())?.height ?? 0;

		// Dragging the edge between them up gives History the room
		const edge = sidebar(page).getByRole('separator', { name: 'Resize Changes' });
		const at = await box(edge);
		await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
		await page.mouse.down();
		await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2 - 120, { steps: 6 });
		await page.mouse.up();
		await expect
			.poll(async () => (await changes.boundingBox())?.height ?? 0)
			.toBeLessThan(before - 100);
		const after = (await changes.boundingBox())?.height ?? 0;

		// Kept on this device
		await workspace.open(page);
		await sidebarTab(page, 'Versions').click();
		await expect
			.poll(async () => Math.round((await changes.boundingBox())?.height ?? 0))
			.toBe(Math.round(after));
	});

	test('should keep Save version in view under the changes, the list scrolling above it, and still as the first change comes', async ({
		page,
		workspace
	}) => {
		await page.setViewportSize({ width: 1200, height: 700 });
		await workspace.open(page);
		await showChanges(page);
		const changes = changesList(page);
		const save = changes.getByRole('button', { name: 'Save version' });
		const heading = changes.getByRole('button', { name: 'Changes', exact: true });
		const none = changes.getByText('No changes');
		await expect(none).toBeVisible();
		expect((await box(none)).y).toBeGreaterThan((await box(heading)).y);
		const first = await box(save);
		expect(first.y).toBeGreaterThan((await box(none)).y);

		// The first change takes the line's place
		await workspace.write('Note 1.md', 'Note 1.\n');
		await expect(changes.getByRole('treeitem')).toHaveCount(1);
		expect(await box(save)).toEqual(first);

		for (let i = 2; i <= 40; i++) {
			await workspace.write(`Note ${i}.md`, `Note ${i}.\n`);
		}
		const rows = changes.getByRole('treeitem');
		await expect(rows).toHaveCount(40);
		const tree = changes.getByRole('tree', { name: 'Changed files' });
		await tree.hover();
		await page.mouse.wheel(0, 5000);
		await settled(page);
		// The last row, scrolled to, ends above the button, and the button above History
		const last = await box(rows.last());
		const button = await box(save);
		expect(last.y + last.height).toBeLessThanOrEqual(button.y);
		expect(button.y + button.height).toBeLessThanOrEqual((await box(historyList(page))).y);
		await save.click();
		await expect(none).toBeVisible();
	});

	test("should version your edits, then an agent's as its own", async ({ page, workspace }) => {
		await workspace.open(page);
		await typeOn(page, 'Garden plan', 'Tomatoes along the fence.', ' Beans by the shed.');
		await expect.poll(() => workspace.read('garden-plan.md')).toContain('Beans');
		await workspace
			.agent()
			.edit(
				'welcome.md',
				'---\ntitle: Welcome\n---\nNo marmalade left.\n',
				'You ate it',
				'Finish the marmalade'
			);
		await showChanges(page);
		await expect(
			changesList(page).getByRole('button', { name: 'Welcome', exact: true })
		).toBeVisible();
		await page.keyboard.press('Meta+s');

		await expect
			.poll(() => workspace.versions())
			.toEqual(['Finish the marmalade', 'Edited Garden plan', 'Create workspace']);
		expect(workspace.lastVersion()).toContain('Kioku-Agent: Claude Code');
		expect(workspace.log(1)).not.toContain('Kioku-Agent');
		// History credits each to who made it, an agent with its mark
		const history = await showHistory(page);
		const agentVersion = history.getByRole('button', { name: /Finish the marmalade/ });
		await expect(agentVersion).toContainText('Claude Code');
		await expect(agentVersion.getByRole('img', { name: 'Claude Code' })).toBeVisible();
		await expect(history.getByRole('button', { name: /Edited Garden plan/ })).toContainText(
			'You edited Garden plan'
		);
	});

	test('should make a named version from Save version’s ▾, and keep Changes’ heading once nothing waits', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await typeOn(page, 'Garden plan', 'Tomatoes along the fence.', ' Beans by the shed.');
		await showChanges(page);
		await sidebar(page).getByRole('button', { name: 'More ways to save' }).click();
		await page.getByRole('menuitem', { name: 'Save with a name…' }).click();
		const name = page
			.getByRole('dialog', { name: 'Save with a name' })
			.getByRole('textbox', { name: 'Version name' });
		// The name Kioku would give it, to type over
		await expect(name).toHaveAttribute('placeholder', 'Edited Garden plan');
		await name.fill('Before restructuring');
		await page.keyboard.press('Enter');

		await expect
			.poll(() => workspace.versions())
			.toEqual(['Before restructuring', 'Create workspace']);
		await expect(name).toBeHidden();
		// Nothing waits now: Changes keeps its heading over a line that says so, and Save version under it, disabled
		await expect(changesList(page).getByRole('treeitem')).toHaveCount(0);
		await expect(
			changesList(page).getByRole('button', { name: 'Changes', exact: true })
		).toBeVisible();
		await expect(changesList(page).getByText('No changes')).toBeVisible();
		await expect(sidebar(page).getByRole('button', { name: 'Save version' })).toBeDisabled();
	});

	test('should answer Save version at once, disabled with a spinner while it saves, then say Version saved', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await typeOn(page, 'Garden plan', 'Tomatoes along the fence.', ' Beans by the shed.');
		await showChanges(page);
		const save = sidebar(page).getByRole('button', { name: 'Save version' });
		await expect(save).toBeEnabled();

		// The version is held while the button shows it's working, so a second click does nothing
		const release = await holdCalls(page, 'make_version');
		await save.click();
		await expect(save).toBeDisabled();
		await expect(save.getByRole('status')).toBeVisible();
		await expect(toasts(page)).toHaveCount(0);
		release();
		await expect(toasts(page).filter({ hasText: 'Version saved' })).toBeVisible();
		await expect
			.poll(() => workspace.versions())
			.toEqual(['Edited Garden plan', 'Create workspace']);
		await expect(save.getByRole('status')).toHaveCount(0);
	});

	test('should make no version on its own when only saving by hand', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		const changes = await showChanges(page);
		await changes.getByRole('button', { name: 'More actions' }).click();
		await page.getByRole('menuitem', { name: 'Version settings…' }).click();
		const settings = page.getByRole('main', { name: 'Settings: Versions and backup' });
		await settings.getByRole('combobox', { name: 'Make versions' }).click();
		await page.getByRole('option', { name: 'Only when I save' }).click();
		await expect(settings.getByRole('combobox', { name: 'Make versions' })).toHaveText(
			'Only when I save'
		);
		await sidebarTab(page, 'Pages').click();
		await setIdle(page, 300);
		await typeOn(page, 'Garden plan', 'Tomatoes along the fence.', ' Beans by the shed.');
		await expect.poll(() => workspace.read('garden-plan.md')).toContain('Beans');

		// Well past the 300 ms break
		await settled(page, 1500);
		expect(workspace.versions()).toEqual(['Create workspace']);
		await showChanges(page);
		await expect(
			changesList(page).getByRole('button', { name: 'Garden plan', exact: true })
		).toBeVisible();
	});

	test('should save outside changes as a version apart from yours, with its trailer and its mark in History', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await typeOn(page, 'Garden plan', 'Tomatoes along the fence.', ' Beans by the shed.');
		await expect.poll(() => workspace.read('garden-plan.md')).toContain('Beans');
		await workspace.write('welcome.md', '---\ntitle: Welcome\n---\nRewritten by another app.\n');
		await showChanges(page);
		await expect(
			changeRow(page, 'Welcome').getByRole('img', { name: 'Changed outside Kioku' })
		).toBeVisible();

		await sidebar(page).getByRole('button', { name: 'Save version' }).click();
		await expect
			.poll(() => workspace.versions())
			.toEqual(['Edited Welcome', 'Edited Garden plan', 'Create workspace']);
		expect(workspace.lastVersion()).toBe('Edited Welcome\n\nKioku-Outside: welcome.md');
		await expect(changesList(page).getByRole('treeitem')).toHaveCount(0);
		const version = historyList(page).getByRole('listitem', {
			name: 'Edited Welcome',
			exact: true
		});
		await expect(version.getByRole('img', { name: 'Changed outside Kioku' })).toBeVisible();
		await expect(version.getByRole('button')).toHaveAccessibleName(
			/^Edited Welcome, Something outside Kioku, /
		);
	});

	test('should make a version when the workspace closes', async ({ page, workspace }) => {
		await workspace.open(page);
		await typeOn(page, 'Garden plan', 'Tomatoes along the fence.', ' Beans by the shed.');
		await page.keyboard.press('Meta+k');
		const palette = page.getByRole('dialog', { name: 'Search' });
		await palette
			.getByRole('textbox', { name: 'Search pages or type a command' })
			.fill('Close workspace');
		await palette.getByRole('option', { name: /^Close workspace/ }).click();

		await expect
			.poll(() => workspace.versions())
			.toEqual(['Edited Garden plan', 'Create workspace']);
		expect(await workspace.read('garden-plan.md')).toContain('Beans by the shed.');
	});

	test('should show status as a letter, your avatar on your own change, and Save version without hovering', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await typeOn(page, 'Garden plan', 'Tomatoes along the fence.', ' Beans by the shed.');
		await expect.poll(() => workspace.read('garden-plan.md')).toContain('Beans');
		await showChanges(page);
		const row = changesList(page)
			.getByRole('treeitem')
			.filter({ has: page.getByRole('button', { name: 'Garden plan', exact: true }) });
		await expect(row.locator('[data-slot="avatar"]')).toHaveText('KT');
		await expect(row.getByLabel('Edited')).toHaveText('E');

		// Shown before any hover: no ancestor fades it out
		await page.mouse.move(800, 600);
		const save = sidebar(page).getByRole('button', { name: 'Save version' });
		const opacity = await save.evaluate((element) => {
			let value = 1;
			for (let node: Element | null = element; node != null; node = node.parentElement) {
				value *= Number(getComputedStyle(node).opacity);
			}
			return value;
		});
		expect(opacity).toBe(1);
		await save.click();
		await expect
			.poll(() => workspace.versions())
			.toEqual(['Edited Garden plan', 'Create workspace']);
		// Saved, it stays in its place, disabled
		await expect(save).toBeDisabled();
		// On the main branch, History names no branch
		const history = await showHistory(page);
		// How many pages it holds, in words rather than counts of lines or files
		await expect(history.getByRole('button', { name: /Edited Garden plan/ })).toContainText(
			'1 page'
		);
		await expect(history.getByText(/^(master|main)$/)).toHaveCount(0);
	});

	test('should say a change to favorites or the sidebar’s order in words, never as kioku.yaml', async ({
		page,
		workspace
	}) => {
		await workspace.write('kioku.yaml', 'format: 1\norder: [Welcome, Garden plan]\n');
		workspace.commit('Order the sidebar');
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan', exact: true }).click();
		await page.getByRole('button', { name: 'Add to Favorites' }).click();

		await showChanges(page);
		await changesList(page)
			.getByRole('button', { name: /^Workspace settings/ })
			.click();

		const main = page.getByRole('main');
		await expect(main.getByText('Favorites changed')).toBeVisible();
		await expect(main.getByText('Added Garden plan')).toBeVisible();
		await expect(page.getByText('kioku.yaml')).toHaveCount(0);
		await expect(main.getByText(/favorites:/)).toHaveCount(0);

		const history = await showHistory(page);
		await history.getByRole('button', { name: /^Order the sidebar/ }).click();
		await history
			.getByRole('group', { name: 'Files in Order the sidebar' })
			.getByRole('button', { name: /^Workspace settings/ })
			.click();
		await expect(main.getByText('Sidebar order changed')).toBeVisible();
		await expect(main.getByText(/order:/)).toHaveCount(0);
	});

	test('should say a changed property type of the workspace in words, not as other settings', async ({
		page,
		workspace
	}) => {
		await workspace.write(
			'kioku.yaml',
			'format: 1\nproperties:\n  - name: Mood\n    type: select\n'
		);
		workspace.commit('Type Mood');
		await workspace.write('kioku.yaml', 'format: 1\nproperties:\n  - name: Mood\n    type: text\n');
		await workspace.open(page);

		await showChanges(page);
		await changesList(page)
			.getByRole('button', { name: /^Workspace settings/ })
			.click();

		const main = page.getByRole('main');
		await expect(main.getByText('Property “Mood”')).toBeVisible();
		await expect(main.getByText('Mood (text)')).toBeVisible();
		await expect(main.getByText('Other settings changed')).toHaveCount(0);
	});

	test('should name changes by their pages’ titles, telling two pages of one title apart, and a link by its page’s title', async ({
		page,
		workspace
	}) => {
		await workspace.write('balcony.md', '---\ntitle: Balcony garden\n---\nPlans.\n');
		await workspace.write('balcony/today.md', '---\ntitle: Today\n---\nWater the beans.\n');
		await workspace.write('weekly.md', '---\ntitle: Weekly review\n---\nNotes.\n');
		await workspace.write('weekly/today.md', '---\ntitle: Today\n---\nLook back.\n');
		workspace.commit('Add the plans');
		await workspace.open(page);
		const agent = workspace.agent();
		await agent.edit(
			'balcony/today.md',
			'---\ntitle: Today\n---\nWater the beans twice.\n',
			'Water more'
		);
		await agent.edit(
			'weekly/today.md',
			'---\ntitle: Today\n---\nLook back and ahead.\n',
			'Look ahead'
		);
		const piranesi = await workspace.read('reading-list/piranesi.md');
		await agent.edit(
			'reading-list/piranesi.md',
			piranesi.replace('Rating: 5\n', 'Rating: 5\nRelated: "[[the-dispossessed]]"\n'),
			'Relate the books'
		);

		// A folder of subpages is named by its page, as its breadcrumb names it, and so is each file's folder
		await showChanges(page);
		await expect(
			changesList(page).getByRole('treeitem', { name: 'Balcony garden', exact: true })
		).toBeVisible();
		await expect(
			changesList(page).getByRole('treeitem', { name: 'Weekly review', exact: true })
		).toBeVisible();
		await expect(changesList(page).getByText('balcony', { exact: true })).toHaveCount(0);

		// A link in a property reads as the title of the page it names, never the name it's written with
		await changesList(page)
			.getByRole('button', { name: /^Piranesi/ })
			.click();
		const main = page.getByRole('main');
		await expect(main.getByText('The Dispossessed', { exact: true })).toBeVisible();
		await expect(main.getByText('the-dispossessed', { exact: true })).toHaveCount(0);
	});

	test("should name a database's change by the database, close a saved change's tab and ask before discarding a new page", async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		const schema = await workspace.read('reading-list/database.yaml');
		const agent = workspace.agent();
		await agent.edit(
			'reading-list/database.yaml',
			`${schema}  - name: Inbox\n    filter:\n      - property: Status\n        is_empty: true\n`,
			'Add the Inbox view'
		);
		await agent.call('create_page', {
			path: 'Errands.md',
			body: 'Buy milk.\n',
			reason: 'Note the errands'
		});

		// A database's change is named by the database in its tab and breadcrumb, never by its file, and its folder in
		// Changes by the database's title, never the folder's name
		await showChanges(page);
		await expect(
			changesList(page).getByRole('treeitem', { name: 'Reading list', exact: true })
		).toBeVisible();
		await expect(changesList(page).getByText('reading-list', { exact: true })).toHaveCount(0);
		await changesList(page)
			.getByRole('button', { name: 'Reading list properties and views', exact: true })
			.click();
		await expect(page.getByRole('tab', { name: 'Changes: Reading list' })).toBeVisible();
		await expect(page.getByText('database.yaml', { exact: true })).toHaveCount(0);

		// Discarding a new page asks first, since it deletes the page
		const errands = changesList(page)
			.getByRole('treeitem')
			.filter({ has: page.getByRole('button', { name: 'Errands', exact: true }) });
		await clickOnHover(errands, errands.getByRole('button', { name: 'Discard changes' }));
		const confirm = page.getByRole('alertdialog', { name: /^Delete “Errands”/ });
		await expect(confirm).toBeVisible();
		await confirm.getByRole('button', { name: 'Cancel' }).click();
		expect(await workspace.exists('Errands.md')).toBe(true);

		// Saved in a version, the change's review leaves rather than staying empty
		await sidebar(page).getByRole('button', { name: 'Save version' }).click();
		await expect(page.getByRole('tab', { name: 'Changes: Reading list' })).toHaveCount(0);
		await expect(windowTabs(page).filter({ hasText: /^Changes: / })).toHaveCount(0);
	});

	test('should show a rename as one change from the old name to the new, and discard it back', async ({
		page,
		workspace
	}) => {
		await workspace.write(
			'welcome.md',
			'---\ntitle: Welcome\n---\nPlans live in [[Garden plan]].\n'
		);
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan', exact: true }).click();
		const title = page.getByRole('textbox', { name: 'Page title' });
		await expect(title).toHaveText('Garden plan');
		await title.fill('Garden notes');
		await title.press('Enter');
		await expect.poll(() => workspace.exists('garden-notes.md')).toBe(true);
		// The rename moves the file before it rewrites the links to it
		await expectPage(workspace, 'welcome.md', {
			title: 'Welcome',
			body: 'Plans live in [[garden-notes]].\n'
		});

		await showChanges(page);
		const rename = changesList(page).getByRole('button', {
			name: 'Garden plan renamed to Garden notes'
		});
		await expect(rename).toBeVisible();
		await expect(
			changesList(page).getByRole('button', { name: 'Garden plan', exact: true })
		).toHaveCount(0);
		const row = changesList(page)
			.getByRole('treeitem')
			.filter({ has: page.getByRole('button', { name: 'Garden plan renamed to Garden notes' }) });
		await expect(row.getByLabel('Renamed', { exact: true })).toBeVisible();

		// The review shows the old title struck through before the new one, and the text unchanged
		await rename.click();
		const review = shownPane(page);
		await expect(review.locator('h1 del')).toHaveText('Garden plan');
		await expect(review.locator('h1 ins')).toHaveText('Garden notes');
		await expect(review.getByText('Tomatoes along the fence.')).toBeVisible();

		// Discard renames it back, pointing the link back at it too
		await clickOnHover(row, row.getByRole('button', { name: 'Discard changes' }));
		await expect.poll(() => workspace.exists('garden-plan.md')).toBe(true);
		expect(await workspace.exists('garden-notes.md')).toBe(false);
		await expectPage(workspace, 'welcome.md', {
			title: 'Welcome',
			body: 'Plans live in [[Garden plan]].\n'
		});
		await expect(changesList(page).getByRole('treeitem')).toHaveCount(0);

		// Undo renames it again, pointing the link at it again
		await page.getByRole('button', { name: 'Undo' }).click();
		await expect.poll(() => workspace.exists('garden-notes.md')).toBe(true);
		await expect(rename).toBeVisible();
		expect(await workspace.read('welcome.md')).toBe(
			'---\ntitle: Welcome\n---\nPlans live in [[garden-notes]].\n'
		);
	});

	test("should discard all changes as one step, and bring them back with Undo, an agent's new page too", async ({
		page,
		workspace
	}) => {
		const welcome = '---\ntitle: Welcome\n---\nPlans live in [[Garden plan]].\n';
		await workspace.write('welcome.md', welcome);
		workspace.commit();
		await workspace.open(page);
		// A rename, which rewrites the link in welcome.md, and an agent's new page
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan', exact: true }).click();
		const title = page.getByRole('textbox', { name: 'Page title' });
		await title.fill('Garden notes');
		await title.press('Enter');
		await expectPage(workspace, 'welcome.md', {
			title: 'Welcome',
			body: 'Plans live in [[garden-notes]].\n'
		});
		await workspace.agent().call('create_page', {
			path: 'Errands.md',
			body: 'Buy milk.\n',
			reason: 'Note the errands'
		});
		const errands = await workspace.read('Errands.md');
		const renamed = await workspace.read('welcome.md');

		await showChanges(page);
		const errandsRow = changesList(page)
			.getByRole('treeitem')
			.filter({ has: page.getByRole('button', { name: 'Errands', exact: true }) });
		await expect(errandsRow).toBeVisible();
		await sidebar(page).getByRole('button', { name: 'More actions' }).first().click();
		await page.getByRole('menuitem', { name: 'Discard all changes…' }).click();
		// The confirm names the new page it deletes, and says Undo brings it back
		const confirm = page.getByRole('alertdialog', { name: /^Discard changes to/ });
		await expect(confirm).toContainText('the new page “Errands” is deleted');
		await expect(confirm).toContainText('Undo right after brings it all back.');
		await confirm.getByRole('button', { name: 'Discard all' }).click();

		await expect.poll(() => workspace.exists('Errands.md')).toBe(false);
		expect(await workspace.exists('garden-plan.md')).toBe(true);
		expect(await workspace.read('welcome.md')).toBe(welcome);
		await expect(changesList(page).getByRole('treeitem')).toHaveCount(0);
		// One toast for all of it, and no file reported as not discarded
		await expect(toasts(page)).toHaveCount(1);

		await page.getByRole('button', { name: 'Undo' }).click();
		await expect.poll(() => workspace.exists('Errands.md')).toBe(true);
		expect(await workspace.read('Errands.md')).toBe(errands);
		await expect.poll(() => workspace.exists('garden-notes.md')).toBe(true);
		expect(await workspace.exists('garden-plan.md')).toBe(false);
		// The undo's rename lands before the links it rewrites
		await expect.poll(() => workspace.read('welcome.md')).toBe(renamed);
		// The agent's page is credited to it again
		await page.mouse.move(800, 600);
		await expect(errandsRow.getByRole('img', { name: 'Claude Code' })).toBeVisible();
	});
});
