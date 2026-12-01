import fs from 'node:fs/promises';
import path from 'node:path';
import { editor, expect, sidebar, test } from './test';

// Saturday, in week 48. The fixture's Daily database repeats its Today template every day, and Weekly reviews its
// Weekly review template every Monday.
const NOW = new Date('2026-11-28T10:00:00');

test.describe('templates', () => {
	test('should list templates next to New and set the default', async ({ page, playground }) => {
		await playground.write('Templates/Daily/Rest day.md', '---\nArchived: true\n---\nSleep in.\n');
		playground.commit();
		await page.clock.setFixedTime(NOW);
		await playground.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Daily', exact: true }).first().click();
		await page.getByRole('button', { name: 'Choose a template' }).click();

		const menu = page.getByRole('menu');
		await expect(menu).toContainText('Templates for Daily');
		await expect(menu.getByRole('menuitem', { name: /^Today/ })).toContainText('Default');
		await expect(menu.getByRole('menuitem', { name: /^Rest day/ })).not.toContainText('Default');
		await expect(menu.getByRole('menuitem', { name: 'New template' })).toBeVisible();

		await menu.getByRole('menuitem', { name: 'More for Rest day' }).click();
		await page.getByRole('menuitem', { name: 'Set as default' }).click();
		await expect
			.poll(() => playground.read('Daily/database.yaml'))
			.toContain('templates:\n  default: Rest day\n  repeat:\n    - template: Today\n');
		await page.keyboard.press('Escape');

		// New starts from it
		await page.getByRole('button', { name: 'New page in Daily' }).click();
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveValue('');
		await expect.poll(() => playground.read('Daily/Untitled.md')).toContain('Sleep in.');
	});

	test('should set how a template repeats', async ({ page, playground }) => {
		await page.clock.setFixedTime(NOW);
		await playground.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Weekly reviews' }).click();
		await page.getByRole('button', { name: 'Choose a template' }).click();
		await page.getByRole('menuitem', { name: 'More for Weekly review' }).click();
		await page.getByRole('menuitem', { name: /^Repeat/ }).hover();
		await page.getByRole('menuitemradio', { name: 'Weekly' }).click();

		const dialog = page.getByRole('dialog', { name: /^Repeat “/ });
		await expect(dialog).toContainText('Every week on Monday');
		await dialog.getByRole('button', { name: 'Friday' }).click();
		await expect(dialog).toContainText('Every week on Monday and Friday');
		await dialog.getByRole('button', { name: 'Save' }).click();
		await expect
			.poll(() => playground.read('Weekly reviews/database.yaml'))
			.toContain(
				'  repeat:\n    - template: Weekly review\n      every: week\n      on: [monday, friday]\n'
			);
	});

	test('should show a banner and the presets while editing a template', async ({
		page,
		playground
	}) => {
		await page.clock.setFixedTime(NOW);
		await playground.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Daily', exact: true }).first().click();
		await page.getByRole('button', { name: 'Choose a template' }).click();
		await page.getByRole('menuitem', { name: 'More for Today' }).click();
		await page.getByRole('menuitem', { name: 'Edit' }).click();

		const banner = page.getByRole('status').filter({ hasText: 'editing a template' });
		await expect(banner).toHaveText(/You're editing a template in Daily/);
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveValue('Today');
		// Stored properties are presets; the date-matched Week is each row's own
		const presets = page.locator('.kioku-properties');
		await expect(presets.getByText('Archived', { exact: true })).toBeVisible();
		await expect(presets.getByText('Week', { exact: true })).toBeHidden();

		await banner.getByRole('button', { name: 'Back' }).click();
		await expect(page.getByRole('heading', { name: 'Daily' })).toBeVisible();
	});

	test('should keep templates out of the sidebar and search, and open them from links', async ({
		page,
		playground
	}) => {
		await playground.write('Templates/Daily/Hammock day.md', 'Sleep in under the quilt.\n');
		await playground.write(
			'Template links.md',
			'See [[Templates/Daily/Today|the daily template]].\n'
		);
		playground.commit();
		await page.clock.setFixedTime(NOW);
		await playground.open(page);
		await expect(sidebar(page).getByRole('treeitem', { name: 'Daily', exact: true })).toHaveCount(
			1
		);
		await expect(sidebar(page).getByRole('treeitem', { name: 'Templates' })).toHaveCount(0);

		// Like Notion's search, ⌘K finds neither a template's title nor its text
		await page.keyboard.press('Meta+k');
		const palette = page.getByRole('dialog', { name: 'Search' });
		const search = palette.getByRole('textbox', { name: 'Search pages or type a command' });
		await search.fill('Hammock');
		await expect(palette.getByText('No matches')).toBeVisible();
		await search.fill('quilt');
		await expect(palette.getByText('No matches')).toBeVisible();
		await page.keyboard.press('Escape');

		await sidebar(page).getByRole('treeitem', { name: 'Template links' }).click();
		await editor(page).getByRole('link', { name: 'the daily template' }).click();
		const banner = page.getByRole('status').filter({ hasText: 'editing a template' });
		await expect(banner).toHaveText(/You're editing a template in Daily/);
	});

	test('should open a new row with its title empty and focused, and Enter going on in its text', async ({
		page,
		playground
	}) => {
		await page.clock.setFixedTime(NOW);
		await playground.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Daily', exact: true }).first().click();
		// New starts from the default template, Today
		await page.getByRole('button', { name: 'New page in Daily' }).click();
		const title = page.getByRole('textbox', { name: 'Page title' });
		await expect(title).toHaveValue('');
		await expect(title).toBeFocused();
		await expect(editor(page)).toContainText('Three priorities');

		await page.keyboard.type('Long run');
		await page.keyboard.press('Enter');
		await expect(editor(page)).toBeFocused();
		await page.keyboard.type('Felt strong');
		await expect
			.poll(() => playground.read('Daily/Long run.md').catch(() => ''))
			.toMatch(/^---\nArchived: false\n---\nFelt strong\n\n## Plan\n/);
		expect(await playground.exists('Daily/Untitled.md')).toBe(false);
	});

	test('should start an empty row from a template', async ({ page, playground }) => {
		await page.clock.setFixedTime(NOW);
		await playground.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Daily', exact: true }).first().click();
		await page.getByRole('button', { name: 'Choose a template' }).click();
		await page.getByRole('menuitem', { name: /^Empty page/ }).click();
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveValue('');

		const picker = page.getByRole('region', { name: 'Start from a template' });
		await expect(picker).toContainText('Press Enter to continue with an empty page');
		await picker.getByRole('button', { name: 'Today' }).click();
		await expect(picker).toBeHidden();
		await expect(editor(page)).toContainText('Three priorities');
		await expect
			.poll(() => playground.read('Daily/Untitled.md'))
			.toMatch(/^---\nArchived: false\n---\n## Plan\n\n- \[ \] Three priorities\n/);
	});

	test('should put the template choice aside once Enter goes into a new row’s text, as Notion does', async ({
		page,
		playground
	}) => {
		await page.clock.setFixedTime(NOW);
		await playground.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Daily', exact: true }).first().click();
		await page.getByRole('button', { name: 'Choose a template' }).click();
		await page.getByRole('menuitem', { name: /^Empty page/ }).click();
		const picker = page.getByRole('region', { name: 'Start from a template' });
		await expect(picker).toBeVisible();

		// No waits, as a person types right after New
		await page.keyboard.type('Rest day');
		await page.keyboard.press('Enter');
		await page.keyboard.type('Slept in.');
		await expect
			.poll(() => playground.read('Daily/Rest day.md').catch(() => ''))
			.toContain('Slept in.');
		await expect(picker).toBeHidden();
		await expect(editor(page)).toBeFocused();
	});

	test('should make today’s and this week’s pages once when the workspace opens', async ({
		page,
		playground
	}) => {
		await page.clock.setFixedTime(NOW);
		await playground.open(page);

		await expect.poll(() => playground.exists('Daily/2026-11-28.md')).toBe(true);
		const today = await playground.read('Daily/2026-11-28.md');
		expect(today).toMatch(/^---\nArchived: false\nDate: 2026-11-28\n---\n## Plan\n/);
		// The week from Monday to Sunday, not made up for the weeks before
		await expect.poll(() => playground.exists('Weekly reviews/2026-W48.md')).toBe(true);
		expect(await playground.read('Weekly reviews/2026-W48.md')).toMatch(
			/^---\nDate: \{ start: 2026-11-23, end: 2026-11-29 \}\n---\n## Wins\n/
		);
		expect(await playground.exists('Weekly reviews/2026-W47.md')).toBe(false);

		// Opening again makes nothing new, and a page deleted after it was made stays deleted
		await fs.rm(path.join(playground.root, 'Weekly reviews/2026-W48.md'));
		// The repeats run before the sidebar shows
		await page.reload();
		await expect(sidebar(page)).toBeVisible();
		const days = await fs.readdir(path.join(playground.root, 'Daily'));
		expect(days.filter((name) => name.startsWith('2026-11-28'))).toEqual(['2026-11-28.md']);
		expect(await playground.read('Daily/2026-11-28.md')).toBe(today);
		expect(await playground.exists('Weekly reviews/2026-W48.md')).toBe(false);
	});

	test('should make a weekly review that lists that week’s tracking', async ({
		page,
		playground
	}) => {
		await page.clock.setFixedTime(new Date('2026-10-28T12:00:00'));
		await fs.rm(path.join(playground.root, 'Weekly reviews/2026-W44.md'));
		playground.commit();
		await playground.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Weekly reviews' }).click();
		await page.getByRole('button', { name: 'Week 44, 2026', exact: true }).click();

		await expect(page.getByRole('heading', { name: 'Week 44, 2026' })).toBeVisible();
		const tracking = page.getByRole('region', { name: 'Daily Tracking · All' });
		// The week's seven days; the view sits in the page's column, whose toolbar shows no count
		await expect(
			tracking.getByRole('row').filter({ hasText: /(October|November) 2026/ })
		).toHaveCount(7);
		await expect(
			tracking.getByRole('row').filter({ hasText: 'Monday, 26 October 2026' })
		).toBeVisible();
		const text = await playground.read('Weekly reviews/2026-W44.md');
		expect(text).toMatch(/^---\nDate: \{ start: 2026-10-26, end: 2026-11-01 \}\n---\n## Wins\n/);
		expect(text).toContain(
			'```kioku-view\ndatabase: Daily Tracking\nfilter:\n  - property: Week\n    contains: this\n```'
		);
	});

	test('should open today’s page with ⌘J and have no Today row', async ({ page, playground }) => {
		await page.clock.setFixedTime(NOW);
		await playground.open(page);
		await expect(sidebar(page).getByRole('button', { name: 'Search' })).toBeVisible();
		await expect(sidebar(page).getByRole('treeitem', { name: 'Today', exact: true })).toBeHidden();

		await sidebar(page).getByRole('treeitem', { name: 'Projects' }).click();
		await page.keyboard.press('Meta+j');
		await expect(page.getByRole('heading', { name: 'Saturday, 28 November 2026' })).toBeVisible();

		await page.keyboard.press('Meta+k');
		await page.getByRole('textbox', { name: 'Search pages or type a command' }).fill('today');
		await expect(
			page
				.getByRole('dialog', { name: 'Search' })
				.getByRole('button', { name: /Open today's page/ })
		).toBeVisible();
	});

	test('should rename a property in the database’s templates too, keeping their variables', async ({
		page,
		playground
	}) => {
		const template = '---\nFocus: Deep work in {{week}}\nEffectiveness: 3\n---\n## {{date}}\n';
		await playground.write('Templates/Weekly reviews/Focus week.md', template);
		playground.commit();
		await page.clock.setFixedTime(NOW);
		await playground.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Weekly reviews' }).click();
		await page.getByRole('columnheader', { name: 'Focus' }).getByRole('button').click();
		await page.getByRole('textbox', { name: 'Property name', exact: true }).fill('Theme');
		await page.keyboard.press('Enter');

		await expect
			.poll(() => playground.read('Templates/Weekly reviews/Focus week.md'))
			.toBe(template.replace('Focus:', 'Theme:'));
		expect(await playground.read('Weekly reviews/database.yaml')).toContain('- name: Theme');
	});

	test('should link the day to its week, making the week’s page named like the others', async ({
		page,
		workspace
	}) => {
		// As the Notion import writes a LifeOS: days linking to weeks named "23.11 - 29.11"
		for (const folder of ['Daily', 'Weekly', 'Templates/Daily', 'Templates/Weekly']) {
			await fs.mkdir(path.join(workspace.root, folder), { recursive: true });
		}
		await workspace.write(
			'Daily/database.yaml',
			'kioku: database@1\nproperties:\n  - name: Date\n    type: date\n  - name: Week\n    type: relation\n    database: Weekly\n\ntemplates:\n  repeat:\n    - template: "@Today"\n      every: day\n'
		);
		await workspace.write(
			'Templates/Daily/@Today.md',
			'---\nWeek: "[[{{week:title}}]]"\n---\nNotes\n'
		);
		await workspace.write(
			'Weekly/database.yaml',
			'kioku: database@1\nproperties:\n  - name: Span\n    type: date\n\ntemplates:\n  repeat:\n    - template: New week\n      every: week\n      on: [sunday]\n      title: "{{start:DD.MM}} - {{end:DD.MM}}"\n'
		);
		await workspace.write('Templates/Weekly/New week.md', '## Wins\n');
		await workspace.write(
			'Weekly/16.11 - 22.11.md',
			'---\nSpan: { start: 2026-11-16, end: 2026-11-22 }\n---\n'
		);
		workspace.commit();
		await page.clock.setFixedTime(NOW);
		await workspace.open(page);

		// Saturday's page links to its week, whose page is made before the weekly repeat is due on Sunday
		await page.keyboard.press('Meta+j');
		await expect(page.getByRole('heading', { name: 'Saturday, 28 November 2026' })).toBeVisible();
		await expect(
			page.locator('.kioku-properties').getByText('23.11 - 29.11', { exact: true })
		).toBeVisible();
		expect(await workspace.read('Daily/2026-11-28.md')).toBe(
			'---\nWeek: "[[23.11 - 29.11]]"\nDate: 2026-11-28\n---\nNotes\n'
		);
		expect(await workspace.read('Weekly/23.11 - 29.11.md')).toBe(
			'---\nSpan: { start: 2026-11-23, end: 2026-11-29 }\n---\n## Wins\n'
		);
		await sidebar(page).getByRole('treeitem', { name: 'Weekly', exact: true }).click();
		await expect(page.getByRole('button', { name: '23.11 - 29.11', exact: true })).toBeVisible();
		await expect(page.getByRole('button', { name: '16.11 - 22.11', exact: true })).toBeVisible();
	});

	test('should start the day from an imported @Today template, with ⌘J and New', async ({
		page,
		workspace
	}) => {
		// As the Notion import writes them: a daily database whose @Today template repeats, and a log whose doesn't
		const today = '---\nicon: ☀️\n---\n\n- [ ] Plan the day\n';
		for (const folder of ['Journal', 'Log', 'Templates/Journal', 'Templates/Log']) {
			await fs.mkdir(path.join(workspace.root, folder), { recursive: true });
		}
		await workspace.write(
			'Journal/database.yaml',
			'kioku: database@1\nproperties:\n  - name: Date\n    type: date\n\ntemplates:\n  default: "@Today"\n  repeat:\n    - template: "@Today"\n      every: day\n'
		);
		await workspace.write('Templates/Journal/@Today.md', today);
		await workspace.write(
			'Log/database.yaml',
			'kioku: database@1\nproperties:\n  - name: Logged\n    type: date\n\ntemplates:\n  default: "@Today"\n'
		);
		await workspace.write('Templates/Log/@Today.md', today);
		workspace.commit();
		await page.clock.setFixedTime(NOW);
		await workspace.open(page);

		// ⌘J opens the day's page, named and dated by the day
		await page.keyboard.press('Meta+j');
		await expect(page.getByRole('heading', { name: 'Saturday, 28 November 2026' })).toBeVisible();
		await expect
			.poll(() => workspace.read('Journal/2026-11-28.md').catch(() => ''))
			.toBe('---\nicon: ☀️\nDate: 2026-11-28\n---\n\n- [ ] Plan the day\n');

		// New from an @Today template that doesn't repeat names and dates its page by the day too
		await sidebar(page).getByRole('treeitem', { name: 'Log', exact: true }).click();
		await page.getByRole('button', { name: 'New page in Log' }).click();
		await expect(page.getByRole('heading', { name: 'Saturday, 28 November 2026' })).toBeVisible();
		await expect
			.poll(() => workspace.read('Log/2026-11-28.md').catch(() => ''))
			.toContain('Logged: 2026-11-28\n');
		expect(await workspace.exists('Log/Untitled.md')).toBe(false);
	});

	test('should say how to make a daily template when nothing repeats daily', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await page.keyboard.press('Meta+j');
		await expect(page.getByText('No template repeats daily')).toBeVisible();
		expect(await workspace.exists('kioku.yaml')).toBe(false);
	});
});
