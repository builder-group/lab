import type { Page } from '@playwright/test';
import { editor, expect, notInVersion, showChanges, sidebar, test } from './test';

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
		// Nothing counts down: the edits wait in their own section, which says nothing about when
		const changes = await showChanges(page);
		await expect(notInVersion(page).getByRole('button', { name: 'Welcome' })).toBeVisible();
		await expect(changes.getByText(/min idle/)).toHaveCount(0);
		expect(workspace.versions()).toEqual(['Create workspace']);

		await setIdle(page, 500);
		await expect
			.poll(() => workspace.versions())
			.toEqual(['Edited Garden plan and Welcome', 'Create workspace']);
		await expect(notInVersion(page).getByText('Everything is in a version')).toBeVisible();
	});

	test('should show what waits for review, your edits and the versions in their own sections', async ({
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
		await workspace.write('Compost.md', 'Turn it weekly.\n');

		const changes = await showChanges(page);
		const section = (name: string) => changes.getByRole('region', { name, exact: true });
		const waiting = section('Waiting for your review');
		await expect(waiting.getByRole('heading', { name: 'Waiting for your review' })).toBeVisible();
		await expect(waiting.getByText(/Not applied until you keep them/)).toBeVisible();
		const set = waiting.getByRole('region', { name: 'Suggested by Claude Code' });
		await expect(set.getByRole('img', { name: 'Claude Code' })).toBeVisible();
		await expect(set.getByText('Finish the marmalade')).toBeVisible();
		await expect(set.getByRole('button', { name: 'Welcome' })).toBeVisible();
		await expect(
			waiting.getByRole('region', { name: 'Changed outside Kioku' }).getByRole('button', {
				name: 'Compost'
			})
		).toBeVisible();

		const yours = section('Not in a version yet');
		await expect(yours.getByRole('heading', { name: 'Not in a version yet' })).toBeVisible();
		await expect(yours.getByText('Your own edits, saved on disk.')).toBeVisible();
		await expect(yours.getByRole('button', { name: 'Garden plan' })).toBeVisible();
		await expect(yours.getByRole('button', { name: 'Welcome' })).toBeHidden();
		await expect(yours.getByRole('button', { name: /^Save version/ })).toBeVisible();

		const versions = section('Versions');
		await expect(versions.getByRole('heading', { name: 'Versions' })).toBeVisible();
		await expect(
			versions.getByRole('list', { name: 'Version graph' }).getByRole('button', {
				name: /Create workspace/
			})
		).toBeVisible();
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
		const agentVersion = graph.getByRole('button', { name: /Finish the marmalade/ });
		await expect(agentVersion).toContainText('Claude Code');
		// Its dot on the line is the agent's avatar
		await expect(agentVersion.locator('.agent-avatar')).toHaveText('CC');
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
		await page.getByRole('menuitem', { name: 'Version settings…' }).click();
		const settings = page.getByRole('dialog', { name: 'Version settings' });
		await settings.getByRole('combobox', { name: 'Make versions' }).click();
		await page.getByRole('option', { name: 'Only when I save' }).click();
		await expect(settings.getByRole('combobox', { name: 'After a break of' })).toBeHidden();
		await page.keyboard.press('Escape');
		await expect(settings).toBeHidden();
		await changes.getByRole('button', { name: 'Back to pages' }).click();
		await setIdle(page, 300);
		await typeOn(page, 'Garden plan', 'Tomatoes along the fence.', ' Beans by the shed.');
		await expect.poll(() => workspace.read('Garden plan.md')).toContain('Beans');

		await page.waitForTimeout(3000);
		expect(workspace.versions()).toEqual(['Create workspace']);
		await showChanges(page);
		await expect(notInVersion(page).getByRole('button', { name: 'Garden plan' })).toBeVisible();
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
