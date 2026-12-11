import fs from 'node:fs/promises';
import path from 'node:path';
import type { Locator, Page } from '@playwright/test';
import {
	box,
	clickOnHover,
	editor,
	expect,
	expectPage,
	holdCalls,
	linkedView,
	openDatabase,
	openRow,
	openTemplateMore,
	settled,
	sidebar,
	test
} from '../test';

// Saturday, in week 48. The fixture's Daily database repeats its Today template every day, and Weekly reviews its
// Weekly review template every Monday.
const NOW = new Date('2026-11-28T10:00:00');

test.describe('templates', () => {
	test('should list templates next to New and set the default @smoke', async ({
		page,
		playground
	}) => {
		await playground.write(
			'daily/_templates/rest-day.md',
			'---\ntitle: Rest day\nArchived: true\n---\nSleep in.\n'
		);
		playground.commit();
		await page.clock.setFixedTime(NOW);
		await playground.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Daily', exact: true }).first().click();
		// Matches Notion: New and its ▾ are two targets of one split button, each named for what it does
		const split = page
			.getByRole('group')
			.filter({ has: page.getByRole('button', { name: 'Choose a template' }) });
		await expect(split.getByRole('button')).toHaveCount(2);
		await expect(split.getByRole('button', { name: 'New page in Daily' })).toBeVisible();
		await page.getByRole('button', { name: 'Choose a template' }).click();

		const menu = page.getByRole('menu');
		await expect(menu).toContainText('Templates for Daily');
		await expect(menu.getByRole('menuitem', { name: /^Today/ })).toContainText('Default');
		await expect(menu.getByRole('menuitem', { name: /^Rest day/ })).not.toContainText('Default');
		await expect(menu.getByRole('menuitem', { name: 'New template' })).toBeVisible();

		await openTemplateMore(menu, 'Rest day');
		// Matches a Mac's menu: the ⋯'s menu opens beside the whole row, which stays highlighted while it is open
		const row = page.getByRole('menuitem', { name: /^Rest day/ });
		const more = page
			.getByRole('menu')
			.filter({ has: page.getByRole('menuitem', { name: 'Set as default' }) });
		await expect(more).toBeVisible();
		const [rowAt, moreAt] = [await box(row), await box(more)];
		// On the side the window has room on, here the left, as New sits at the window's right
		expect(moreAt.x + moreAt.width).toBeLessThanOrEqual(rowAt.x);
		expect(Math.abs(moreAt.y - rowAt.y)).toBeLessThan(8);
		await expect(row).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
		await page.getByRole('menuitem', { name: 'Set as default' }).click();
		await expect
			.poll(() => playground.read('daily/database.yaml'))
			.toContain('templates:\n  default: rest-day\n  repeat:\n    - template: today\n');
		await page.keyboard.press('Escape');

		// New starts from it, its title too, with the caret at its end
		await page.getByRole('button', { name: 'New page in Daily' }).click();
		const title = page.getByRole('textbox', { name: 'Page title' });
		await expect(title).toHaveText('Rest day');
		await expect(title).toBeFocused();
		await page.keyboard.type(' at the lake');
		await expect(title).toHaveText('Rest day at the lake');
		await page.keyboard.press('Enter');
		await expect
			.poll(() => playground.read('daily/rest-day-at-the-lake.md').catch(() => ''))
			.toContain('Sleep in.');
	});

	test('should set how a template repeats', async ({ page, playground }) => {
		await page.clock.setFixedTime(NOW);
		await playground.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Weekly reviews' }).click();
		await page.getByRole('button', { name: 'Choose a template' }).click();
		await openTemplateMore(page, 'Weekly review');
		await clickOnHover(
			page.getByRole('menuitem', { name: /^Duplicate every…/ }),
			page.getByRole('menuitemradio', { name: 'Week' })
		);

		const dialog = page.getByRole('dialog', { name: /^Repeat “/ });
		await expect(dialog).toContainText('Every week on Monday');
		await dialog.getByRole('button', { name: 'Friday' }).click();
		await expect(dialog).toContainText('Every week on Monday and Friday');
		await dialog.getByRole('button', { name: 'Save' }).click();
		await expect
			.poll(() => playground.read('weekly-reviews/database.yaml'))
			.toContain(
				'  repeat:\n    - template: weekly-review\n      every: week\n      on: [monday, friday]\n'
			);
	});

	test('should edit a template in a center peek under a bar across it, with its database and how often it repeats, as Notion does', async ({
		page,
		playground
	}) => {
		await page.clock.setFixedTime(NOW);
		await playground.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Daily', exact: true }).first().click();
		await page.getByRole('button', { name: 'Choose a template' }).click();
		await openTemplateMore(page, 'Today');
		await page.getByRole('menuitem', { name: 'Edit' }).click();

		const peek = page.getByRole('dialog', { name: 'Center peek' });
		await expect(peek.getByRole('textbox', { name: 'Page title' })).toHaveText('Today');
		// Stored properties are presets, a relation such as Week too; a reverse side is stored in the rows it lists
		const presets = peek.locator('.kioku-properties');
		await expect(presets.getByText('Archived', { exact: true })).toBeVisible();
		await expect(presets.getByText('Week', { exact: true })).toBeVisible();

		const bar = templateBar(page);
		await expect(bar).toHaveText(/You're editing a template in.*Daily/);
		const [barAt, peekAt] = [await box(bar), await box(peek)];
		expect(Math.abs(barAt.width - peekAt.width)).toBeLessThanOrEqual(2);
		const [words, repeat] = [
			await box(bar.locator('p')),
			await box(bar.getByRole('button').last())
		];
		expect(
			Math.abs((words.x + repeat.x + repeat.width) / 2 - (barAt.x + barAt.width / 2))
		).toBeLessThanOrEqual(2);

		// How it repeats, the choice New's menu has
		await bar.getByRole('button', { name: 'Every day' }).click();
		await page.getByRole('menuitemradio', { name: 'Off' }).click();
		await expect
			.poll(() => playground.read('daily/database.yaml'))
			.not.toContain('template: today');
		await page.keyboard.press('Escape');
		await bar.getByRole('button', { name: 'Duplicate every…' }).click();
		await page.getByRole('menuitemradio', { name: 'Week' }).click();
		const dialog = page.getByRole('dialog', { name: /^Repeat “/ });
		await dialog.getByRole('button', { name: 'Save' }).click();
		await expect(bar.getByRole('button', { name: 'Every week on Monday' })).toBeVisible();

		await bar.getByRole('button', { name: 'Daily', exact: true }).click();
		await expect(peek).toBeHidden();
		await expect(page.getByRole('heading', { name: 'Daily' })).toBeVisible();
	});

	test('should preset a relation to a page in a template, which a new row takes, as Notion does', async ({
		page,
		playground
	}) => {
		await page.clock.setFixedTime(NOW);
		await playground.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Daily', exact: true }).first().click();
		await page.getByRole('button', { name: 'Choose a template' }).click();
		await openTemplateMore(page, 'Today');
		await page.getByRole('menuitem', { name: 'Edit' }).click();

		const week = page.locator('.kioku-properties [data-property="Week"]');
		await week.click();
		await page.getByRole('textbox', { name: 'Link a page from Weekly reviews' }).fill('W45');
		await page.getByRole('option', { name: '2026-W45' }).click();
		await expect
			.poll(() => playground.read('daily/_templates/today.md'))
			.toContain('Week:\n  - "[[weekly-reviews/2026-w45]]"\n');
		await page.keyboard.press('Escape');
		await expect(week).toContainText('2026-W45');

		await templateBar(page).getByRole('button', { name: 'Daily', exact: true }).click();
		await page.getByRole('button', { name: 'New page in Daily' }).click();
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveText('Today');
		await expect(week).toContainText('2026-W45');
		await expect
			.poll(() => playground.read('daily/today-2.md').catch(() => ''))
			.toContain('Week:\n  - "[[weekly-reviews/2026-w45]]"\n');
	});

	test('should preset a relation from its other side in a template, linking a new row from the rows it names, as Notion does', async ({
		page,
		playground
	}) => {
		await page.clock.setFixedTime(NOW);
		await playground.open(page);
		await sidebar(page)
			.getByRole('treeitem', { name: 'Weekly reviews', exact: true })
			.first()
			.click();
		await page.getByRole('button', { name: 'Choose a template' }).click();
		await openTemplateMore(page, 'Weekly review');
		await page.getByRole('menuitem', { name: 'Edit' }).click();

		// Days is the reverse side of Daily's Week, which the template holds itself
		const days = page.locator('.kioku-properties [data-property="Days"]');
		await days.click();
		await page.getByRole('textbox', { name: 'Link a page from Daily' }).fill('2026-09-08');
		await page.getByRole('option', { name: '2026-09-08' }).click();
		await expect
			.poll(() => playground.read('weekly-reviews/_templates/weekly-review.md'))
			.toContain('Days:\n  - "[[daily/2026-09-08]]"\n');
		await page.keyboard.press('Escape');
		await expect(days).toContainText('2026-09-08');
		expect(await playground.read('daily/2026-09-08.md')).not.toContain('_templates');

		await templateBar(page).getByRole('button', { name: 'Weekly reviews', exact: true }).click();
		await page.getByRole('button', { name: 'New page in Weekly reviews' }).click();
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveText('Weekly review');
		await expect
			.poll(() => playground.read('daily/2026-09-08.md'))
			.toContain('"[[weekly-reviews/weekly-review-2]]"');
		await expect(days).toContainText('2026-09-08');
		expect(await playground.read('weekly-reviews/weekly-review-2.md')).not.toContain('Days:');
	});

	test('should keep templates out of the sidebar and search, and open them from links', async ({
		page,
		playground
	}) => {
		await playground.write(
			'daily/_templates/hammock-day.md',
			'---\ntitle: Hammock day\n---\nSleep in under the quilt.\n'
		);
		await playground.write(
			'Template links.md',
			'See [[daily/_templates/today|the daily template]].\n'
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
		await expect(palette.getByText('No results')).toBeVisible();
		await search.fill('quilt');
		await expect(palette.getByText('No results')).toBeVisible();
		await page.keyboard.press('Escape');

		await sidebar(page).getByRole('treeitem', { name: 'Template links' }).click();
		await editor(page).getByRole('link', { name: 'the daily template' }).click();
		await expect(templateBar(page)).toHaveText(/You're editing a template in.*Daily/);
	});

	test('should open a new row with its title empty and focused, and Enter going on in its text', async ({
		page,
		playground
	}) => {
		// New starts from the default template, which has no title to give
		const today = await playground.read('daily/_templates/today.md');
		await playground.write('daily/_templates/plain.md', today.replace('title: Today', 'title: ""'));
		const schema = await playground.read('daily/database.yaml');
		await playground.write(
			'daily/database.yaml',
			schema.replace('default: today', 'default: plain')
		);
		playground.commit();
		await page.clock.setFixedTime(NOW);
		await playground.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Daily', exact: true }).first().click();
		await page.getByRole('button', { name: 'New page in Daily' }).click();
		const title = page.getByRole('textbox', { name: 'Page title' });
		await expect(title).toHaveText('');
		await expect(title).toBeFocused();
		await expect(editor(page)).toContainText('Three priorities');

		await page.keyboard.type('Long run');
		await page.keyboard.press('Enter');
		await expect(editor(page)).toBeFocused();
		await page.keyboard.type('Felt strong');
		await expect
			.poll(() => playground.read('daily/long-run.md').catch(() => ''))
			.toMatch(/^---\ntitle: Long run\nArchived: false\n---\nFelt strong\n\n## Plan\n/);
		expect(await playground.exists('daily/untitled.md')).toBe(false);
	});

	test('should start an empty row from a template', async ({ page, playground }) => {
		await page.clock.setFixedTime(NOW);
		await playground.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Daily', exact: true }).first().click();
		await page.getByRole('button', { name: 'Choose a template' }).click();
		await page.getByRole('menuitem', { name: /^Empty page/ }).click();
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveText('');

		const picker = page.getByRole('region', { name: 'Start from a template' });
		await expect(picker).toContainText('Press Enter to continue with an empty page');
		await picker.getByRole('button', { name: 'Today' }).click();
		await expect(picker).toBeHidden();
		await expect(editor(page)).toContainText('Three priorities');
		await expect
			.poll(() => playground.read('daily/untitled.md'))
			.toMatch(/^---\ntitle: ""\nArchived: false\n---\n## Plan\n\n- \[ \] Three priorities\n/);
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
			.poll(() => playground.read('daily/rest-day.md').catch(() => ''))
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

		// Each is titled by its template, as Notion's is, and dated by its day or its week
		await expect.poll(() => playground.exists('daily/today.md')).toBe(true);
		const today = await playground.read('daily/today.md');
		expect(today).toMatch(/^---\ntitle: Today\nArchived: false\nDate: 2026-11-28\n---\n## Plan\n/);
		// The week from Monday to Sunday, not made up for the weeks before
		await expect.poll(() => playground.exists('weekly-reviews/weekly-review.md')).toBe(true);
		// with the template's fixed presets, as Notion's, kept up to date by hand
		expect(await playground.read('weekly-reviews/weekly-review.md')).toMatch(
			/^---\ntitle: Weekly review\nMonth: "\[\[monthly-reviews\/2026-11\]\]"\nQuarter: "\[\[quarter-reviews\/2026-q4\]\]"\nYear: "\[\[annual-reviews\/2026\]\]"\nDate: \{ start: 2026-11-23, end: 2026-11-29 \}\n---\n## Wins\n/
		);
		// Once the repeats' run is answered, which made the week's page
		await settled(page);
		expect(await playground.exists('weekly-reviews/weekly-review-2.md')).toBe(false);

		// Opening again makes nothing new, and a page deleted after it was made stays deleted
		await fs.rm(path.join(playground.root, 'weekly-reviews/weekly-review.md'));
		// The repeats run before the sidebar shows
		await page.reload();
		await expect(sidebar(page)).toBeVisible();
		const days = await fs.readdir(path.join(playground.root, 'daily'));
		expect(days.filter((name) => name.startsWith('today'))).toEqual(['today.md']);
		expect(await playground.read('daily/today.md')).toBe(today);
		expect(await playground.exists('weekly-reviews/weekly-review.md')).toBe(false);
	});

	test('should make a weekly review that lists that week’s tracking', async ({
		page,
		playground
	}) => {
		await page.clock.setFixedTime(new Date('2026-10-28T12:00:00'));
		await fs.rm(path.join(playground.root, 'weekly-reviews/2026-w44.md'));
		// The week's days link its page where the repeat makes it
		for (const name of await fs.readdir(path.join(playground.root, 'daily-tracking'))) {
			const file = `daily-tracking/${name}`;
			const day = await playground.read(file);
			if (day.includes('weekly-reviews/2026-w44')) {
				await playground.write(file, day.replace('2026-w44', 'weekly-review'));
			}
		}
		playground.commit();
		await playground.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Weekly reviews' }).click();
		await openRow(page, 'Weekly review');

		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveText('Weekly review');
		const tracking = page.getByRole('region', { name: 'Daily Tracking · Days' });
		// The week's seven days, the near ones in words; the view sits in the page's column, whose toolbar shows no
		// count
		await expect(
			tracking.getByRole('row').filter({ hasText: /2026-1[01]-\d\d|Yesterday|Today|Tomorrow/ })
		).toHaveCount(7);
		await expect(tracking.getByRole('row').filter({ hasText: '2026-10-26' })).toBeVisible();
		const text = await playground.read('weekly-reviews/weekly-review.md');
		expect(text).toMatch(
			/^---\ntitle: Weekly review\nMonth: "\[\[monthly-reviews\/2026-11\]\]"\nQuarter: "\[\[quarter-reviews\/2026-q4\]\]"\nYear: "\[\[annual-reviews\/2026\]\]"\nDate: \{ start: 2026-10-26, end: 2026-11-01 \}\n---\n## Wins\n/
		);
		expect(text).toContain(
			linkedView('Days', 'daily-tracking', 'filter:', '  - property: Week', '    contains: $this')
		);
	});

	test('should title a page from an @Today template with its day’s mention and name it by the day, made by its repeat or by New', async ({
		page,
		workspace
	}) => {
		// A database whose @Today template repeats every day, and a log whose @Today template doesn't
		const today = '---\ntitle: "@{{date}}"\nicon: ☀️\n---\n\n- [ ] Plan the day\n';
		for (const folder of ['Journal/_templates', 'Log/_templates']) {
			await fs.mkdir(path.join(workspace.root, folder), { recursive: true });
		}
		await workspace.write(
			'Journal/database.yaml',
			'properties:\n  - name: Date\n    type: date\n\ntemplates:\n  default: "@Today"\n  repeat:\n    - template: "@Today"\n      every: day\n'
		);
		await workspace.write('Journal/_templates/@Today.md', today);
		await workspace.write(
			'Log/database.yaml',
			'properties:\n  - name: Logged\n    type: date\n\ntemplates:\n  default: "@Today"\n'
		);
		await workspace.write('Log/_templates/@Today.md', today);
		workspace.commit();
		await page.clock.setFixedTime(NOW);
		await workspace.open(page);

		// The repeat makes the day's page, titled with the day's mention, named and dated by the day
		await expect.poll(() => workspace.exists('Journal/2026-11-28.md')).toBe(true);
		await expectPage(workspace, 'Journal/2026-11-28.md', {
			title: '@2026-11-28',
			properties: { icon: '☀️', Date: '2026-11-28' },
			body: '\n- [ ] Plan the day\n'
		});

		// New from an @Today template that doesn't repeat titles and names its page by the day too, and leaves its
		// date to the template's presets and the view, as Notion does. New clicked before the database's templates are
		// read finds its default's all the same
		const release = await holdCalls(page, 'database_templates');
		await sidebar(page).getByRole('treeitem', { name: 'Log', exact: true }).click();
		await page.getByRole('button', { name: 'New page in Log' }).click();
		release();
		const peekTitle = page
			.getByRole('complementary', { name: 'Side peek' })
			.getByRole('textbox', { name: 'Page title' });
		await expect(peekTitle).toHaveText('@Today');
		await expect(peekTitle).toBeFocused();
		await expectPage(workspace, 'Log/2026-11-28.md', {
			title: '@2026-11-28',
			properties: { icon: '☀️' },
			body: '\n- [ ] Plan the day\n'
		});
		expect(await workspace.exists('Log/untitled.md')).toBe(false);
	});

	test('should fill in the day a page is made in a template’s text property, as in its title', async ({
		page,
		workspace
	}) => {
		const template = 'reading-list/_templates/novel.md';
		await fs.mkdir(path.join(workspace.root, path.dirname(template)), { recursive: true });
		await workspace.write(template, '---\ntitle: Novel\n---\n');
		await workspace.write(
			'reading-list/database.yaml',
			`${await workspace.read('reading-list/database.yaml')}\ntemplates:\n  default: novel\n`
		);
		workspace.commit();
		await page.clock.setFixedTime(NOW);
		await workspace.open(page);
		await openDatabase(page, 'Reading list');
		await page.getByRole('button', { name: 'Choose a template' }).click();
		await openTemplateMore(page, 'Novel');
		await page.getByRole('menuitem', { name: 'Edit' }).click();

		// Today in a template's text is the day a page is made from it, beside other text
		const author = page.locator('.kioku-properties [data-property="Author"]');
		await author.click();
		await page.keyboard.type('Found @tod');
		await expect(
			page.getByRole('listbox', { name: 'Mention' }).getByRole('option', { name: 'Today' })
		).toBeVisible();
		await page.keyboard.press('Enter');
		await page.keyboard.type('in a shop');
		await page.keyboard.press('Enter');
		await expect
			.poll(() => workspace.read(template))
			.toBe('---\ntitle: Novel\nAuthor: Found @{{date}} in a shop\n---\n');
		await expect(author).toHaveText('Found @Today in a shop');

		await templateBar(page).getByRole('button', { name: 'Reading list', exact: true }).click();
		await page.getByRole('button', { name: 'New page in Reading list' }).click();
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveText('Novel');
		await expect
			.poll(() => workspace.read('reading-list/novel.md').catch(() => ''))
			.toBe('---\ntitle: Novel\nAuthor: Found @2026-11-28 in a shop\n---\n');
		await expect(author).toHaveText('Found @Today in a shop');
	});

	test('should make a second page for the day with New once its repeat made one, as Notion does', async ({
		page,
		workspace
	}) => {
		// A daily template titled @Today, as Notion's are, and today's page its repeat made
		await fs.mkdir(path.join(workspace.root, 'Journal/_templates'), { recursive: true });
		await workspace.write(
			'Journal/database.yaml',
			'properties:\n  - name: Date\n    type: date\n\ntemplates:\n  default: "@Today"\n  repeat:\n    - template: "@Today"\n      every: day\n'
		);
		await workspace.write(
			'Journal/_templates/@Today.md',
			'---\ntitle: "@{{date}}"\n---\n- [ ] Plan @{{date}}\n'
		);
		workspace.commit();
		await page.clock.setFixedTime(NOW);
		await workspace.open(page);
		await expect.poll(() => workspace.exists('Journal/2026-11-28.md')).toBe(true);
		const today = await workspace.read('Journal/2026-11-28.md');

		// New makes another page for the day, titled, named and filled in for it
		await sidebar(page).getByRole('treeitem', { name: 'Journal', exact: true }).click();
		await page.getByRole('button', { name: 'New page in Journal' }).click();
		const title = page
			.getByRole('complementary', { name: 'Side peek' })
			.getByRole('textbox', { name: 'Page title' });
		await expect(title).toHaveText('@Today');
		await expectPage(workspace, 'Journal/2026-11-28-2.md', {
			title: '@2026-11-28',
			body: '- [ ] Plan @2026-11-28\n'
		});
		expect(await workspace.read('Journal/2026-11-28.md')).toBe(today);
		expect(await workspace.exists('Journal/2026-11-29.md')).toBe(false);

		// Its title's day is the text's mention, whose chip opens the date picker
		await title.getByRole('button', { name: 'Date Today' }).click();
		await expect(page.getByRole('textbox', { name: 'Date', exact: true })).toHaveValue(
			'Nov 28, 2026'
		);
	});
});

/** The yellow bar across a template's pane */
function templateBar(page: Page): Locator {
	return page.getByRole('status').filter({ hasText: 'editing a template' });
}
