import type { Page } from '@playwright/test';
import { expect, notInVersion, sidebar, test, type TWorkspace } from './test';

/** Two versions of Garden plan and one of Welcome after the fixture's first, then Garden plan's history open */
async function openHistory(page: Page, workspace: TWorkspace): Promise<void> {
	await workspace.write('Garden plan.md', 'Tomatoes by the wall.\n');
	workspace.commit('Move the tomatoes');
	await workspace.write('Welcome.md', 'Hello.\n');
	workspace.commit('Greet');
	await workspace.open(page);
	await sidebar(page).getByRole('button', { name: 'Garden plan' }).click();
	await page.getByRole('button', { name: /^Edited / }).click();
}

function graph(page: Page) {
	return sidebar(page).getByRole('list', { name: 'Version graph' });
}

test.describe('page history', () => {
	test("should show only this page's history from Edited", async ({ page, workspace }) => {
		await openHistory(page, workspace);

		await expect(sidebar(page).getByText('History', { exact: true })).toBeVisible();
		await expect(graph(page).getByRole('listitem')).toHaveCount(2);
		await expect(graph(page).getByRole('button', { name: /Move the tomatoes/ })).toBeVisible();
		await expect(graph(page).getByRole('button', { name: /Create workspace/ })).toBeVisible();
		await expect(graph(page).getByText('Greet')).toBeHidden();
		// The edit the top bar named opens: the page as that version left it, its change marked
		await expect(page.getByRole('tab', { name: 'History: Garden plan' })).toBeVisible();
		const main = page.getByRole('main');
		await expect(main.getByRole('heading', { name: 'Garden plan', level: 1 })).toBeVisible();
		const change = main.getByRole('group', { name: 'Change' }).first();
		await expect(change.locator('ins').first()).toHaveText('by');
		await expect(change.locator('del').first()).toHaveText('along');
	});

	test('should show the page at a version, against the one before or against now', async ({
		page,
		workspace
	}) => {
		await openHistory(page, workspace);
		await graph(page)
			.getByRole('button', { name: /Create workspace/ })
			.click();

		const main = page.getByRole('main');
		await expect(main.getByText('Tomatoes along the fence.')).toBeVisible();
		await expect(main.getByText('Marks what Restore would change')).toBeHidden();
		await main.getByRole('button', { name: 'Compare with now' }).click();
		await expect(main.getByText('Marks what Restore would change')).toBeVisible();
		// Against now, the line diff reads from the page today to the version
		await main.getByRole('button', { name: 'Markdown', exact: true }).click();
		const line = (type: string) =>
			main.locator(`diffs-container [data-line][data-line-type="${type}"]`).first();
		await expect(line('change-deletion')).toContainText('Tomatoes by the wall.');
		await expect(line('change-addition')).toContainText('Tomatoes along the fence.');
	});

	test('should restore a version as an edit of yours to review and save', async ({
		page,
		workspace
	}) => {
		const original = await workspace.read('Garden plan.md');
		await openHistory(page, workspace);
		await graph(page)
			.getByRole('button', { name: /Create workspace/ })
			.click();
		await page.getByRole('main').getByRole('button', { name: 'Restore this version' }).click();

		await expect.poll(() => workspace.read('Garden plan.md')).toBe(original);
		// Not a version yet: it waits as your edit, at the top of the page's history
		expect(workspace.versions()).toEqual(['Greet', 'Move the tomatoes', 'Create workspace']);
		await expect(
			page.getByRole('main').getByText('edited this · not in a version yet')
		).toBeVisible();
		await expect(notInVersion(page).getByRole('button', { name: 'Garden plan' })).toBeVisible();
		await sidebar(page).getByRole('button', { name: 'Back to pages' }).click();
		await page.keyboard.press('Meta+s');
		await expect.poll(() => workspace.versions()[0]).toBe('Edited Garden plan');
	});
});

test.describe('changes sidebar', () => {
	test('should return to Pages when the review tab closes or goes back', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await workspace.suggest({
			agent: 'Claude Code',
			title: 'Move the tomatoes',
			files: [{ path: 'Garden plan.md', text: 'Tomatoes by the wall.\n', reason: 'Sunnier' }]
		});
		const backToPages = sidebar(page).getByRole('button', { name: 'Back to pages' });
		const search = sidebar(page).getByRole('button', { name: /^Search/ });
		await sidebar(page).getByRole('button', { name: 'Welcome' }).click();

		// Going back to the page
		await page.keyboard.press('Meta+Shift+KeyG');
		await sidebar(page).getByRole('button', { name: 'Garden plan' }).click();
		await expect(page.getByRole('tab', { name: 'Review: Garden plan' })).toBeVisible();
		await page.keyboard.press('Meta+BracketLeft');
		await expect(backToPages).toBeHidden();
		await expect(search).toBeVisible();

		// Closing the review's tab
		await page.keyboard.press('Meta+Shift+KeyG');
		await sidebar(page).getByRole('button', { name: 'Garden plan' }).click();
		await expect(page.getByRole('tab', { name: 'Review: Garden plan' })).toBeVisible();
		await page.keyboard.press('Meta+w');
		await expect(page.getByRole('tab', { name: 'Review: Garden plan' })).toBeHidden();
		await expect(backToPages).toBeHidden();
		await expect(search).toBeVisible();
	});
});
