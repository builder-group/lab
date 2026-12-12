import type { Page } from '@playwright/test';
import { editor, expect, recordCalls, sidebar, test, type TWorkspace } from '../test';

/**
 * The reads of rows and schemas, once the change list's followers have answered the write, the next version's name
 * being read last
 */
async function quietReads(calls: () => string[]): Promise<string[]> {
	await expect.poll(() => calls().includes('version_message')).toBe(true);
	// Then no call for half a second
	let last = -1;
	const isQuiet = (): boolean => {
		const count = calls().length;
		const quiet = count === last;
		last = count;
		return quiet;
	};
	await expect.poll(isQuiet, { intervals: [500] }).toBe(true);
	return calls().filter((call) => /^(query_rows|read_database)/.test(call));
}

/** A page with a view of Reading list and one of Tasks below its text, opened */
async function openDashboard(page: Page, workspace: TWorkspace): Promise<void> {
	await workspace.write(
		'Tasks/database.yaml',
		'properties:\n  - name: Done\n    type: checkbox\nviews:\n  - name: All\n'
	);
	await workspace.write('Tasks/Water the beans.md', '---\nDone: false\n---\n');
	await workspace.write(
		'Dashboard.md',
		'Plans for the week.\n\n```kioku.view@1\ndatabase: reading-list\n```\n\n```kioku.view@1\ndatabase: Tasks\n```\n'
	);
	workspace.commit();
	await workspace.open(page);
	await sidebar(page).getByRole('treeitem', { name: 'Dashboard' }).click();
	await expect(page.getByRole('region', { name: 'Reading list · All' })).toContainText('Piranesi');
	await expect(page.getByRole('region', { name: 'Tasks · All' })).toContainText('Water the beans');
}

// A view reads its rows again only when a write touches its database, see `useDatabaseRows`
test.describe('database views on disk changes', () => {
	test('should query no view again when typing in the page around them', async ({
		page,
		workspace
	}) => {
		await openDashboard(page, workspace);
		await editor(page).getByText('Plans for the week.').click();
		await page.keyboard.press('End');
		const calls = recordCalls(page);

		await page.keyboard.type(' Read more.');
		await expect
			.poll(() => workspace.read('Dashboard.md'))
			.toContain('Plans for the week. Read more.');

		expect(await quietReads(calls)).toEqual([]);
	});

	test("should query only the edited row's database again after a cell edit", async ({
		page,
		workspace
	}) => {
		await openDashboard(page, workspace);
		const tasks = page.getByRole('region', { name: 'Tasks · All' });
		const calls = recordCalls(page);

		// The Done cell's box, not the rows' selection boxes in the gutter
		await tasks.locator('[data-cell]').getByRole('checkbox').first().click();
		await expect.poll(() => workspace.read('Tasks/Water the beans.md')).toContain('Done: true');

		// Its own read after the write, which the change it caused waits for rather than reading twice; two when the
		// machine is slow enough for the change to arrive first
		const reads = await quietReads(calls);
		expect(reads.length).toBeGreaterThan(0);
		expect(reads.length).toBeLessThanOrEqual(2);
		expect(reads.every((read) => read === 'query_rows Tasks')).toBe(true);
	});
});
