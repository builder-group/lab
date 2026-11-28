import type { Page } from '@playwright/test';
import { editor, expect, showChanges, sidebar, test } from './test';

/** Types at the end of a page's first paragraph, and waits until it is on disk */
async function typeOn(page: Page, title: string, first: string, text: string): Promise<void> {
	await sidebar(page).getByRole('button', { name: title, exact: true }).click();
	await editor(page).getByText(first).click();
	await page.keyboard.press('End');
	await page.keyboard.type(text);
}

/** Shortens the idle break, which the development build reads on every check */
async function setIdle(page: Page, idleMs: number): Promise<void> {
	await page.evaluate((ms) => {
		(window as { kiokuVersionTimers?: { idleMs: number } }).kiokuVersionTimers = { idleMs: ms };
	}, idleMs);
}

test.describe('versions', () => {
	test('should make one version of edits on two pages after a pause', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await typeOn(page, 'Garden plan', 'Tomatoes along the fence.', ' Beans by the shed.');
		await typeOn(page, 'Welcome', 'one jar of marmalade.', ' And honey.');
		await expect.poll(() => workspace.read('Welcome.md')).toContain('And honey.');
		// Nothing counts down: the top section says when the edits become a version
		const changes = await showChanges(page);
		await expect(changes.getByText('Not in a version yet')).toBeVisible();
		await expect(
			changes.getByText('Becomes a version after 15 min idle or when you close Kioku')
		).toBeVisible();
		expect(workspace.versions()).toEqual(['Create workspace']);

		await setIdle(page, 500);
		await expect
			.poll(() => workspace.versions())
			.toEqual(['Edited Garden plan and Welcome', 'Create workspace']);
		await expect(changes.getByText('Nothing to review or save')).toBeVisible();
	});

	test("should version your edits, then a kept agent change set as the agent's", async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await typeOn(page, 'Garden plan', 'Tomatoes along the fence.', ' Beans by the shed.');
		await expect.poll(() => workspace.read('Garden plan.md')).toContain('Beans');
		await workspace.suggest({
			agent: 'Claude Code',
			title: 'Finish the marmalade',
			files: [{ path: 'Welcome.md', text: 'No marmalade left.\n', reason: 'You ate it' }]
		});
		await sidebar(page).getByRole('button', { name: '1 to review' }).click();
		await sidebar(page)
			.getByRole('region', { name: 'Suggested by Claude Code' })
			.getByRole('button', { name: 'Welcome' })
			.click();
		await page.getByRole('main').getByRole('button', { name: 'Keep', exact: true }).click();

		await expect
			.poll(() => workspace.versions())
			.toEqual(['Finish the marmalade', 'Edited Garden plan', 'Create workspace']);
		expect(workspace.lastVersion()).toContain('Kioku-Agent: Claude Code');
		expect(workspace.log(1)).not.toContain('Kioku-Agent');
		// The graph credits each to who made it
		const graph = sidebar(page).getByRole('list', { name: 'Version graph' });
		await expect(graph.getByRole('button', { name: /Finish the marmalade/ })).toContainText(
			'Claude Code'
		);
	});

	test('should make a named version with ⌘S', async ({ page, workspace }) => {
		await workspace.open(page);
		await typeOn(page, 'Garden plan', 'Tomatoes along the fence.', ' Beans by the shed.');
		const changes = await showChanges(page);
		const name = changes.getByRole('textbox', { name: 'Version name' });
		await expect(name).toHaveAttribute('placeholder', 'Edited Garden plan');
		await name.fill('Before restructuring');
		await page.keyboard.press('Meta+s');

		await expect
			.poll(() => workspace.versions())
			.toEqual(['Before restructuring', 'Create workspace']);
		await expect(name).toBeHidden();
	});

	test('should make no version on its own when only saving by hand', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		const changes = await showChanges(page);
		await changes.getByRole('button', { name: 'More actions' }).click();
		await page.getByRole('menuitemradio', { name: 'Only when I save' }).click();
		await changes.getByRole('button', { name: 'Back to pages' }).click();
		await setIdle(page, 300);
		await typeOn(page, 'Garden plan', 'Tomatoes along the fence.', ' Beans by the shed.');
		await expect.poll(() => workspace.read('Garden plan.md')).toContain('Beans');

		await page.waitForTimeout(3000);
		expect(workspace.versions()).toEqual(['Create workspace']);
		await expect(
			(await showChanges(page)).getByText('Becomes a version when you save one')
		).toBeVisible();
	});

	test('should leave outside changes waiting for review out of a version', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await typeOn(page, 'Garden plan', 'Tomatoes along the fence.', ' Beans by the shed.');
		await workspace.write('Welcome.md', 'Rewritten by another app.\n');
		await expect(sidebar(page).getByRole('button', { name: '1 to review' })).toBeVisible();

		await setIdle(page, 500);
		await expect
			.poll(() => workspace.versions())
			.toEqual(['Edited Garden plan', 'Create workspace']);
		expect(await workspace.read('Welcome.md')).toBe('Rewritten by another app.\n');
		await expect(sidebar(page).getByRole('button', { name: '1 to review' })).toBeVisible();
	});

	test('should make a version when the workspace closes', async ({ page, workspace }) => {
		await workspace.open(page);
		await typeOn(page, 'Garden plan', 'Tomatoes along the fence.', ' Beans by the shed.');
		await sidebar(page)
			.getByRole('button', { name: /kioku-e2e-/ })
			.click();
		await page.getByRole('menuitem', { name: 'Close workspace' }).click();

		await expect
			.poll(() => workspace.versions())
			.toEqual(['Edited Garden plan', 'Create workspace']);
		expect(await workspace.read('Garden plan.md')).toContain('Beans by the shed.');
	});
});
