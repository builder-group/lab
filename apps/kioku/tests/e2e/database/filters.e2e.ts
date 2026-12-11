import type { Page } from '@playwright/test';
import { box, clickOnHover, expect, openDatabase, rowTitles, sidebar, test } from '../test';

async function openReadingList(page: Page): Promise<void> {
	await openDatabase(page, 'Reading list');
	await expect(page.getByLabel('3 pages', { exact: true })).toBeVisible();
}

test.describe('filters and sorts', () => {
	test('should open Filter’s property picker under the icon from its start, as Notion’s, Sort’s too where it fits', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await openReadingList(page);
		const picker = page
			.getByRole('dialog')
			.filter({ has: page.getByRole('option', { name: 'Status' }) });
		const icon = page.getByRole('button', { name: 'Filter', exact: true });
		await icon.click();
		const [at, popup] = [await box(icon), await box(picker)];
		expect(Math.abs(popup.x - at.x)).toBeLessThan(1);
		expect(popup.y).toBeGreaterThanOrEqual(at.y + at.height);

		// Sort's, the last icon before New, would run past the window, so it ends at the icon instead
		await page.keyboard.press('Escape');
		await expect(picker).toBeHidden();
		const sort = page.getByRole('button', { name: 'Sort', exact: true });
		await sort.click();
		const [sortAt, sortPopup] = [await box(sort), await box(picker)];
		expect(Math.abs(sortPopup.x + sortPopup.width - (sortAt.x + sortAt.width))).toBeLessThan(1);
	});

	test('should add filters as chips from the property picker and clear them by chip @smoke', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await openReadingList(page);
		const chips = page.getByRole('toolbar', { name: 'Filters and sorts' });

		// Filter asks for the property first, listed in the view's column order as Notion's, then opens the new pill's
		// editor
		await page.getByRole('button', { name: 'Filter', exact: true }).click();
		await expect(page.getByRole('option')).toHaveText([/Name/, /Status/, /Author/, /Rating/]);
		await page.getByRole('option', { name: 'Status' }).click();
		await page.getByRole('checkbox', { name: 'Reading' }).click();
		await page.getByRole('checkbox', { name: 'Done' }).click();
		await expect(page.getByLabel('2 of 3 pages', { exact: true })).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(chips.getByRole('button', { name: 'Status: Reading, Done' })).toBeVisible();
		await expect
			.poll(() => workspace.read('reading-list/database.yaml'))
			.toMatch(
				/- name: All books\n\s+filter:\n\s+- property: Status\n\s+is:\n\s+- Reading\n\s+- Done/
			);

		// "+ Filter" adds another; a number takes Notion's ≥ and is written as at_least
		await chips.getByRole('button', { name: 'Add a filter' }).click();
		await page.getByRole('option', { name: 'Rating' }).click();
		// The editor's "Is ⌄" drops its list under it, as Notion's does
		const condition = page.getByRole('combobox', { name: 'Condition', exact: true });
		const trigger = await box(condition);
		await condition.click();
		// The property picker's list may still be fading out beside it
		const conditions = page.getByRole('listbox').filter({ hasText: 'Is not empty' });
		await expect
			.poll(async () => (await box(conditions)).y)
			.toBeGreaterThanOrEqual(trigger.y + trigger.height);
		await conditions.getByRole('option', { name: '≥' }).click();
		await page.getByRole('textbox', { name: 'Filter value' }).fill('5');
		await expect.poll(() => rowTitles(page)).toEqual(['Piranesi']);
		await page.keyboard.press('Escape');
		await expect(chips.getByRole('button', { name: 'Rating: ≥ 5' })).toBeVisible();
		await expect
			.poll(() => workspace.read('reading-list/database.yaml'))
			.toMatch(/- property: Rating\n\s+at_least: 5/);

		// The toolbar's Filter hides the chips, which keep filtering, and shows them again
		await page.getByRole('button', { name: 'Filter', exact: true }).click();
		await expect(chips).toBeHidden();
		await expect(page.getByLabel('1 of 3 pages', { exact: true })).toBeVisible();
		await page.getByRole('button', { name: 'Filter', exact: true }).click();
		await expect(chips).toBeVisible();

		// A pill's ⋯ deletes its filter
		await chips.getByRole('button', { name: /^Rating/ }).click();
		await page.getByRole('button', { name: 'Filter options' }).click();
		await page.getByRole('menuitem', { name: 'Delete filter' }).click();
		await expect(page.getByLabel('2 of 3 pages', { exact: true })).toBeVisible();
		await expect.poll(() => workspace.read('reading-list/database.yaml')).not.toContain('at_least');

		// A filter waiting for its value hides nothing, its pill reads only its property, and the view shows no problem
		await chips.getByRole('button', { name: 'Add a filter' }).click();
		await page.getByRole('option', { name: 'Author' }).click();
		await page.keyboard.press('Escape');
		await expect(chips.getByRole('button', { name: 'Author', exact: true })).toBeVisible();
		await expect(page.getByLabel('2 of 3 pages', { exact: true })).toBeVisible();
		await expect(page.getByLabel('View problems')).toBeHidden();
	});

	test('should edit a filter in its pill’s one popover, its condition, value and Delete, leaving no ring behind the pointer', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await openReadingList(page);
		const chips = page.getByRole('toolbar', { name: 'Filters and sorts' });
		const yaml = (): Promise<string> => workspace.read('reading-list/database.yaml');
		const ring = (): Promise<boolean> =>
			page.evaluate(() => document.querySelector(':focus-visible') != null);

		await page.getByRole('button', { name: 'Filter', exact: true }).click();
		await page.getByRole('option', { name: 'Status' }).click();
		await page.getByRole('checkbox', { name: 'Done' }).click();
		await page.keyboard.press('Escape');
		await expect(page.getByLabel('1 of 3 pages', { exact: true })).toBeVisible();

		// One pill, as Notion's, opens one popover holding the condition and the value
		await chips.getByRole('button', { name: 'Status: Done' }).click();
		const editor = page.getByRole('dialog');
		await editor.getByRole('combobox', { name: 'Condition', exact: true }).click();
		await page.getByRole('option', { name: 'Is not', exact: true }).click();
		await expect(page.getByLabel('2 of 3 pages', { exact: true })).toBeVisible();
		await expect.poll(yaml).toMatch(/- property: Status\n\s+is_not: Done/);
		// The list the pointer opened gives focus back without a keyboard ring
		await expect.poll(ring).toBe(false);
		await editor.getByRole('checkbox', { name: 'Reading' }).click();
		await expect(chips.getByRole('button', { name: 'Status: Is not Done, Reading' })).toBeVisible();
		await expect(page.getByLabel('1 of 3 pages', { exact: true })).toBeVisible();
		// Closed by a click outside, the pill keeps no ring either
		await page.mouse.click(5, 450);
		await expect(editor).toBeHidden();
		await expect.poll(ring).toBe(false);

		// Its ⋯ deletes the filter, and the row of pills goes with its last pill
		await chips.getByRole('button', { name: 'Status: Is not Done, Reading' }).click();
		await page.getByRole('button', { name: 'Filter options' }).click();
		await page.getByRole('menuitem', { name: 'Delete filter' }).click();
		await expect(page.getByLabel('3 pages', { exact: true })).toBeVisible();
		await expect(chips).toBeHidden();
		await expect.poll(yaml).not.toContain('is_not');
	});

	test('should pick a filter’s property and option by typing and Enter, as in Notion', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await openReadingList(page);

		await page.getByRole('button', { name: 'Filter', exact: true }).click();
		await page.keyboard.type('stat');
		await page.keyboard.press('Enter');
		// The first match is ticked, and the search clears for the next
		await page.keyboard.type('rea');
		await page.keyboard.press('ArrowDown');
		await page.keyboard.press('Enter');
		await expect(page.getByRole('checkbox', { name: 'Reading' })).toBeChecked();
		await expect(page.getByRole('checkbox', { name: 'To read' })).not.toBeChecked();
		await expect(page.getByRole('textbox', { name: 'Search options' })).toHaveValue('');
		await page.keyboard.type('done');
		await page.keyboard.press('Enter');
		await expect(page.getByLabel('2 of 3 pages', { exact: true })).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(
			page
				.getByRole('toolbar', { name: 'Filters and sorts' })
				.getByRole('button', { name: 'Status: Reading, Done' })
		).toBeVisible();
	});

	test('should sort by chips, change the direction and reorder by dragging', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await openReadingList(page);
		const yaml = (): Promise<string> => workspace.read('reading-list/database.yaml');

		await page.getByRole('button', { name: 'Sort', exact: true }).click();
		await page.getByRole('option', { name: 'Rating' }).click();
		// The view draws the new sort once it is written, which can close a list opened before
		await expect.poll(yaml).toContain('property: Rating');
		const direction = page.getByRole('option', { name: 'Sort high → low' });
		await expect(async () => {
			if (!(await direction.isVisible())) {
				await page.getByRole('combobox', { name: 'Sort direction' }).click();
			}
			await direction.click({ timeout: 1000 });
		}).toPass();
		await expect
			.poll(() => rowTitles(page))
			.toEqual(['Piranesi', 'The Dispossessed', 'Four Thousand Weeks']);

		await page.getByRole('button', { name: 'Add sort' }).click();
		await page.getByRole('option', { name: 'Name' }).click();
		await expect
			.poll(yaml)
			.toMatch(
				/sort:\n\s+- property: Rating\n\s+direction: descending\n\s+- property: title\n\s+direction: ascending/
			);

		// Dragging Name's handle above Rating makes it the first sort
		const from = await box(page.getByLabel('Move Name'));
		const above = await box(page.getByLabel('Move Rating'));
		await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
		await page.mouse.down();
		// Onto the top of Rating's row, so it drops before it
		await page.mouse.move(above.x + above.width / 2, above.y + 2, { steps: 6 });
		await page.mouse.up();
		await expect
			.poll(yaml)
			.toMatch(/sort:\n\s+- property: title\n\s+direction: ascending\n\s+- property: Rating/);
		await expect
			.poll(() => rowTitles(page))
			.toEqual(['Four Thousand Weeks', 'Piranesi', 'The Dispossessed']);
		await page.keyboard.press('Escape');
		await expect(
			page
				.getByRole('toolbar', { name: 'Filters and sorts' })
				.getByRole('button', { name: '2 sorts' })
		).toBeVisible();

		// Delete sort clears them all, and the chip with them
		await page.getByRole('button', { name: '2 sorts' }).click();
		await page.getByRole('button', { name: 'Delete sort' }).click();
		await expect.poll(yaml).not.toContain('sort:');
		await expect(page.getByRole('toolbar', { name: 'Filters and sorts' })).toBeHidden();
	});

	test('should mark Filter and Sort in the accent from their first pill, and View settings only once they fold into it, as Notion does', async ({
		page,
		workspace
	}) => {
		await workspace.write(
			'reading-list/database.yaml',
			'title: Reading list\nproperties:\n  - name: Status\n    type: select\n    options: [To read, Reading, Done]\n' +
				'views:\n  - name: Shelf\n    type: board\n    group_by: Status\n'
		);
		workspace.commit();
		await workspace.open(page);
		await openDatabase(page, 'Reading list');
		const color = (name: string): Promise<string> =>
			page
				.getByRole('button', { name, exact: true })
				.evaluate((button) => getComputedStyle(button).color);
		await expect(page.getByRole('list', { name: 'Board' })).toBeVisible();

		// A board always groups, which marks nothing
		const neutral = await color('Search in view');
		await expect.poll(() => color('Filter')).toBe(neutral);
		await expect.poll(() => color('View settings')).toBe(neutral);

		// A filter marks Filter from its first pill, still waiting for its value
		await page.getByRole('button', { name: 'Filter', exact: true }).click();
		await page.getByRole('option', { name: 'Status' }).click();
		await page.keyboard.press('Escape');
		await expect(
			page
				.getByRole('toolbar', { name: 'Filters and sorts' })
				.getByRole('button', { name: 'Status', exact: true })
		).toBeVisible();
		await expect.poll(() => color('Filter')).not.toBe(neutral);
		await expect.poll(() => color('Sort')).toBe(neutral);

		// A narrow window folds Filter and Sort into View settings, which marks the filter for them
		await page.setViewportSize({ width: 440, height: 800 });
		await expect(page.getByRole('button', { name: 'Filter', exact: true })).toBeHidden();
		await expect.poll(() => color('View settings')).not.toBe(neutral);
	});

	test('should filter by a day relative to today, such as one week ago, as Notion’s relative dates', async ({
		page,
		playground
	}) => {
		// A Wednesday; Daily's view shows this week, Monday, October 12 to Sunday, October 18, of its days from
		// September 7 to November 5
		await page.clock.setFixedTime(new Date('2026-10-14T10:00:00'));
		await playground.open(page);
		await openDatabase(page, 'Daily');
		await expect(page.getByLabel('7 of 60 pages', { exact: true })).toBeVisible();
		const chips = page.getByRole('toolbar', { name: 'Filters and sorts' });

		await chips.getByRole('button', { name: 'Date: This week' }).click();
		await page.getByRole('combobox', { name: 'Condition', exact: true }).click();
		await page.getByRole('option', { name: 'Is on or after', exact: true }).click();
		await page.getByRole('combobox', { name: 'Relative date' }).click();
		await expect(page.getByRole('option')).toHaveText([
			'Exact date',
			'Today',
			'Yesterday',
			'Tomorrow',
			'One week ago',
			'One week from now',
			'One month ago',
			'One month from now'
		]);
		await page.getByRole('option', { name: 'One week ago' }).click();
		// From October 7 on
		await expect(
			chips.getByRole('button', { name: 'Date: Is on or after One week ago' })
		).toBeVisible();
		await expect(page.getByLabel('30 of 60 pages', { exact: true })).toBeVisible();
		await expect
			.poll(() => playground.read('daily/database.yaml'))
			.toMatch(/- property: Date\n\s+on_or_after: one_week_ago/);
	});

	test('should filter a view block by its chips and write the block', async ({
		page,
		workspace
	}) => {
		await workspace.write('Books.md', 'Shelf:\n\n```kioku.view@1\ndatabase: reading-list\n```\n');
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Books' }).click();
		const embed = page.getByRole('region', { name: 'Reading list · All' });
		await expect(embed.getByLabel('3 pages')).toBeVisible();

		await clickOnHover(embed, embed.getByRole('button', { name: 'Filter', exact: true }));
		await page.getByRole('option', { name: 'Status' }).click();
		await page.getByRole('checkbox', { name: 'Done' }).click();
		await page.keyboard.press('Escape');
		await expect(embed.getByRole('button', { name: 'Status: Done' })).toBeVisible();
		await expect(embed.getByLabel('1 page')).toBeVisible();
		await expect
			.poll(() => workspace.read('Books.md'))
			.toContain('filter:\n  - property: Status\n    is: Done\n```');
	});

	test('should show the filters of the saved view a block shows beside its own, count them all and open the view', async ({
		page,
		workspace
	}) => {
		const database = await workspace.read('reading-list/database.yaml');
		await workspace.write(
			'reading-list/database.yaml',
			`${database.trimEnd()}\n  - name: Unfinished\n    filter:\n      - property: Status\n        is_not: Done\n`
		);
		await workspace.write(
			'Books.md',
			'```kioku.view@1\ndatabase: reading-list\nview: Unfinished\nfilter:\n  - property: Rating\n    is_empty: true\n```\n'
		);
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Books' }).click();
		const embed = page.getByRole('region', { name: 'Reading list · Unfinished' });

		// View settings counts both, and its row shows the chips, the saved view's first
		await clickOnHover(embed, embed.getByRole('button', { name: 'View settings' }));
		const row = page.getByRole('menuitem', { name: 'Filter' });
		await expect(row).toContainText('2 filters');
		await row.click();
		const chips = embed.getByRole('toolbar', { name: 'Filters and sorts' });
		await expect(chips.getByRole('button')).toHaveText([
			'Status: Is not Done',
			'Rating: Is empty',
			'Filter'
		]);

		// The saved view's can't be removed here: its pill says where it is from and opens it there
		await chips.getByRole('button', { name: 'Status: Is not Done' }).click();
		await expect(page.getByText('From the view “Unfinished” of Reading list')).toBeVisible();
		await page.getByRole('button', { name: 'Edit in Reading list' }).click();
		await expect(page.getByRole('button', { name: 'Unfinished' })).toHaveAttribute(
			'data-current',
			''
		);
		await expect.poll(() => rowTitles(page)).toEqual(['Four Thousand Weeks', 'The Dispossessed']);
	});
});
