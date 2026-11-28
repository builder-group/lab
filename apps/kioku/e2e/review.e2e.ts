import { editor, expect, showChanges, sidebar, test } from './test';

// The test plays an agent by writing the page's file itself, outside the app
test.describe('outside changes', () => {
	test('should show an outside edit for review and keep it', async ({ page, workspace }) => {
		await workspace.open(page);
		await sidebar(page).getByRole('button', { name: 'Garden plan' }).click();
		await expect(editor(page)).toContainText('Tomatoes along the fence.');

		const agentText = 'Tomatoes along the fence.\n\nAn agent added peppers.\n';
		await workspace.write('Garden plan.md', agentText);
		const bar = page.getByRole('status').filter({ hasText: 'Changed outside Kioku' });
		await expect(bar).toBeVisible();
		await expect(sidebar(page).getByRole('button', { name: '1 to review' })).toBeVisible();
		// The page shows the change in place and can't be edited until it is kept or discarded
		const change = page.getByRole('main').getByRole('group', { name: 'Outside change' });
		await expect(change).toContainText('An agent added peppers.');
		await expect(editor(page)).toBeHidden();
		await change.click();
		await page.keyboard.press('e');
		await expect(editor(page)).toBeHidden();

		await bar.getByRole('button', { name: 'See diff' }).click();
		const main = page.getByRole('main');
		await expect(main.getByText('An agent added peppers.')).toBeVisible();
		await expect(main.getByText("Kioku didn't make this change")).toBeVisible();
		await main.getByRole('button', { name: 'Keep', exact: true }).click();
		await expect(main.getByText('Nothing left to review here')).toBeVisible();
		expect(await workspace.read('Garden plan.md')).toBe(agentText);

		await main.getByRole('button', { name: 'Open page' }).click();
		await expect(page.getByText('Changed outside Kioku')).toBeHidden();
		await expect(editor(page)).toContainText('An agent added peppers.');
		await expect(editor(page)).toHaveAttribute('contenteditable', 'true');
		// A kept change counts as the person's own, so it goes into the next version
		const changes = await showChanges(page);
		await expect(changes.getByRole('heading', { name: 'Your edits' })).toBeVisible();
		await expect(changes.getByRole('button', { name: 'Garden plan' })).toBeVisible();
	});

	test("should restore the person's last text when discarding an outside edit", async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('button', { name: 'Garden plan' }).click();
		await editor(page).getByText('Tomatoes along the fence.').click();
		await page.keyboard.press('End');
		await page.keyboard.type(' Beans by the shed.');
		const yourText = 'Tomatoes along the fence. Beans by the shed.\n';
		await expect.poll(() => workspace.read('Garden plan.md')).toBe(yourText);

		await workspace.write('Garden plan.md', 'Rewritten by an agent.\n');
		await page.getByRole('status').getByRole('button', { name: 'See diff' }).click();
		await page.getByRole('main').getByRole('button', { name: 'Discard', exact: true }).click();

		// Discard brings back the unsaved typing, not the last version
		await expect.poll(() => workspace.read('Garden plan.md')).toBe(yourText);
		await page.keyboard.press('Meta+BracketLeft');
		await expect(page.getByText('Changed outside Kioku')).toBeHidden();
		await expect(editor(page)).toContainText('Beans by the shed.');
		const changes = await showChanges(page);
		await expect(changes.getByRole('heading', { name: 'Your edits' })).toBeVisible();
		await expect(changes.getByRole('heading', { name: 'Changed outside Kioku' })).toBeHidden();
	});

	test('should keep an outside edit out of a saved version', async ({ page, workspace }) => {
		await workspace.open(page);
		await sidebar(page).getByRole('button', { name: 'Garden plan' }).click();
		await editor(page).getByText('Tomatoes along the fence.').click();
		await page.keyboard.press('End');
		await page.keyboard.type(' Beans by the shed.');
		await expect.poll(() => workspace.read('Garden plan.md')).toContain('Beans');
		await workspace.write('Welcome.md', 'Rewritten by an agent.\n');

		await sidebar(page).getByRole('button', { name: '1 to review' }).click();
		const changes = sidebar(page);
		await expect(changes.getByRole('heading', { name: 'Changed outside Kioku' })).toBeVisible();
		await changes.getByRole('button', { name: /^Save version/ }).click();

		await expect
			.poll(() => workspace.versions())
			.toEqual(['Edited Garden plan', 'Create workspace']);
		await expect(changes.getByRole('heading', { name: 'Changed outside Kioku' })).toBeVisible();
		await expect(changes.getByRole('heading', { name: 'Your edits' })).toBeHidden();
	});
});
