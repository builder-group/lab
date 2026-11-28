import type { Page } from '@playwright/test';
import { editor, expect, sidebar, test } from './test';

/** The suggestion's slim bar on its page */
function suggestionBar(page: Page, agent = 'Claude Code') {
	return page.getByRole('status').filter({ hasText: agent });
}

// The test plays an agent connected through `kioku mcp` by writing its change set itself
test.describe('agent suggestions', () => {
	test('should keep and undo an agent change set file by file', async ({ page, workspace }) => {
		await workspace.open(page);
		await workspace.suggest({
			agent: 'Claude Code',
			title: 'Tidy the garden and reading notes',
			files: [
				{
					path: 'Garden plan.md',
					text: 'Tomatoes along the fence.\n\nPeppers by the shed.\n',
					reason: 'Add the peppers you mentioned'
				},
				{
					path: 'Reading list/Piranesi.md',
					text: '---\nStatus: Done\nAuthor: Susanna Clarke\nRating: 4\n---\n',
					reason: 'You rated it 4 in your journal'
				},
				{ path: 'Ideas.md', text: 'Plant herbs.\n', reason: 'Start an ideas page' }
			]
		});

		await sidebar(page).getByRole('button', { name: '3 to review' }).click();
		const set = sidebar(page).getByRole('region', { name: 'Suggested by Claude Code' });
		await expect(set.getByText('Tidy the garden and reading notes')).toBeVisible();
		const row = (title: string) => set.getByRole('group', { name: title, exact: true });
		// Each file shows how much it changes
		await expect(row('Garden plan').getByText('+2')).toBeVisible();
		await expect(row('Ideas').getByText('new')).toBeVisible();

		await row('Garden plan').hover();
		await row('Garden plan').getByRole('button', { name: 'Keep', exact: true }).click();
		await expect
			.poll(() => workspace.read('Garden plan.md'))
			.toBe('Tomatoes along the fence.\n\nPeppers by the shed.\n');
		await row('Ideas').hover();
		await row('Ideas').getByRole('button', { name: 'Undo', exact: true }).click();
		await row('Piranesi').hover();
		await row('Piranesi').getByRole('button', { name: 'Keep', exact: true }).click();
		// The list follows the 1.5 s change poll, which a busy machine can stretch
		await expect(set).toBeHidden({ timeout: 15_000 });

		expect(await workspace.exists('Ideas.md')).toBe(false);
		await expect.poll(() => workspace.read('Reading list/Piranesi.md')).toContain('Rating: 4');
		// Kept suggestions are the person's edits and name the agent in the version
		await sidebar(page)
			.getByRole('button', { name: /^Save version/ })
			.click();
		await expect.poll(() => workspace.lastVersion()).toContain('Kioku-Agent: Claude Code');
	});

	test('should open a change from the list with its agent and reason', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await workspace.suggest({
			agent: 'Claude Code',
			title: 'Tidy the garden',
			files: [
				{
					path: 'Garden plan.md',
					text: 'Tomatoes along the fence.\n\nPeppers by the shed.\n',
					reason: 'Add the peppers you mentioned'
				}
			]
		});

		await page.keyboard.press('Meta+Shift+KeyG');
		await sidebar(page).getByRole('button', { name: 'Garden plan' }).click();

		await expect(page.getByRole('tab', { name: 'Review: Garden plan' })).toBeVisible();
		const main = page.getByRole('main');
		await expect(main.getByText('suggested a change')).toBeVisible();
		await expect(main.getByText('Claude Code', { exact: true })).toBeVisible();
		await expect(main.getByText('Tidy the garden')).toBeVisible();
		await expect(main.getByText('Add the peppers you mentioned')).toBeVisible();
		await expect(main.getByText('Peppers by the shed.')).toBeVisible();
		// The page itself shows no diff, only a bar that leads here
		await main.getByRole('button', { name: 'Garden plan' }).click();
		await expect(suggestionBar(page)).toContainText('suggests a change');
		await expect(editor(page)).not.toContainText('Peppers');
	});

	test('should keep one change in the review and undo the rest', async ({ page, workspace }) => {
		await workspace.open(page);
		await workspace.suggest({
			agent: 'Claude Code',
			title: 'Polish the welcome page',
			files: [
				{
					path: 'Welcome.md',
					text: 'Everything here is a plain file in a folder you own.\n\n- Pages save as you type, instantly\n- Versions are commits\n\nThe pantry still has one jar of marmalade and honey.\n',
					reason: 'Clearer wording'
				}
			]
		});

		await sidebar(page).getByRole('button', { name: 'Welcome' }).click();
		await expect(suggestionBar(page)).toContainText('suggests 2 changes');
		await expect(editor(page)).toBeVisible();
		await suggestionBar(page).getByRole('button', { name: 'Review' }).click();
		const main = page.getByRole('main');
		const changes = main.getByRole('group', { name: 'Suggested change' });
		await expect(changes).toHaveCount(2);

		await changes.first().getByRole('button', { name: 'Keep', exact: true }).click();
		await expect.poll(() => workspace.read('Welcome.md')).toContain('as you type, instantly');
		await expect(changes).toHaveCount(1);
		await main.getByRole('button', { name: 'Undo', exact: true }).first().click();

		await main.getByRole('button', { name: 'Open page' }).click();
		await expect(suggestionBar(page)).toBeHidden();
		await expect(editor(page)).toContainText('as you type, instantly');
		expect(await workspace.read('Welcome.md')).toContain('one jar of marmalade.');
	});

	test('should show the line diff in Source', async ({ page, workspace }) => {
		await workspace.open(page);
		await workspace.suggest({
			agent: 'Claude Code',
			title: 'Move the tomatoes',
			files: [{ path: 'Garden plan.md', text: 'Tomatoes by the wall.\n', reason: 'Sunnier' }]
		});
		await sidebar(page).getByRole('button', { name: 'Garden plan' }).click();
		await suggestionBar(page).getByRole('button', { name: 'Review' }).click();
		const main = page.getByRole('main');
		await main.getByRole('button', { name: 'Source', exact: true }).click();

		// The line diff draws inside its own shadow root
		const line = (type: string) =>
			main.locator(`diffs-container [data-line][data-line-type="${type}"]`).first();
		await expect(line('change-deletion')).toContainText('Tomatoes along the fence.');
		await expect(line('change-addition')).toContainText('Tomatoes by the wall.');
		await main.getByRole('button', { name: 'Rendered', exact: true }).click();
		await expect(main.locator('diffs-container')).toHaveCount(0);
	});

	test('should credit a kept suggestion to its agent in History', async ({ page, workspace }) => {
		await workspace.open(page);
		await workspace.suggest({
			agent: 'Claude Code',
			title: 'Move the tomatoes',
			files: [{ path: 'Garden plan.md', text: 'Tomatoes by the wall.\n', reason: 'Sunnier' }]
		});
		await page.keyboard.press('Meta+Shift+KeyG');
		const row = sidebar(page).getByRole('group', { name: 'Garden plan', exact: true });
		await row.hover();
		await row.getByRole('button', { name: 'Keep', exact: true }).click();
		await expect.poll(() => workspace.read('Garden plan.md')).toBe('Tomatoes by the wall.\n');
		await sidebar(page)
			.getByRole('button', { name: /^Save version/ })
			.click();
		await expect.poll(() => workspace.lastVersion()).toContain('Kioku-Agent: Claude Code');

		await sidebar(page).getByRole('button', { name: 'Versions', exact: true }).click();
		await sidebar(page).getByRole('button', { name: 'All', exact: true }).click();
		const version = sidebar(page).getByRole('button', { name: /Edit Garden plan/ });
		await expect(version).toContainText('Claude Code, kept by you');
		await version.click();

		const main = page.getByRole('main');
		await expect(main.getByText('Claude Code', { exact: true })).toBeVisible();
		await expect(main.getByText(/suggested this, kept by you/)).toBeVisible();
		await expect(main.getByText('wall', { exact: true })).toBeVisible();
	});

	test('should say what changed views do, with their YAML one click away', async ({
		page,
		workspace
	}) => {
		const view = (lines: string): string =>
			`\`\`\`kioku-view\ndatabase: Reading list\n${lines}\n\`\`\`\n`;
		await workspace.write('Books.md', `Shelf:\n\n${view('view: All books')}\nThe end.\n`);
		workspace.commit();
		await workspace.open(page);
		const schema = await workspace.read('Reading list/database.yaml');
		await workspace.suggest({
			agent: 'Claude Code',
			title: 'Bring over the Notion views',
			files: [
				{
					path: 'Books.md',
					text: `Shelf:\n\n${view('view: Finished\ntype: gallery\nsort:\n  - property: Rating\n    order: descending')}\nThe end. Read more.\n`,
					reason: 'Match the Notion page',
					notes: [
						{
							find: 'view: All books',
							replace: 'view: Finished',
							reason: 'Notion showed finished books'
						},
						{ find: 'The end.', replace: 'The end. Read more.', reason: 'A nudge' }
					]
				},
				{
					path: 'Reading list/database.yaml',
					text: `${schema}  - name: Inbox\n    filter:\n      - property: Status\n        is_empty: true\n`,
					reason: 'Add the Inbox view'
				}
			]
		});

		await page.keyboard.press('Meta+Shift+KeyG');
		await sidebar(page).getByRole('button', { name: 'Books' }).click();
		const main = page.getByRole('main');
		const changes = main.getByRole('group', { name: 'Suggested change' });
		await expect(changes).toHaveCount(2);
		const viewChange = changes.first();
		await expect(viewChange.getByText('Notion showed finished books')).toBeVisible();
		await expect(viewChange.getByText('Reading list › All books', { exact: true })).toBeVisible();
		await expect(
			viewChange.getByText('Reading list › Finished · Gallery · sorted by Rating, highest first')
		).toBeVisible();
		await expect(viewChange.getByText('type: gallery')).toBeHidden();
		await viewChange.getByRole('button', { name: 'Show YAML' }).click();
		await expect(viewChange.getByText('type: gallery')).toBeVisible();
		await expect(changes.nth(1).getByText('A nudge')).toBeVisible();

		// Each change is still kept on its own
		await viewChange.getByRole('button', { name: 'Keep', exact: true }).click();
		await expect.poll(() => workspace.read('Books.md')).toContain('type: gallery');
		expect(await workspace.read('Books.md')).toContain('The end.\n');

		await sidebar(page).getByRole('button', { name: 'Reading list' }).click();
		await expect(main.getByText('Adds view: Inbox')).toBeVisible();
		await expect(main.getByText('Table · Status is empty')).toBeVisible();
	});

	test('should keep a suggestion on top of another set’s kept one', async ({ page, workspace }) => {
		await workspace.open(page);
		const schema = await workspace.read('Reading list/database.yaml');
		// One changes the last line, the other adds a view after it: git's merge refuses neighbours
		const changed = schema.replace('is: Done', 'is: Reading');
		const added = `${schema}  - name: Inbox\n`;
		await workspace.suggest({
			agent: 'Claude',
			title: 'Show what you read now',
			files: [{ path: 'Reading list/database.yaml', text: changed, reason: 'Reading, not done' }]
		});
		await workspace.suggest({
			agent: 'Claude Code',
			title: 'Add an inbox',
			files: [{ path: 'Reading list/database.yaml', text: added, reason: 'For new books' }]
		});

		await sidebar(page).getByRole('button', { name: '2 to review' }).click();
		const keep = async (agent: string): Promise<void> => {
			const set = sidebar(page).getByRole('region', { name: `Suggested by ${agent}`, exact: true });
			await set.getByRole('group').hover();
			await set.getByRole('button', { name: 'Keep', exact: true }).click();
		};
		await keep('Claude');
		await expect.poll(() => workspace.read('Reading list/database.yaml')).toBe(changed);
		await keep('Claude Code');
		await expect(page.getByText('You kept “Show what you read now” from Claude')).toBeVisible();

		await page.getByRole('button', { name: 'Keep on top' }).click();
		await expect
			.poll(() => workspace.read('Reading list/database.yaml'))
			.toBe(`${changed}  - name: Inbox\n`);
	});

	test('should refuse a change that overlaps your edit', async ({ page, workspace }) => {
		await workspace.open(page);
		await workspace.suggest({
			agent: 'Claude Code',
			title: 'Move the tomatoes',
			files: [{ path: 'Garden plan.md', text: 'Tomatoes by the wall.\n', reason: 'Sunnier' }]
		});
		await sidebar(page).getByRole('button', { name: 'Garden plan' }).click();
		await editor(page).getByText('Tomatoes along the fence.').click();
		await page.keyboard.press('End');
		await page.keyboard.type(' Beans too.');
		await expect.poll(() => workspace.read('Garden plan.md')).toContain('Beans too.');

		await suggestionBar(page).getByRole('button', { name: 'Review' }).click();
		await page.getByRole('main').getByRole('button', { name: 'Keep', exact: true }).click();
		await expect(page.getByText("Couldn't keep a change")).toBeVisible();
		expect(await workspace.read('Garden plan.md')).toContain('Beans too.');
		await expect(page.getByRole('main').getByText('suggested a change')).toBeVisible();
	});
});
