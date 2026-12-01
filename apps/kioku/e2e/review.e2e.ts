import { changesList, editor, expect, showChanges, sidebar, sidebarTab, test } from './test';

// The test plays another app by writing the page's file itself, outside Kioku
test.describe('outside changes', () => {
	test('should show an outside edit for review and keep it', async ({ page, workspace }) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click();
		await expect(editor(page)).toContainText('Tomatoes along the fence.');

		const otherText = 'Tomatoes along the fence.\n\nAnother app added peppers.\n';
		await workspace.write('Garden plan.md', otherText);
		const bar = page.getByRole('toolbar', { name: 'Changed outside Kioku' });
		await expect(bar).toBeVisible();
		await expect(sidebarTab(page, 'Versions').locator('[data-state="review"]')).toBeVisible();
		// The page shows the change in place and can't be edited until it is kept or discarded
		const change = page.getByRole('main').getByRole('group', { name: 'Outside change' });
		await expect(change).toContainText('Another app added peppers.');
		await expect(editor(page)).toBeHidden();

		await bar.getByRole('button', { name: 'Open diff' }).click();
		const main = page.getByRole('main');
		await expect(main.getByText('Another app added peppers.')).toBeVisible();
		await expect(
			main.locator('header').getByRole('img', { name: 'Changed outside Kioku' })
		).toBeVisible();
		await main.getByRole('button', { name: 'Keep', exact: true }).click();
		expect(await workspace.read('Garden plan.md')).toBe(otherText);

		// Keeping leaves the review, and ⌘W goes back to the page, which can be edited again
		await expect(page.getByRole('tab', { name: 'Changes: Garden plan' })).toBeHidden();
		await page.keyboard.press('Meta+w');
		await expect(page.getByText('Changed outside Kioku')).toBeHidden();
		await expect(editor(page)).toContainText('Another app added peppers.');
		await expect(editor(page)).toHaveAttribute('contenteditable', 'true');
		// A kept change counts as the person's own, so it goes into the next version
		await showChanges(page);
		await expect(
			changesList(page).getByRole('button', { name: 'Garden plan', exact: true })
		).toBeVisible();
	});

	test("should restore the person's last text when discarding an outside edit", async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click();
		await editor(page).getByText('Tomatoes along the fence.').click();
		await page.keyboard.press('End');
		await page.keyboard.type(' Beans by the shed.');
		const yourText = 'Tomatoes along the fence. Beans by the shed.\n';
		await expect.poll(() => workspace.read('Garden plan.md')).toBe(yourText);

		await workspace.write('Garden plan.md', 'Rewritten by another app.\n');
		await page
			.getByRole('toolbar', { name: 'Changed outside Kioku' })
			.getByRole('button', { name: 'Open diff' })
			.click();
		await page.getByRole('main').getByRole('button', { name: 'Discard', exact: true }).click();

		// Discard brings back the unsaved typing, not the last version, and leaves the review; ⌘W goes back to the page
		await expect.poll(() => workspace.read('Garden plan.md')).toBe(yourText);
		await page.keyboard.press('Meta+w');
		await expect(page.getByText('Changed outside Kioku')).toBeHidden();
		await expect(editor(page)).toContainText('Beans by the shed.');
		await expect(sidebarTab(page, 'Versions').locator('[data-state="review"]')).toHaveCount(0);
	});

	test('should keep an outside edit out of a saved version', async ({ page, workspace }) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click();
		await editor(page).getByText('Tomatoes along the fence.').click();
		await page.keyboard.press('End');
		await page.keyboard.type(' Beans by the shed.');
		await expect.poll(() => workspace.read('Garden plan.md')).toContain('Beans');
		await workspace.write('Welcome.md', 'Rewritten by another app.\n');

		await expect(sidebarTab(page, 'Versions').locator('[data-state="review"]')).toBeVisible();
		await sidebarTab(page, 'Versions').click();
		const outside = changesList(page)
			.getByRole('treeitem')
			.filter({ has: page.getByRole('button', { name: 'Welcome', exact: true }) });
		await expect(outside.getByRole('img', { name: 'Changed outside Kioku' })).toBeVisible();
		await sidebar(page).getByRole('button', { name: 'Save version' }).click();

		await expect
			.poll(() => workspace.versions())
			.toEqual(['Edited Garden plan', 'Create workspace']);
		await expect(outside).toBeVisible();
		await expect(
			changesList(page).getByRole('button', { name: 'Garden plan', exact: true })
		).toBeHidden();
	});
});

test.describe('review in the page', () => {
	test('should show a change through the editor, read-only, with its marks and Discard per part', async ({
		page,
		workspace
	}) => {
		const table = '| Bed | Crop |\n| --- | --- |\n| A | Peas |';
		await workspace.write(
			'Garden plan.md',
			`Tomatoes along the fence.\n\n${table}\n\nWater on Sundays.\n`
		);
		workspace.commit();
		await workspace.open(page);
		await workspace
			.agent()
			.edit(
				'Garden plan.md',
				`Tomatoes along the sunny fence.\n\n${table}\n\nWater on Sundays.\n\nMulch in May.\n`,
				'Garden notes'
			);
		await showChanges(page);
		await changesList(page).getByRole('button', { name: 'Garden plan', exact: true }).click();

		const main = page.getByRole('main');
		const changes = main.getByRole('group', { name: 'Change' });
		await expect(changes).toHaveCount(2);
		const changed = changes.first().getByRole('textbox', { name: 'Changed text' });
		await expect(changed).toHaveAttribute('contenteditable', 'false');
		await expect(changed.locator('ins')).toHaveText(/sunny/);
		// Unchanged blocks between the changes render through the editor too, a table as its cells
		await expect(main.locator('.kioku-kernel td', { hasText: 'Peas' })).toBeVisible();

		await changes.nth(1).hover();
		await changes.nth(1).getByRole('button', { name: 'Discard' }).click();
		await expect.poll(() => workspace.read('Garden plan.md')).not.toContain('Mulch');
		expect(await workspace.read('Garden plan.md')).toContain('sunny fence');
		await expect(changes).toHaveCount(1);
	});

	test('should show a removed nested item as its own struck line under its parent', async ({
		page,
		workspace
	}) => {
		await workspace.write(
			'Garden plan.md',
			'- Called the van dealer\n  - Ask about the L2H3 prices\n- Book the test drive\n'
		);
		workspace.commit();
		await workspace.open(page);
		await workspace
			.agent()
			.edit('Garden plan.md', '- Called the van dealer\n- Book the test drive\n', 'Tidy the list');
		await showChanges(page);
		await changesList(page).getByRole('button', { name: 'Garden plan', exact: true }).click();

		const change = page.getByRole('main').getByRole('group', { name: 'Change' });
		const removed = change.locator('del', { hasText: 'Ask about the L2H3 prices' });
		await expect(removed).toHaveCount(1);
		// Its own line, not joined onto the item above it
		await expect(removed).not.toContainText('Called the van dealer');
		await expect(change.locator('del', { hasText: 'Called the van dealer' })).toHaveCount(0);
	});

	test('should show a change inside a toggle with the whole toggle', async ({
		page,
		workspace
	}) => {
		await workspace.write(
			'Garden plan.md',
			':::toggle Watering\nWater on Sundays.\n:::\n\nTomatoes along the fence.\n'
		);
		workspace.commit();
		await workspace.open(page);
		await workspace
			.agent()
			.edit(
				'Garden plan.md',
				':::toggle Watering\nWater on Sundays and Thursdays.\n:::\n\nTomatoes along the fence.\n',
				'Water more'
			);
		await showChanges(page);
		await changesList(page).getByRole('button', { name: 'Garden plan', exact: true }).click();

		const changes = page.getByRole('main').getByRole('group', { name: 'Change' });
		await expect(changes).toHaveCount(1);
		await expect(changes.getByRole('button', { name: /^(Open|Close) toggle$/ })).toHaveCount(1);
		await expect(changes.getByText('Watering')).toBeVisible();
	});
});
