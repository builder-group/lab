import fs from 'node:fs/promises';
import path from 'node:path';
import type { Locator } from '@playwright/test';
import {
	box,
	cell,
	clickOnHover,
	expect,
	expectStill,
	holdCalls,
	openDatabase,
	pick,
	settled,
	sidebar,
	slide,
	test
} from '../test';

test.describe('database views', () => {
	test('should give each group of a table its own New page, hiding empty groups as Notion does', async ({
		page,
		workspace
	}) => {
		// Nobody is reading anything, so the Reading group is empty
		await workspace.write(
			'reading-list/the-dispossessed.md',
			'---\ntitle: The Dispossessed\nStatus: Done\nAuthor: Ursula K. Le Guin\nRating: 4\n---\n'
		);
		workspace.commit();
		await workspace.open(page);
		await openDatabase(page, 'Reading list');
		await page.getByRole('button', { name: 'View settings' }).click();
		await page.getByRole('menuitem', { name: /^Group/ }).click();
		await page.getByRole('combobox', { name: 'Group by' }).click();
		await page.getByRole('option', { name: 'Status' }).click();
		// A table hides its empty groups without a word, so none is written
		await expect
			.poll(() => workspace.read('reading-list/database.yaml'))
			.toMatch(/group_by:\n\s+property: Status\n(?!\s+hide_empty)/);
		await page.keyboard.press('Escape');

		// A status no page has shows no group; the others each end in their own New page
		await expect(page.getByRole('button', { name: /^Done\s*\d/ })).toBeVisible();
		await expect(page.getByRole('button', { name: /^Reading\s*\d/ })).toHaveCount(0);
		await page.getByRole('button', { name: 'New page in Done' }).click();
		await page.keyboard.type('Gideon the Ninth');
		await page.keyboard.press('Enter');
		await expect
			.poll(() => workspace.read('reading-list/gideon-the-ninth.md').catch(() => ''))
			.toBe('---\ntitle: Gideon the Ninth\nStatus: Done\n---\n');
		await expect(
			page.getByRole('main').getByRole('button', { name: 'New page', exact: true })
		).toHaveCount(0);
		// It stays where it was typed, last in its group although its title sorts first, as a board's card does
		await expect(page.locator('[data-row-title]').last()).toHaveText('Gideon the Ninth');
	});

	test('should show the view tabs that fit and the rest behind “N more…”, the shown one always among them, as Notion’s do', async ({
		page,
		workspace
	}) => {
		const more = [
			'Reading this month',
			'Finished last year',
			'Waiting on the shelf',
			'Lent to friends',
			'Gifts to buy'
		];
		const definition = await workspace.read('reading-list/database.yaml');
		await workspace.write(
			'reading-list/database.yaml',
			`${definition}${more.map((name) => `  - name: ${name}\n`).join('')}`
		);
		workspace.commit();
		await workspace.open(page);
		await openDatabase(page, 'Reading list');
		const main = page.getByRole('main');
		await expect(main.getByRole('button', { name: /^All books/ })).toBeVisible();
		await expect(main.getByRole('button', { name: /^Gifts to buy/ })).toHaveCount(0);

		await main.getByRole('button', { name: /^\d+ more…$/ }).click();
		await page.getByRole('menuitem', { name: 'Gifts to buy' }).click();
		await expect(main.getByRole('button', { name: /^Gifts to buy/ })).toBeVisible();
		await expect(main.getByRole('button', { name: /^All books/ })).toBeVisible();
	});

	test('should reorder a database’s views by dragging their tabs, with Escape putting one back, as Notion does', async ({
		page,
		workspace
	}) => {
		const file = 'reading-list/database.yaml';
		const definition = await workspace.read(file);
		const added = '  # Not in a group yet\n  - name: Unread\n    type: list\n';
		await workspace.write(file, definition + added);
		workspace.commit();
		await workspace.open(page);
		await openDatabase(page, 'Reading list');
		const tabs = page.getByRole('main').locator('[data-view-tab]');
		await expect(tabs).toHaveText(['All books', 'Finished', 'Unread']);
		const database = sidebar(page).getByRole('treeitem', { name: 'Reading list', exact: true });
		await clickOnHover(database, database.getByRole('button', { name: 'Show views' }));
		const rows = sidebar(page).locator('[role="treeitem"][aria-level="2"]');
		await expect(rows).toHaveText(['All books', 'Finished', 'Unread']);

		// Mid-drag the others slide aside to show the order it would make, and Escape slides them back, writing nothing
		const beforeAll = async (): Promise<{ x: number; y: number }> => {
			const first = await box(tabs.first());
			return { x: first.x + 4, y: first.y + first.height / 2 };
		};
		const [allBooks, finished, unread] = [
			await box(tabs.nth(0)),
			await box(tabs.nth(1)),
			await box(tabs.nth(2))
		];
		await slide(page, tabs.last(), await beforeAll(), { isReleased: false });
		// All books and Finished each move right by Unread's width and gap, Finished to where Unread ends
		const by = unread.x + unread.width - (finished.x + finished.width);
		await expect.poll(async () => (await box(tabs.nth(0))).x).toBeCloseTo(allBooks.x + by, 0);
		expect((await box(tabs.nth(1))).x).toBeCloseTo(finished.x + by, 0);
		await page.keyboard.press('Escape');
		await page.mouse.up();
		await expect.poll(async () => (await box(tabs.first())).x).toBeCloseTo(allBooks.x, 0);
		await expect(tabs).toHaveText(['All books', 'Finished', 'Unread']);

		// Dropped, the view takes its lines and its comment along, and the shown view stays shown
		await slide(page, tabs.nth(2), await beforeAll());
		await expect(tabs).toHaveText(['Unread', 'All books', 'Finished']);
		await expect(tabs.nth(1)).toHaveAttribute('data-current');
		await expect(rows).toHaveText(['Unread', 'All books', 'Finished']);
		await expect
			.poll(() => workspace.read(file))
			.toBe(definition.replace('views:\n', `views:\n${added}`));

		// The shown view's own tab moves as well, without opening its menu, which a right-click opens
		await slide(page, tabs.nth(1), await beforeAll());
		await expect(tabs).toHaveText(['All books', 'Unread', 'Finished']);
		await expect(page.getByRole('menu')).toHaveCount(0);
		await tabs.nth(2).click({ button: 'right' });
		await expect(tabs.nth(2)).toHaveAttribute('data-current');
		await expect(page.getByRole('menuitem', { name: 'Rename', exact: true })).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(page.getByRole('menu')).toHaveCount(0);

		await page.keyboard.press('ControlOrMeta+z');
		await expect(tabs).toHaveText(['Unread', 'All books', 'Finished']);
		await page.keyboard.press('ControlOrMeta+z');
		await expect(tabs).toHaveText(['All books', 'Finished', 'Unread']);
		await expect.poll(() => workspace.read(file)).toBe(definition + added);

		// From the keys, ⌥→ moves a focused tab a place, and it keeps focus
		await tabs.nth(1).focus();
		await page.keyboard.press('Alt+ArrowRight');
		await expect(tabs).toHaveText(['All books', 'Unread', 'Finished']);
		await expect(tabs.nth(2)).toBeFocused();
		await expect.poll(() => workspace.read(file)).toMatch(/Unread[\s\S]*- name: Finished/);
	});

	test('should reorder the properties a view shows in View settings, the others sliding aside', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await openDatabase(page, 'Reading list');
		await page.getByRole('button', { name: 'View settings' }).click();
		await page.getByRole('menuitem', { name: /^Properties/ }).click();
		const handle = page.getByLabel('Move Rating');
		const status = page
			.locator('[data-sortable-item]')
			.filter({ has: page.getByLabel('Move Status') });
		const [grip, top] = [await box(handle), await box(status)];

		// Held over Status's top half, Status and Author slide down a row to make room
		await slide(page, handle, { x: grip.x + grip.width / 2, y: top.y + 2 }, { isReleased: false });
		await expect.poll(async () => (await box(status)).y).toBeCloseTo(top.y + top.height, 0);
		await page.mouse.up();
		await expect
			.poll(() => workspace.read('reading-list/database.yaml'))
			.toMatch(/columns:\n\s+- Rating\n\s+- Status\n\s+- Author\n/);
		await expect(
			page.locator('[data-sortable-item]').filter({ has: page.getByLabel(/^Move /) })
		).toHaveText(['Rating', 'Status', 'Author']);
	});

	test('should link relations from both sides', async ({ page, playground }) => {
		await playground.open(page);
		await openDatabase(page, 'Goal Outcomes');
		await page.getByRole('button', { name: 'Planning' }).click();

		// From the side that holds the relation, in a table cell
		await (await cell(page, 'Squat 100 kg', 'Pillar')).click();
		await page.getByRole('textbox', { name: 'Link a page from Pillars' }).fill('care');
		await page.getByRole('option', { name: 'Career' }).click();
		await expect
			.poll(() => playground.read('goal-outcomes/squat-100-kg.md'))
			.toContain('"[[pillars/career]]"');
		await page.keyboard.press('Escape');
		await expect(await cell(page, 'Squat 100 kg', 'Pillar')).toContainText('Career');

		// From the reverse side, in a page's properties: the link is written in the goal
		await openDatabase(page, 'Pillars');
		await page.getByRole('link', { name: 'Health' }).click();
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveText('Health');
		const outcomes = page
			.getByRole('complementary', { name: 'Side peek' })
			.locator('[data-property="Goal Outcomes"]');
		await expect(outcomes).toContainText('Sub-four marathon');
		// Past the chips, at the field's end
		const field = await outcomes.boundingBox();
		await outcomes.click({ position: { x: (field?.width ?? 300) - 12, y: 12 } });
		await page.getByRole('textbox', { name: 'Link a page from Goal Outcomes' }).fill('date');
		await page.getByRole('option', { name: 'Weekly date night' }).click();
		await expect
			.poll(() => playground.read('goal-outcomes/weekly-date-night.md'))
			.toContain('"[[pillars/health]]"');
		await page.keyboard.press('Escape');
		await expect(outcomes).toContainText('Weekly date night');
		// A linked page opens from its chip
		await outcomes.getByRole('button', { name: 'Weekly date night' }).click();
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveText('Weekly date night');
	});

	test('should list and find related rows by the titles tables show, with their icons, newest first, never saying none before they arrive', async ({
		page,
		workspace
	}) => {
		await workspace.write('Days/database.yaml', 'properties:\n  - name: Date\n    type: date\n');
		for (const day of ['2026-11-28', '2026-11-29', '2026-11-30']) {
			const icon = day === '2026-11-29' ? 'icon: 🌙\n' : '';
			// Titled with a mention of the day, as a daily is, which reads in words near it
			await workspace.write(`Days/${day}.md`, `---\ntitle: "@${day}"\n${icon}Date: ${day}\n---\n`);
		}
		await workspace.write(
			'Weeks/database.yaml',
			'properties:\n  - name: Days\n    type: relation\n    database: Days\n'
		);
		await workspace.write('Weeks/Week 48.md', '---\nDays:\n  - "[[2026-11-30]]"\n---\n');
		await workspace.write('Weeks/Week 49.md', '');
		workspace.commit();
		await page.clock.setFixedTime(new Date('2026-11-30T10:00:00'));
		await workspace.open(page);
		await openDatabase(page, 'Weeks');
		// Until the rows arrive the list is empty and says nothing, never "No pages" that isn't true
		// The table drawn first, as its own rows come by the same call
		const week49 = await cell(page, 'Week 49', 'Days');
		await expect(week49).toBeVisible();
		const release = await holdCalls(page, 'query_rows');
		await week49.click();
		await expect(page.getByRole('textbox', { name: 'Link a page from Days' })).toBeVisible();
		await expect(page.getByText('No pages', { exact: true })).toHaveCount(0);
		release();
		await expect(page.getByRole('listbox').getByRole('option')).toHaveCount(3);
		// With nothing linked the rows need no heading, so the first sits right under the field
		const field = await box(page.getByRole('textbox', { name: 'Link a page from Days' }));
		const first = await box(page.getByRole('listbox').getByRole('option').first());
		expect(first.y - (field.y + field.height)).toBeLessThan(16);
		await page.keyboard.press('Escape');

		// Past the chip, which opens its page
		const days = await cell(page, 'Week 48', 'Days');
		await days.click({ position: { x: (await box(days)).width - 8, y: 8 } });

		// Each day reads as tables show it, the linked one first, then the newest
		const picker = page.getByRole('listbox');
		await expect(picker.getByRole('option')).toHaveText([/Today$/, /Yesterday$/, /Nov 28, 2026$/]);
		await expect(picker.getByRole('option', { name: 'Yesterday' })).toContainText('🌙');

		// Found by the words it shows, not only by its file's name
		await page.getByRole('textbox', { name: 'Link a page from Days' }).fill('yester');
		await picker.getByRole('option', { name: 'Yesterday' }).click();
		await expect.poll(() => workspace.read('Weeks/Week 48.md')).toContain('[[Days/2026-11-29]]');
	});

	test('should create a multi-select option by typing it', async ({ page, playground }) => {
		await playground.open(page);
		await openDatabase(page, 'People');
		await (await cell(page, 'Bo Sample', 'Tags')).click();
		await page.getByRole('textbox', { name: 'Search or create' }).fill('Neighbor');
		await page.keyboard.press('Enter');
		await expect
			.poll(() => playground.read('people/database.yaml'))
			.toContain('options: [Friend, Mentor, Author, Colleague, Neighbor]');
		await expect
			.poll(() => playground.read('people/bo-sample.md'))
			.toMatch(/Tags:\n {2}- Friend\n {2}- Neighbor/);
		await page.keyboard.press('Escape');
		await expect(await cell(page, 'Bo Sample', 'Tags')).toContainText('FriendNeighbor');
	});

	test('should filter by status group with Or and add rows that match', async ({
		page,
		playground
	}) => {
		await playground.open(page);
		await openDatabase(page, 'Projects');
		await page.getByRole('button', { name: 'Add a view' }).click();
		await page.getByRole('menuitem', { name: 'Table' }).click();
		await page.getByRole('textbox', { name: 'View name' }).press('Enter');
		await expect(page.getByLabel('6 pages', { exact: true })).toBeVisible();

		// Notion's advanced filter, from the foot of the property picker
		await page.getByRole('button', { name: 'Filter', exact: true }).click();
		await page.getByRole('button', { name: 'Add advanced filter' }).click();
		// The picker hands over to the advanced filter. While it fades out it is inert but still lists Stage, so
		// the next lookup waits for it to go.
		await expect(page.getByPlaceholder('Filter by…')).toBeHidden();
		// The advanced filter draws itself again as it settles in, and each pick saves the view a moment later, whose
		// answer draws the filter again: either can close a list opened meanwhile
		await pick(
			page.getByRole('combobox', { name: 'Filter property' }),
			page.getByRole('option', { name: 'Stage', exact: true })
		);
		await pick(
			page.getByRole('combobox', { name: 'Condition' }),
			page.getByRole('option', { name: 'Is in group' })
		);
		await pick(
			page.getByRole('button', { name: 'Filter value' }),
			page.getByRole('button', { name: 'Complete', exact: true }),
			() => expect(page.getByLabel('2 of 6 pages', { exact: true })).toBeVisible({ timeout: 2000 })
		);

		// A new rule starts as a copy of the last
		await settled(page);
		await page.getByRole('button', { name: 'Add filter rule' }).click();
		await page.getByRole('menuitem', { name: 'Add filter rule' }).click();
		await pick(
			page.getByRole('button', { name: 'Filter value' }).nth(1),
			page.getByRole('button', { name: 'In progress', exact: true }),
			() => expect(page.getByLabel('0 of 6 pages', { exact: true })).toBeVisible({ timeout: 2000 })
		);
		await pick(
			page.getByRole('combobox', { name: 'And or Or' }),
			page.getByRole('option', { name: 'Or' }),
			() => expect(page.getByLabel('5 of 6 pages', { exact: true })).toBeVisible({ timeout: 2000 })
		);
		await expect
			.poll(() => playground.read('projects/database.yaml'))
			.toMatch(
				/- name: Table\n\s+filter:\n\s+- any:\n\s+- property: Stage\n\s+in_group: done\n\s+- property: Stage\n\s+in_group: doing/
			);
		await page.keyboard.press('Escape');

		// A new row in the Doing view starts in that group
		await page.getByRole('button', { name: 'Doing' }).click();
		await page.getByRole('main').getByRole('button', { name: 'New page', exact: true }).click();
		await page.keyboard.type('Kiln');
		await page.keyboard.press('Enter');
		await expect
			.poll(() => playground.read('Projects/Kiln.md').catch(() => ''))
			.toContain('Stage: Researching');
		await expect(page.getByRole('row').filter({ hasText: 'Kiln' })).toBeVisible();
	});

	test('should show lists and galleries in groups', async ({ page, playground }) => {
		await playground.open(page);
		// At home is a list grouped by Bundle without empty groups
		await openDatabase(page, 'Habits');
		// The view's groups, not the sidebar's sections, which fold too
		const groups = page.getByRole('main').getByRole('button', { expanded: true });
		await expect(groups).toHaveText(['Wake up1', 'Deep work1', 'Wind down2', 'Weekend1']);
		await expect(page.getByRole('link', { name: 'Journal' })).toBeVisible();
		await page.getByRole('button', { name: /^Wind down/ }).click();
		await expect(page.getByRole('link', { name: 'Journal' })).toBeHidden();
		// Showing empty groups lists every option in order
		await page.getByRole('button', { name: 'View settings' }).click();
		await page.getByRole('menuitem', { name: /^Group/ }).click();
		await page.getByRole('switch').click();
		await expect
			.poll(() => playground.read('habits/database.yaml'))
			.toMatch(/group_by:\n\s+property: Bundle\n\s+hide_empty: false\n/);
		await page.keyboard.press('Escape');

		// The layout switches in the view's menu
		await page.getByRole('button', { name: 'At home' }).click();
		await page.getByRole('menuitemradio', { name: 'Table' }).click();
		await expect(page.getByRole('columnheader', { name: 'Bundle', exact: true })).toBeVisible();
		// With empty groups shown, the group without a value shows last also while empty, as Notion's does
		await expect(page.getByRole('columnheader', { name: 'No Bundle' })).toBeVisible();

		// Active pillars as cards grouped by Category
		await openDatabase(page, 'Pillars');
		await expect(page.getByRole('button', { name: /^Personal/ })).toBeVisible();
		await expect(page.getByRole('link', { name: 'Career' })).toContainText('Active');
	});

	test('should sub-group each group from View settings, nested with their own New page, as Notion’s Sub-group', async ({
		page,
		playground
	}) => {
		await playground.open(page);
		// At home is a list grouped by Bundle
		await openDatabase(page, 'Habits');
		await page.getByRole('button', { name: 'View settings' }).click();
		await page.getByRole('menuitem', { name: /^Sub-group/ }).click();
		await page.getByRole('combobox', { name: 'Sub-group by' }).click();
		await expect(page.getByRole('option', { name: 'Bundle' })).toHaveCount(0);
		await page.getByRole('option', { name: 'Time of Day' }).click();
		await expect
			.poll(() => playground.read('habits/database.yaml'))
			.toMatch(/ {4}sub_group_by:\n {6}property: Time of Day\n(?!\s+hide_empty)/);
		await page.keyboard.press('Escape');

		// Each group holds its sub-groups, the empty ones hidden
		const groups = page.getByRole('main').getByRole('button', { expanded: true });
		await expect(groups).toHaveText([
			'Wake up1',
			'Morning1',
			'Deep work1',
			'Afternoon1',
			'Wind down2',
			'Evening2',
			'Weekend1',
			'Morning1'
		]);
		// A page typed in a sub-group gets its group's value and its own
		await page.getByRole('button', { name: 'New page in Evening' }).click();
		await page.keyboard.type('Stretch');
		await page.keyboard.press('Enter');
		await expect
			.poll(() => playground.read('habits/stretch.md').catch(() => ''))
			.toMatch(/^(?=[^]*Bundle: Wind down)(?=[^]*Time of Day: Evening)/);
		await expect(groups.nth(5)).toHaveText('Evening3');

		// Grouping by nothing takes the sub-groups away too
		await page.getByRole('button', { name: 'View settings' }).click();
		await page.getByRole('menuitem', { name: /^Group/ }).click();
		await page.getByRole('combobox', { name: 'Group by' }).click();
		await page.getByRole('option', { name: 'None' }).click();
		await expect
			.poll(() => playground.read('habits/database.yaml'))
			.not.toMatch(/group_by|sub_group_by/);
	});

	test('should add and rename properties and edit cells with the keyboard', async ({
		page,
		playground
	}) => {
		await playground.open(page);
		await openDatabase(page, 'People');

		await page.getByRole('button', { name: 'Add a property' }).click();
		await page.getByRole('textbox', { name: 'New property name' }).fill('Birthday');
		await page.getByRole('button', { name: 'Date' }).click();
		await expect
			.poll(() => playground.read('people/database.yaml'))
			.toContain('  - name: Birthday\n    type: date\n');
		await expect(page.getByRole('columnheader', { name: 'Birthday' })).toBeVisible();

		await page.getByRole('columnheader', { name: 'Organization' }).getByRole('button').click();
		await page.getByRole('textbox', { name: 'Property name', exact: true }).fill('Company');
		await page.keyboard.press('Enter');
		await expect.poll(() => playground.read('people/database.yaml')).toContain('- name: Company');
		await expect
			.poll(() => playground.read('people/ada-example.md'))
			.toContain('Company: Example Labs');
		await page.keyboard.press('Escape');
		await expect(page.getByRole('columnheader', { name: 'Company' })).toBeVisible();

		// Click edits, Enter saves, arrows move and typing replaces the value
		await (await cell(page, 'Bo Sample', 'Company')).click();
		await page.keyboard.type('Acme');
		await page.keyboard.press('Enter');
		await expect.poll(() => playground.read('people/bo-sample.md')).toContain('Company: Acme');
		await page.keyboard.press('ArrowDown');
		await page.keyboard.type('Quill');
		await page.keyboard.press('Enter');
		await expect.poll(() => playground.read('people/cleo-writer.md')).toContain('Company: Quill');
	});
	test('should keep the keyboard in the table after a cell edit closes', async ({
		page,
		playground
	}) => {
		await playground.open(page);
		await openDatabase(page, 'People');
		const grid = page.getByRole('grid', { name: 'Pages' });
		// A toolbar button has the focus last, so a closing popover must not hand the focus back to it
		await page.getByRole('button', { name: 'View settings' }).click();
		await page.getByRole('menuitem', { name: /^Properties/ }).click();
		await page.keyboard.press('Escape');

		await (await cell(page, 'Ada Example', 'Tags')).click();
		await expect(page.getByRole('listbox')).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(page.getByRole('listbox')).toBeHidden();
		await expect(grid).toBeFocused();

		// Arrows move from the cell, typing edits, and Enter saves and stays in the table
		await page.keyboard.press('ArrowLeft');
		await page.keyboard.type('Zeta');
		await page.keyboard.press('Enter');
		await expect
			.poll(() => playground.read('people/ada-example.md'))
			.toContain('Organization: Zeta');
		await expect(grid).toBeFocused();
		await page.keyboard.press('ArrowDown');
		await page.keyboard.type('Quill');
		await page.keyboard.press('Enter');
		await expect
			.poll(() => playground.read('people/bo-sample.md'))
			.toContain('Organization: Quill');
		await expect(grid).toBeFocused();
	});

	test('should keep a select cell’s value on Enter, and drop a row its new value filters out at once', async ({
		page,
		workspace
	}) => {
		const before = await workspace.read('reading-list/piranesi.md');
		await workspace.open(page);
		await openDatabase(page, 'Reading list');
		await page.getByRole('button', { name: 'Finished' }).click();
		await expect(page.getByLabel('1 of 3 pages', { exact: true })).toBeVisible();

		// The picker opens with the chosen option checked and nothing highlighted, so Enter keeps it
		await (await cell(page, 'Piranesi', 'Status')).click();
		await expect(page.getByRole('listbox')).toBeVisible();
		await page.keyboard.press('Enter');
		await expect(page.getByRole('listbox')).toBeHidden();
		await page.keyboard.press('Enter');
		await expect(page.getByRole('listbox')).toBeVisible();
		await page.keyboard.press('Enter');
		await expect(page.getByRole('listbox')).toBeHidden();
		// Nothing written, once a write the picker made would have been answered
		await settled(page);
		expect(await workspace.read('reading-list/piranesi.md')).toBe(before);

		await page.keyboard.press('Enter');
		const picker = page.getByRole('listbox');
		await expect(picker.getByRole('option', { name: 'Done' })).toHaveAttribute(
			'aria-selected',
			'true'
		);
		await expect(picker.locator('[data-highlighted]')).toHaveCount(0);

		// Another option leaves the filtered view at once, as Notion's does: ↓ starts at the first
		await page.keyboard.press('ArrowDown');
		await page.keyboard.press('ArrowDown');
		await expect(picker.getByRole('option', { name: 'Reading' })).toHaveAttribute(
			'data-highlighted',
			''
		);
		// Its chip keeps its own fill and text color on the row's gray highlight
		const chip = picker.getByRole('option', { name: 'Reading' }).locator('[data-slot="badge"]');
		await expect(chip).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
		await expect(chip).not.toHaveCSS('color', 'oklch(1 0 0)');
		await page.keyboard.press('Enter');
		await expect
			.poll(() => workspace.read('reading-list/piranesi.md'))
			.toContain('Status: Reading');
		await expect(page.getByLabel('0 of 3 pages', { exact: true })).toBeVisible();
		await expect(page.getByRole('row').filter({ hasText: 'Piranesi' })).toHaveCount(0);
	});

	test('should open an option’s menu from the select picker’s search', async ({
		page,
		workspace
	}) => {
		const before = await workspace.read('reading-list/piranesi.md');
		await workspace.open(page);
		await openDatabase(page, 'Reading list');
		await (await cell(page, 'Piranesi', 'Status')).click();
		const search = page.getByRole('textbox', { name: 'Search or create' });
		await expect(search).toBeFocused();

		// → at the search's end opens the highlighted option's menu beside the picker; Escape closes it back to the
		// search, and the next Escape the picker. The picker opens with nothing highlighted, and ↑ starts at the last.
		await page.keyboard.press('ArrowUp');
		await page.keyboard.press('ArrowRight');
		await expect(page.getByRole('textbox', { name: 'Option name' })).toHaveValue('Done');
		await page.keyboard.press('Escape');
		await expect(page.getByRole('textbox', { name: 'Option name' })).toBeHidden();
		await expect(search).toBeFocused();
		await page.keyboard.press('Escape');
		await expect(page.getByRole('listbox')).toBeHidden();
		expect(await workspace.read('reading-list/piranesi.md')).toBe(before);
	});

	test('should tick a checkbox, type into a title and open a picker on Space, never scrolling the page', async ({
		page,
		playground
	}) => {
		const archived = async (): Promise<number> => {
			const folder = path.join(playground.root, 'Daily');
			const names = (await fs.readdir(folder)).filter((name) => name.endsWith('.md'));
			const texts = await Promise.all(
				names.map((name) => fs.readFile(path.join(folder, name), 'utf8'))
			);
			return texts.filter((text) => text.includes('Archived: true')).length;
		};
		const ticked = await archived();
		// A table of every day first, so the page is long enough to scroll
		const schema = await playground.read('daily/database.yaml');
		await playground.write(
			'daily/database.yaml',
			schema.replace('views:\n', 'views:\n  - name: All days\n')
		);
		playground.commit('Add a table');
		await playground.open(page);
		await openDatabase(page, 'Daily');
		const grid = page.getByRole('grid', { name: 'Pages' });
		const scrollTop = (): Promise<number> =>
			grid.evaluate((element) => {
				let box = element.parentElement;
				while (box != null && getComputedStyle(box).overflowY !== 'auto') {
					box = box.parentElement;
				}
				return box?.scrollTop ?? 0;
			});

		// A date cell, left selected once its picker closes
		const firstRow = grid.getByRole('row').nth(1);
		const title = (await firstRow.locator('[data-row-title]').innerText()).trim();
		await (await cell(page, title, 'Date')).click();
		await page.keyboard.press('Escape');
		await expect(grid).toBeFocused();
		const top = await scrollTop();
		await page.keyboard.press(' ');
		await expect(page.getByRole('textbox', { name: 'Date', exact: true })).toBeFocused();
		await page.keyboard.press('Escape');
		await expect(grid).toBeFocused();
		expect(await scrollTop()).toBe(top);

		await page.keyboard.press('ArrowRight');
		await page.keyboard.press(' ');
		await expect.poll(archived).not.toBe(ticked);

		await page.keyboard.press('ArrowLeft');
		await page.keyboard.press('ArrowLeft');
		await page.keyboard.press(' ');
		await expect(firstRow.getByRole('textbox', { name: 'Page title' })).toBeFocused();
		await page.keyboard.press('Escape');
		expect(await scrollTop()).toBe(top);
	});

	test('should keep a view near a page’s end in place as it shows another layout, the page no shorter than what shows', async ({
		page,
		workspace
	}) => {
		await workspace.write(
			'Tasks/database.yaml',
			`properties:
  - name: Status
    type: select
    options: [Todo, Done]
views:
  - name: Cards
    type: board
    group_by: Status
    columns: [Status]
  - name: Rows
`
		);
		for (const name of ['Oats', 'Pears', 'Rice', 'Salt', 'Tea', 'Yeast']) {
			await workspace.write(`Tasks/${name}.md`, '---\nStatus: Todo\n---\n');
		}
		const lines = Array.from({ length: 30 }, (_, i) => `Line ${i}`).join('\n\n');
		await workspace.write('Plan.md', `${lines}\n\n\`\`\`kioku.view@1\ndatabase: Tasks\n\`\`\`\n`);
		workspace.commit();
		await workspace.open(page);
		await page.getByRole('treeitem', { name: 'Plan', exact: true }).click();
		const main = page.getByRole('main');
		const tab = (name: string): Locator => main.getByRole('button', { name, exact: true });
		await main.getByText('Line 2', { exact: true }).hover();
		// A view near the window only shows, so the page grows as it is scrolled
		await expect(async () => {
			await page.mouse.wheel(0, 5000);
			await expect(main.getByText('Yeast')).toBeInViewport({ timeout: 500 });
		}).toPass();
		await settled(page);
		await expectStill(page, { text: main.getByText('Line 29', { exact: true }) }, async () => {
			// At a point, as a click on the tab itself can scroll the page
			const place = await box(tab('Rows'));
			await page.mouse.click(place.x + place.width / 2, place.y + place.height / 2);
			await expect(main.getByRole('grid')).toBeVisible();
			await settled(page);
		});
	});
});
