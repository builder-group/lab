import { editor, expect, sidebar, test } from './test';

// The test plays an agent by writing the page's file itself, outside the app
test.describe('outside changes', () => {
	test('should show an outside edit for review and keep it', async ({ page, workspace }) => {
		await workspace.open(page);
		await sidebar(page).getByRole('button', { name: 'Garden plan' }).click();
		await expect(editor(page)).toContainText('Tomatoes along the fence.');

		const agentText = 'Tomatoes along the fence.\n\nAn agent added peppers.\n';
		await workspace.write('Garden plan.md', agentText);
		await expect(page.getByText('Changed outside Kioku')).toBeVisible();
		await expect(sidebar(page).getByRole('button', { name: '1 to review' })).toBeVisible();
		// The diff replaces the editor until the change is kept or undone
		await expect(editor(page)).toBeHidden();
		await expect(page.getByText('An agent added peppers.')).toBeVisible();

		await page.getByRole('button', { name: 'Keep', exact: true }).click();
		await expect(page.getByText('Changed outside Kioku')).toBeHidden();
		await expect(editor(page)).toContainText('An agent added peppers.');
		expect(await workspace.read('Garden plan.md')).toBe(agentText);
		// A kept change counts as the person's own, so it goes into the next version
		await expect(
			sidebar(page).getByRole('button', { name: '1 edit not in a version' })
		).toBeVisible();
	});

	test("should restore the person's last text when undoing an outside edit", async ({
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
		await expect(page.getByText('Changed outside Kioku')).toBeVisible();
		await page.getByRole('button', { name: 'Undo', exact: true }).click();

		// Undo brings back the unsaved typing, not the last version
		await expect.poll(() => workspace.read('Garden plan.md')).toBe(yourText);
		await expect(page.getByText('Changed outside Kioku')).toBeHidden();
		await expect(editor(page)).toContainText('Beans by the shed.');
		await expect(
			sidebar(page).getByRole('button', { name: '1 edit not in a version' })
		).toBeVisible();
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
		const panel = page.getByRole('complementary');
		await expect(panel.getByRole('heading', { name: 'Needs your review' })).toBeVisible();
		await panel.getByRole('button', { name: /^Save version/ }).click();

		await expect.poll(() => workspace.versions()).toEqual(['Edit Garden plan', 'Create workspace']);
		await expect(panel.getByRole('heading', { name: 'Needs your review' })).toBeVisible();
		await expect(panel.getByRole('heading', { name: 'Your edits' })).toBeHidden();
	});
});
