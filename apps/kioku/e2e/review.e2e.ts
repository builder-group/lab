import type { Locator, Page } from '@playwright/test';
import {
	changesList,
	editor,
	expect,
	historyList,
	showChanges,
	sidebar,
	sidebarTab,
	test
} from './test';

const GARDEN =
	'---\ntitle: Garden plan\n---\nTomatoes along the fence.\n\nPeas by the gate.\n\nWater on Sundays.\n';

/** A changed file's row in Changes */
function changeRow(page: Page, title: string): Locator {
	return changesList(page)
		.getByRole('treeitem')
		.filter({ has: page.getByRole('button', { name: title, exact: true }) });
}

// The test plays another app by writing the page's file itself, outside Kioku
test.describe('outside changes', () => {
	test('should merge an outside edit into the open page while you keep typing, credited to Outside Kioku @smoke', async ({
		page,
		workspace
	}) => {
		await workspace.write('garden-plan.md', GARDEN);
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click();
		await editor(page).getByText('Tomatoes along the fence.').click();
		await page.keyboard.press('End');

		// Another app writes the file as it had it, before the typing reached the disk
		const typing = page.keyboard.type(' Beans and squash.', { delay: 30 });
		await workspace.write('garden-plan.md', GARDEN.replace('Sundays.', 'Sundays and Wednesdays.'));
		await expect(editor(page)).toContainText('Wednesdays');
		await typing;
		// The page never locks: no bar, and the typing goes on in the same place
		await expect(editor(page)).toHaveAttribute('contenteditable', 'true');
		await page.keyboard.type(' Done.');
		await expect(page.getByRole('toolbar', { name: 'Changed outside Kioku' })).toHaveCount(0);

		const both =
			'---\ntitle: Garden plan\n---\nTomatoes along the fence. Beans and squash. Done.\n\nPeas by the gate.\n\nWater on Sundays and Wednesdays.\n';
		await expect.poll(() => workspace.read('garden-plan.md')).toBe(both);
		await expect(editor(page)).toContainText('Tomatoes along the fence. Beans and squash. Done.');

		// Changes credits the file to Outside Kioku and to you, and nothing waits for a decision
		await showChanges(page);
		const row = changeRow(page, 'Garden plan');
		await page.mouse.move(800, 600);
		await expect(row.getByRole('img', { name: 'Changed outside Kioku' })).toBeVisible();
		await expect(row.getByRole('img', { name: 'Kioku Test' })).toBeVisible();
		await expect(sidebarTab(page, 'Versions').locator('[data-state="review"]')).toHaveCount(0);
		await expect(row.getByRole('button', { name: 'Keep', exact: true })).toHaveCount(0);
	});

	test("should discard an outside edit back to the person's last text, and bring it back with Undo", async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click();
		await editor(page).getByText('Tomatoes along the fence.').click();
		await page.keyboard.press('End');
		await page.keyboard.type(' Beans by the shed.');
		const yourText = '---\ntitle: Garden plan\n---\nTomatoes along the fence. Beans by the shed.\n';
		await expect.poll(() => workspace.read('garden-plan.md')).toBe(yourText);

		const otherText = '---\ntitle: Garden plan\n---\nRewritten by another app.\n';
		await workspace.write('garden-plan.md', otherText);
		await expect(editor(page)).toContainText('Rewritten by another app.');
		await expect(editor(page)).toHaveAttribute('contenteditable', 'true');

		await showChanges(page);
		const row = changeRow(page, 'Garden plan');
		await expect(row.getByRole('img', { name: 'Changed outside Kioku' })).toBeVisible();
		await row.hover();
		await row.getByRole('button', { name: 'Discard changes' }).click();

		// Discard takes out only the outside change: the person's typing stays, not the last version
		await expect.poll(() => workspace.read('garden-plan.md')).toBe(yourText);
		await sidebarTab(page, 'Home').click();
		await expect(editor(page)).toContainText('Beans by the shed.');

		// Undo puts the outside edit back, credited to Outside Kioku again
		await page.getByRole('button', { name: 'Undo' }).click();
		await expect.poll(() => workspace.read('garden-plan.md')).toBe(otherText);
		await expect(editor(page)).toContainText('Rewritten by another app.');
		await showChanges(page);
		await expect(row.getByRole('img', { name: 'Changed outside Kioku' })).toBeVisible();
	});

	test('should save an outside edit as a version of its own, with its trailer and its mark in History', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click();
		await editor(page).getByText('Tomatoes along the fence.').click();
		await page.keyboard.press('End');
		await page.keyboard.type(' Beans by the shed.');
		await expect.poll(() => workspace.read('garden-plan.md')).toContain('Beans');
		await workspace.write('welcome.md', '---\ntitle: Welcome\n---\nRewritten by another app.\n');

		await showChanges(page);
		await expect(
			changeRow(page, 'Welcome').getByRole('img', { name: 'Changed outside Kioku' })
		).toBeVisible();
		await sidebar(page).getByRole('button', { name: 'Save version' }).click();

		await expect
			.poll(() => workspace.versions())
			.toEqual(['Edited Welcome', 'Edited Garden plan', 'Create workspace']);
		expect(workspace.lastVersion()).toBe('Edited Welcome\n\nKioku-Outside: welcome.md');
		await expect(changesList(page).getByRole('treeitem')).toHaveCount(0);
		const version = historyList(page).getByRole('listitem', {
			name: 'Edited Welcome',
			exact: true
		});
		await expect(version.getByRole('img', { name: 'Changed outside Kioku' })).toBeVisible();
		await expect(version.getByRole('button')).toHaveAccessibleName(
			/^Edited Welcome, Something outside Kioku, /
		);
	});
});

test.describe('review in the page', () => {
	test('should show a change through the editor, read-only, with its marks and Discard per part', async ({
		page,
		workspace
	}) => {
		const table = '| Bed | Crop |\n| --- | --- |\n| A | Peas |';
		await workspace.write(
			'garden-plan.md',
			`---\ntitle: Garden plan\n---\nTomatoes along the fence.\n\n${table}\n\nWater on Sundays.\n`
		);
		workspace.commit();
		await workspace.open(page);
		await workspace
			.agent()
			.edit(
				'garden-plan.md',
				`---\ntitle: Garden plan\n---\nTomatoes along the sunny fence.\n\n${table}\n\nWater on Sundays.\n\nMulch in May.\n`,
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
		await expect.poll(() => workspace.read('garden-plan.md')).not.toContain('Mulch');
		expect(await workspace.read('garden-plan.md')).toContain('sunny fence');
		await expect(changes).toHaveCount(1);
	});

	test('should show a removed nested item as its own struck line under its parent', async ({
		page,
		workspace
	}) => {
		await workspace.write(
			'garden-plan.md',
			'---\ntitle: Garden plan\n---\n- Called the van dealer\n  - Ask about the L2H3 prices\n- Book the test drive\n'
		);
		workspace.commit();
		await workspace.open(page);
		await workspace
			.agent()
			.edit(
				'garden-plan.md',
				'---\ntitle: Garden plan\n---\n- Called the van dealer\n- Book the test drive\n',
				'Tidy the list'
			);
		await showChanges(page);
		await changesList(page).getByRole('button', { name: 'Garden plan', exact: true }).click();

		const change = page.getByRole('main').getByRole('group', { name: 'Change' });
		const removed = change.locator('del', { hasText: 'Ask about the L2H3 prices' });
		await expect(removed).toHaveCount(1);
		// Its own line, not joined onto the item above it
		await expect(removed).not.toContainText('Called the van dealer');
		await expect(change.locator('del', { hasText: 'Called the van dealer' })).toHaveCount(0);
	});
});
