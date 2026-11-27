import fs from 'node:fs/promises';
import path from 'node:path';
import { editor, expect, sidebar, test } from './test';

test.describe('blocks', () => {
	test('should show the dashboard embedded views with their rows', async ({ page, lifeos }) => {
		await page.clock.setFixedTime(new Date('2026-10-14T12:00:00'));
		const before = await lifeos.read('LifeOS.md');
		await lifeos.open(page);
		await sidebar(page).getByRole('button', { name: 'LifeOS' }).click();

		const pillars = page.getByRole('region', { name: 'Pillars · Active' });
		await expect(pillars.getByText('Health', { exact: true })).toBeVisible();
		const week = page.getByRole('region', { name: 'Daily · This week' });
		await expect(week.getByLabel('7 pages', { exact: true })).toBeVisible();
		await expect(page.getByRole('region', { name: 'Notes · Inbox' })).toContainText(
			'Stretching routine'
		);
		await expect(editor(page).locator('.kioku-callout')).toContainText(
			'Pillars, pipelines and vaults'
		);

		// The embed opens its database
		await pillars.getByRole('button', { name: 'Pillars', exact: true }).click();
		await expect(page.getByRole('heading', { name: 'Pillars' })).toBeVisible();
		expect(await lifeos.read('LifeOS.md')).toBe(before);
	});

	test('should write an embed’s view and filter back into its block', async ({ page, lifeos }) => {
		// No fixed clock: the editor's change events are debounced by the time
		await lifeos.open(page);
		await sidebar(page).getByRole('button', { name: 'LifeOS' }).click();
		const inbox = page.getByRole('region', { name: 'Notes · Inbox' });
		await inbox.getByRole('button', { name: 'View: Inbox' }).click();
		await page.getByRole('menuitemcheckbox', { name: 'All' }).click();
		await expect(page.getByRole('region', { name: 'Notes · All' })).toBeVisible();
		await expect
			.poll(() => lifeos.read('LifeOS.md'))
			.toContain('## Inbox\n\n```kioku-view\ndatabase: Notes\n```\n');
		// Every other block stays as written
		expect(await lifeos.read('LifeOS.md')).toContain(
			'> [!note] Pillars, pipelines and vaults\n> Everything links up to a pillar.\n\n## Pillars'
		);
	});

	test('should create a weekly review from its template listing that week’s tracking', async ({
		page,
		lifeos
	}) => {
		await page.clock.setFixedTime(new Date('2026-10-28T12:00:00'));
		await fs.rm(path.join(lifeos.root, 'Weekly reviews/2026-W44.md'));
		lifeos.commit();
		await lifeos.open(page);
		await sidebar(page).getByRole('button', { name: 'Weekly review', exact: true }).click();

		await expect(page.getByRole('heading', { name: 'Week 44, 2026' })).toBeVisible();
		const tracking = page.getByRole('region', { name: 'Daily Tracking · All' });
		await expect(tracking.getByLabel('7 pages', { exact: true })).toBeVisible();
		await expect(tracking.getByRole('row').filter({ hasText: '2026-10-26' })).toBeVisible();
		const text = await lifeos.read('Weekly reviews/2026-W44.md');
		expect(text).toMatch(/^---\nDate:\n {2}start: 2026-10-26\n {2}end: 2026-11-01\n---\n## Wins\n/);
		expect(text).toContain(
			'```kioku-view\ndatabase: Daily Tracking\nfilter:\n  - property: Week\n    contains: this\n```'
		);
	});

	test('should start a new row from a template chosen next to New', async ({ page, lifeos }) => {
		await lifeos.open(page);
		await sidebar(page).getByRole('button', { name: 'Daily', exact: true }).first().click();
		await page.getByRole('button', { name: 'Choose a template' }).click();
		await expect(page.getByRole('menuitem', { name: /Today/ })).toContainText('Default');
		await page.getByRole('menuitem', { name: /Today/ }).click();
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveValue('Untitled');
		await expect
			.poll(() => lifeos.read('Daily/Untitled.md'))
			.toMatch(/^---\nArchived: false\n---\n## Plan\n\n- \[ \] Three priorities\n/);
	});

	test('should insert callouts and toggles and read them back', async ({ page, workspace }) => {
		await workspace.write('Notes.md', 'Intro\n');
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('button', { name: 'Notes' }).click();
		await editor(page).getByText('Intro').click();
		await page.keyboard.press('End');
		await page.keyboard.press('Enter');
		await page.keyboard.type('/toggle');
		await expect(page.getByText('Toggle list', { exact: true })).toBeVisible();
		await page.keyboard.press('Enter');
		await page.keyboard.type('Details');
		await page.keyboard.press('Enter');
		await page.keyboard.type('Hidden text');
		await expect
			.poll(() => workspace.read('Notes.md'))
			.toBe('Intro\n\n<details><summary>Details</summary>\n\nHidden text\n\n</details>\n');

		await workspace.write(
			'Notes.md',
			'Intro\n\n<details><summary>Details</summary>\n\nHidden text\n\n</details>\n\nEnd\n'
		);
		workspace.commit();
		await page.reload();
		await sidebar(page).getByRole('button', { name: 'Notes' }).click();
		await editor(page).getByText('End', { exact: true }).click();
		await page.keyboard.press('End');
		await page.keyboard.press('Enter');
		await page.keyboard.type('/callout');
		await expect(page.getByText('Callout', { exact: true })).toBeVisible();
		await page.keyboard.press('Enter');
		await page.keyboard.type('Water at dawn');
		await expect
			.poll(() => workspace.read('Notes.md'))
			.toBe(
				'Intro\n\n<details><summary>Details</summary>\n\nHidden text\n\n</details>\n\nEnd\n\n> [!note]\n> Water at dawn\n'
			);

		// Read back: the toggle starts closed and opens in the UI only
		const before = await workspace.read('Notes.md');
		await page.reload();
		await sidebar(page).getByRole('button', { name: 'Notes' }).click();
		await expect(editor(page).locator('.kioku-callout')).toContainText('Water at dawn');
		await expect(editor(page).getByText('Hidden text')).toBeHidden();
		await editor(page).getByRole('button', { name: 'Open toggle' }).click();
		await expect(editor(page).getByText('Hidden text')).toBeVisible();
		await page.waitForTimeout(1000);
		expect(await workspace.read('Notes.md')).toBe(before);
	});

	test('should follow wikilinks and link pages from a [[ search', async ({ page, workspace }) => {
		await workspace.write('Links.md', 'See [[Garden plan]] for beds.\n');
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('button', { name: 'Links' }).click();
		await editor(page).getByRole('link', { name: 'Garden plan' }).click();
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveValue('Garden plan');

		await sidebar(page).getByRole('button', { name: 'Links' }).click();
		await editor(page).getByText('for beds.').click();
		await page.keyboard.press('End');
		await page.keyboard.type(' Also [[Welc');
		const search = page.getByRole('listbox', { name: 'Link to page' });
		await expect(search.getByRole('option', { name: 'Welcome' })).toBeVisible();
		await page.keyboard.press('Enter');
		await expect(search).toBeHidden();
		await expect
			.poll(() => workspace.read('Links.md'))
			.toBe('See [[Garden plan]] for beds. Also [[Welcome]] \n');
	});

	test('should keep every other block byte-identical when one paragraph changes', async ({
		page,
		workspace
	}) => {
		const original = [
			'---',
			'Status:   Draft   # set by an agent',
			'---',
			'Intro with *stars* and __underscores__.',
			'',
			'* star item',
			'* another',
			'',
			'| a | b |',
			'|---|---|',
			'| 1 | 2 |',
			'',
			'<div align="center">html</div>',
			'',
			'```kioku-view',
			'database: Reading list',
			'```',
			'',
			'Edit me here.',
			'',
			''
		].join('\n');
		await workspace.write('Mixed.md', original);
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('button', { name: 'Mixed' }).click();
		await editor(page).getByText('Edit me here.').click();
		await page.keyboard.press('End');
		await page.keyboard.type(' Done');
		await expect
			.poll(() => workspace.read('Mixed.md'))
			.toBe(original.replace('Edit me here.', 'Edit me here. Done'));
	});
});
