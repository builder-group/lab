import { execFileSync } from 'node:child_process';
import type { Page } from '@playwright/test';
import { editor, expect, showChanges, sidebar, test } from './test';

/** Counts the window's calls of `command` from now on */
function countCalls(page: Page, command: string): () => number {
	let count = 0;
	page.on('request', (request) => {
		if (request.url().endsWith(`/invoke/${command}`)) {
			count += 1;
		}
	});
	return () => count;
}

// Rust's watcher tells the window of changes on disk, so nothing polls
test.describe('changes on disk', () => {
	test('should show a file written outside within 500 ms, and ask nothing while nothing changes', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await expect(sidebar(page).getByRole('button', { name: 'Welcome' })).toBeVisible();
		const changesCalls = countCalls(page, 'changes');
		await page.waitForTimeout(2000);
		expect(changesCalls()).toBe(0);

		await workspace.write('Compost.md', 'Turn it weekly.\n');
		await expect(sidebar(page).getByRole('button', { name: 'Compost', exact: true })).toBeVisible({
			timeout: 500
		});
	});

	test("should show an agent's write through kioku mcp on the open page within 500 ms", async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('button', { name: 'Garden plan' }).click();
		await expect(editor(page)).toContainText('Tomatoes along the fence.');

		await workspace
			.agent()
			.edit('Garden plan.md', 'Tomatoes along the fence.\n\nBasil between.\n', 'Add basil');
		await expect(editor(page)).toContainText('Basil between.', { timeout: 500 });
	});

	test('should show versions and branches made outside the app', async ({ page, workspace }) => {
		await workspace.open(page);
		await showChanges(page);
		const graph = sidebar(page).getByRole('list', { name: 'Version graph' });
		await expect(graph.getByRole('button', { name: /Create workspace/ })).toBeVisible();

		await workspace.write('Compost.md', 'Turn it weekly.\n');
		workspace.commit('Plan the compost');
		await expect(graph.getByRole('button', { name: /Plan the compost/ })).toBeVisible();

		execFileSync('git', ['-C', workspace.root, 'checkout', '-q', '-b', 'trip']);
		await expect(graph.getByText('trip', { exact: true })).toBeVisible();
	});
});
