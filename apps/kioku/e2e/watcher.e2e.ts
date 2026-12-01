import { execFileSync } from 'node:child_process';
import type { Page } from '@playwright/test';
import { budget, editor, expect, settled, showHistory, sidebar, test } from './test';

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

/** The window's calls from now on, each as its command and the path it names, such as `read_text Welcome.md` */
function recordCalls(page: Page): () => string[] {
	const calls: string[] = [];
	page.on('request', (request) => {
		const command = /\/invoke\/(\w+)$/.exec(request.url())?.[1];
		if (command != null) {
			const args = (request.postDataJSON() ?? {}) as { path?: unknown };
			calls.push(typeof args.path === 'string' ? `${command} ${args.path}` : command);
		}
	});
	return () => calls;
}

// Rust's watcher tells the window of changes on disk, so nothing polls
test.describe('changes on disk', () => {
	test(
		'should show a file written outside within 500 ms, and ask nothing while nothing changes @smoke',
		{
			tag: '@budget'
		},
		async ({ page, workspace }) => {
			await workspace.open(page);
			await expect(sidebar(page).getByRole('treeitem', { name: 'Welcome' })).toBeVisible();
			await settled(page);
			// Two seconds of the window's own time, in which a poll would ask
			const changesCalls = countCalls(page, 'changes');
			await settled(page, 2000);
			expect(changesCalls()).toBe(0);

			await workspace.write('Compost.md', 'Turn it weekly.\n');
			await expect(
				sidebar(page).getByRole('treeitem', { name: 'Compost', exact: true })
			).toBeVisible(budget(500));
		}
	);

	test(
		"should show an agent's write through kioku mcp on the open page within 500 ms",
		{
			tag: '@budget'
		},
		async ({ page, workspace }) => {
			await workspace.open(page);
			await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click();
			await expect(editor(page)).toContainText('Tomatoes along the fence.');

			await workspace
				.agent()
				.edit(
					'garden-plan.md',
					'---\ntitle: Garden plan\n---\nTomatoes along the fence.\n\nBasil between.\n',
					'Add basil'
				);
			await expect(editor(page)).toContainText('Basil between.', budget(500));
		}
	);

	test('should show versions and branches made outside the app', async ({ page, workspace }) => {
		await workspace.open(page);
		const history = await showHistory(page);
		await expect(history.getByRole('button', { name: /Create workspace/ })).toBeVisible();

		await workspace.write('Compost.md', 'Turn it weekly.\n');
		workspace.commit('Plan the compost');
		await expect(history.getByRole('button', { name: /Plan the compost/ })).toBeVisible();

		execFileSync('git', ['-C', workspace.root, 'checkout', '-q', '-b', 'trip']);
		await expect(history.getByText('trip', { exact: true })).toBeVisible();
	});
});

// The app's own writes reach the open pages they changed, and only those, without reading back what a page wrote
test.describe('own writes', () => {
	test('should save typing without reading the page or the file tree back', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click();
		await editor(page).getByText('Tomatoes along the fence.').click();
		await page.keyboard.press('End');
		const calls = recordCalls(page);
		await page.keyboard.type(' Beans by the shed.');
		await expect
			.poll(() => workspace.read('garden-plan.md'))
			.toBe('---\ntitle: Garden plan\n---\nTomatoes along the fence. Beans by the shed.\n');

		// The change list follows the save, and the next version's name is read last
		await expect.poll(() => calls().includes('version_message')).toBe(true);
		await settled(page);
		const reads = calls().filter((call) =>
			/^(read_text|list_files|page_icons|page_orders)\b/.test(call)
		);
		expect(reads).toEqual([]);
	});

	test('should read again only the open pages a write changed', async ({ page, workspace }) => {
		await workspace.write('Compost.md', 'Turn it weekly.\n');
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click();
		await expect(editor(page)).toContainText('Tomatoes along the fence.');
		const item = sidebar(page).getByRole('treeitem', { name: 'Compost' });
		await item.hover();
		await item.getByRole('button', { name: 'More' }).click();
		await page.getByRole('menuitem', { name: 'Move to Trash' }).click();
		await expect.poll(() => workspace.exists('Compost.md')).toBe(false);

		const calls = recordCalls(page);
		await page.getByRole('button', { name: 'Restore' }).click();
		await expect(item).toBeVisible();
		await settled(page);
		expect(calls()).not.toContain('read_text Garden plan.md');
	});
});
