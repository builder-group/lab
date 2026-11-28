import type { Page } from '@playwright/test';
import { editor, expect, notInVersion, sidebar, test, type TWorkspace } from './test';

/** The suggestion's slim bar on its page */
function suggestionBar(page: Page, agent = 'Claude Code') {
	return page.getByRole('status').filter({ hasText: agent });
}

/** Two changes to the Welcome page, each with its own reason: an insertion and a deletion */
async function suggestWelcome(workspace: TWorkspace): Promise<void> {
	await workspace.suggest({
		agent: 'Claude Code',
		title: 'Polish the welcome page',
		files: [
			{
				path: 'Welcome.md',
				text: 'Everything here is a plain file in a folder you own.\n\n- Pages save as you type, instantly\n- Versions are commits\n\nThe pantry still has one jar.\n',
				reason: 'Polish the welcome page',
				notes: [
					{
						find: 'save as you type',
						replace: 'save as you type, instantly',
						reason: 'Saving is immediate'
					},
					{ find: ' of marmalade', replace: '', reason: 'Shorter' }
				]
			}
		]
	});
}

// The test plays an agent connected through `kioku mcp` by writing its change set itself
test.describe('agent suggestions', () => {
	test('should keep and discard an agent change set file by file', async ({ page, workspace }) => {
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
		const row = (title: string) => set.getByRole('button', { name: title });
		// Each file shows what happens to it, like VS Code's status letters
		await expect(row('Garden plan').getByLabel('Modified')).toBeVisible();
		await expect(row('Ideas').getByLabel('Added')).toBeVisible();

		// The list navigates; each file is kept or discarded on its review
		const main = page.getByRole('main');
		await row('Garden plan').click();
		await main.getByRole('button', { name: 'Keep', exact: true }).click();
		await expect
			.poll(() => workspace.read('Garden plan.md'))
			.toBe('Tomatoes along the fence.\n\nPeppers by the shed.\n');
		// A kept file waits with your edits until nothing of its set does, and the list moves down for it
		await expect(notInVersion(page).getByRole('button', { name: 'Garden plan' })).toBeVisible();
		await row('Ideas').click();
		await main.getByRole('button', { name: 'Discard', exact: true }).click();
		await expect(row('Ideas')).toBeHidden();
		await row('Piranesi').click();
		await main.getByRole('button', { name: 'Keep', exact: true }).click();
		// The list follows the 1.5 s change poll, which a busy machine can stretch
		await expect(set).toBeHidden({ timeout: 15_000 });

		expect(await workspace.exists('Ideas.md')).toBe(false);
		await expect.poll(() => workspace.read('Reading list/Piranesi.md')).toContain('Rating: 4');
		// Once nothing of the set waits, what was kept is a version of its own, named by the set and crediting the agent
		await expect
			.poll(() => workspace.versions())
			.toEqual(['Tidy the garden and reading notes', 'Create workspace']);
		expect(workspace.lastVersion()).toContain('Kioku-Agent: Claude Code');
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
		// The list opened the review in the same tab
		await expect(page.getByRole('tab')).toHaveCount(1);
		// The page shows the change in place, with the bar that leads back here
		await main.getByRole('button', { name: 'Garden plan' }).click();
		await expect(suggestionBar(page)).toContainText('suggests a change');
		await expect(main.getByRole('group', { name: 'Suggested change' })).toContainText(
			'Peppers by the shed.'
		);
		await expect(editor(page)).toBeHidden();
	});

	test('should keep one change in the review and discard the rest', async ({ page, workspace }) => {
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
		await expect(
			page.getByRole('main').getByRole('group', { name: 'Suggested change' })
		).toHaveCount(2);
		await suggestionBar(page).getByRole('button', { name: 'See diff' }).click();
		const main = page.getByRole('main');
		const changes = main.getByRole('group', { name: 'Suggested change' });
		await expect(changes).toHaveCount(2);

		await changes.first().getByRole('button', { name: 'Keep', exact: true }).click();
		await expect.poll(() => workspace.read('Welcome.md')).toContain('as you type, instantly');
		await expect(changes).toHaveCount(1);
		await main.getByRole('button', { name: 'Discard', exact: true }).first().click();

		await main.getByRole('button', { name: 'Open page' }).click();
		await expect(suggestionBar(page)).toBeHidden();
		await expect(editor(page)).toContainText('as you type, instantly');
		expect(await workspace.read('Welcome.md')).toContain('one jar of marmalade.');
	});

	test('should show the line diff in Markdown', async ({ page, workspace }) => {
		await workspace.open(page);
		await workspace.suggest({
			agent: 'Claude Code',
			title: 'Move the tomatoes',
			files: [{ path: 'Garden plan.md', text: 'Tomatoes by the wall.\n', reason: 'Sunnier' }]
		});
		await sidebar(page).getByRole('button', { name: 'Garden plan' }).click();
		await suggestionBar(page).getByRole('button', { name: 'See diff' }).click();
		const main = page.getByRole('main');
		await main.getByRole('button', { name: 'Markdown', exact: true }).click();

		// The line diff draws inside its own shadow root
		const line = (type: string) =>
			main.locator(`diffs-container [data-line][data-line-type="${type}"]`).first();
		await expect(line('change-deletion')).toContainText('Tomatoes along the fence.');
		await expect(line('change-addition')).toContainText('Tomatoes by the wall.');
		await main.getByRole('button', { name: 'Page', exact: true }).click();
		await expect(main.locator('diffs-container')).toHaveCount(0);
	});

	test('should show old and new line numbers in Markdown, with context in the text colour', async ({
		page,
		workspace
	}) => {
		await workspace.write('Garden plan.md', 'Tomatoes along the fence.\n\nPeas by the gate.\n');
		workspace.commit();
		await workspace.open(page);
		await workspace.suggest({
			agent: 'Claude Code',
			title: 'Move the tomatoes',
			files: [
				{
					path: 'Garden plan.md',
					text: 'Tomatoes by the wall.\nBasil beside them.\n\nPeas by the gate.\n',
					reason: 'Sunnier'
				}
			]
		});
		await sidebar(page).getByRole('button', { name: 'Garden plan' }).click();
		await suggestionBar(page).getByRole('button', { name: 'See diff' }).click();
		const main = page.getByRole('main');
		await main.getByRole('button', { name: 'Markdown', exact: true }).click();

		// One column, two numbers: old then new, like GitHub's
		const gutter = (type: string) =>
			main.locator(`diffs-container [data-gutter] [data-column-number][data-line-type="${type}"]`);
		await expect(gutter('change-deletion').first()).toHaveAttribute('data-old-number', '1');
		await expect(gutter('change-addition').nth(1)).toHaveAttribute('data-column-number', '2');
		await expect(gutter('change-addition').nth(1)).toHaveAttribute('data-old-number', '');
		const context = gutter('context').last();
		await expect(context).toHaveAttribute('data-column-number', '4');
		await expect(context).toHaveAttribute('data-old-number', '3');

		// Unchanged lines read in the page's text colour, on the card, without a wash
		const line = main.locator('diffs-container [data-line][data-line-type="context"]').last();
		await expect(line).toContainText('Peas by the gate.');
		const looks = await line.evaluate((element) => {
			const host =
				element.getRootNode() instanceof ShadowRoot
					? (element.getRootNode() as ShadowRoot).host
					: null;
			const token = element.querySelector('span') ?? element;
			return {
				color: getComputedStyle(token).color,
				text: getComputedStyle(document.body).color,
				background: getComputedStyle(element).backgroundColor,
				card: host == null ? null : getComputedStyle(host).backgroundColor
			};
		});
		expect(looks.color).toBe(looks.text);
		expect(looks.background).toBe(looks.card);
	});

	test("should show an agent's insertion and deletion on the page and keep one change there", async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await suggestWelcome(workspace);

		await sidebar(page).getByRole('button', { name: 'Welcome' }).click();
		await expect(suggestionBar(page)).toContainText('suggests 2 changes');
		await expect(suggestionBar(page)).toContainText('Polish the welcome page');
		const changes = page.getByRole('main').getByRole('group', { name: 'Suggested change' });
		await expect(changes).toHaveCount(2);
		// New text highlighted, removed text struck through, each with the agent's reason
		await expect(changes.first().locator('ins')).toHaveText(', instantly');
		await expect(changes.first()).toContainText('Saving is immediate');
		await expect(changes.nth(1).locator('del')).toContainText('of marmalade');
		await expect(changes.nth(1)).toContainText('Shorter');
		// Unchanged blocks are the page's own, not editable while the changes show
		await expect(
			page.getByRole('main').getByRole('textbox', { name: 'Unchanged text' }).first()
		).toContainText('Everything here is a plain file');
		await expect(editor(page)).toBeHidden();

		await changes.first().hover();
		await changes.first().getByRole('button', { name: 'Keep', exact: true }).click();
		await expect.poll(() => workspace.read('Welcome.md')).toContain('as you type, instantly');
		expect(await workspace.read('Welcome.md')).toContain('one jar of marmalade.');
		await expect(changes).toHaveCount(1);
		await expect(suggestionBar(page)).toContainText('suggests a change');

		// E shows the page as it is on disk, to keep writing while the rest waits
		await page.keyboard.press('e');
		await expect(editor(page)).toContainText('as you type, instantly');
		await expect(editor(page)).toContainText('one jar of marmalade.');
		// The bar says the person is editing, never that the agent is
		await expect(suggestionBar(page)).toContainText("You're editing");
		await expect(suggestionBar(page)).toContainText("Claude Code's suggestion still waits");
		await suggestionBar(page).getByRole('button', { name: 'Show changes' }).click();
		await expect(changes).toHaveCount(1);
	});

	test('should edit the page as it is on disk from a click into its text, and show the changes again', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await suggestWelcome(workspace);
		await sidebar(page).getByRole('button', { name: 'Welcome' }).click();
		const changes = page.getByRole('main').getByRole('group', { name: 'Suggested change' });
		await expect(changes).toHaveCount(2);
		// The bar floats over the top of the page, so the title doesn't move when the suggestion comes
		const title = page.getByRole('textbox', { name: 'Page title' });
		const bar = await suggestionBar(page).boundingBox();
		const titleBox = await title.boundingBox();
		expect(bar != null && titleBox != null && bar.y + bar.height <= titleBox.y).toBe(true);

		await page
			.getByRole('main')
			.getByRole('textbox', { name: 'Unchanged text' })
			.getByText('Everything here is a plain file')
			.click();
		await expect(editor(page)).toBeVisible();
		await expect(editor(page)).toBeFocused();
		await expect(changes).toHaveCount(0);
		await expect(suggestionBar(page)).toContainText("You're editing");
		await expect(suggestionBar(page)).toContainText("Claude Code's suggestion still waits");

		await suggestionBar(page).getByRole('button', { name: 'Show changes' }).click();
		await expect(changes).toHaveCount(2);
		await expect(editor(page)).toBeHidden();
		await expect(suggestionBar(page)).toContainText('suggests 2 changes');

		// The caret lands where the text was clicked, in its first word
		await page
			.getByRole('main')
			.getByRole('textbox', { name: 'Unchanged text' })
			.getByText('Everything here is a plain file')
			.click({ position: { x: 30, y: 10 } });
		await page.keyboard.type('Z');
		await expect
			.poll(() => workspace.read('Welcome.md'))
			.toMatch(/^Ev[a-z]*Z[a-z]* here is a plain file in a folder you own\.$/m);
	});

	test("should discard every change from the page's bar", async ({ page, workspace }) => {
		await workspace.open(page);
		const before = await workspace.read('Welcome.md');
		await suggestWelcome(workspace);

		await sidebar(page).getByRole('button', { name: 'Welcome' }).click();
		await suggestionBar(page).getByRole('button', { name: 'Discard all' }).click();

		await expect(suggestionBar(page)).toBeHidden();
		await expect(editor(page)).toContainText('one jar of marmalade.');
		await expect(sidebar(page).getByRole('button', { name: /to review/ })).toBeHidden();
		expect(await workspace.read('Welcome.md')).toBe(before);
	});

	test('should keep the focused change with ⌘↵, then the rest', async ({ page, workspace }) => {
		await workspace.open(page);
		await suggestWelcome(workspace);

		await sidebar(page).getByRole('button', { name: 'Welcome' }).click();
		const changes = page.getByRole('main').getByRole('group', { name: 'Suggested change' });
		await expect(changes).toHaveCount(2);
		await changes.nth(1).click();
		await page.keyboard.press('Meta+Enter');
		await expect.poll(() => workspace.read('Welcome.md')).toContain('one jar.\n');
		expect(await workspace.read('Welcome.md')).not.toContain('instantly');

		// Nothing focused, so it keeps what is left
		await expect(changes).toHaveCount(1);
		await page.keyboard.press('Meta+Enter');
		await expect.poll(() => workspace.read('Welcome.md')).toContain('as you type, instantly');
		await expect(suggestionBar(page)).toBeHidden();
	});

	test('should credit a kept suggestion to its agent in History', async ({ page, workspace }) => {
		await workspace.open(page);
		await workspace.suggest({
			agent: 'Claude Code',
			title: 'Move the tomatoes',
			files: [{ path: 'Garden plan.md', text: 'Tomatoes by the wall.\n', reason: 'Sunnier' }]
		});
		await page.keyboard.press('Meta+Shift+KeyG');
		await sidebar(page).getByRole('button', { name: 'Garden plan' }).click();
		const main = page.getByRole('main');
		await main.getByRole('button', { name: 'Keep', exact: true }).click();
		await expect.poll(() => workspace.read('Garden plan.md')).toBe('Tomatoes by the wall.\n');
		await expect.poll(() => workspace.lastVersion()).toContain('Kioku-Agent: Claude Code');

		// The version graph names the agent, and a version opens in place into its files
		const graph = sidebar(page).getByRole('list', { name: 'Version graph' });
		const version = graph.getByRole('button', { name: /Move the tomatoes/ });
		await expect(version).toContainText('Claude Code');
		await version.click();
		await sidebar(page)
			.getByRole('group', { name: 'Files in Move the tomatoes' })
			.getByRole('button', { name: 'Garden plan' })
			.click();

		await expect(main.getByText('Claude Code · kept by you')).toBeVisible();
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
		// One author, so every reason reads once in the header
		await expect(main.getByText('Notion showed finished books')).toBeVisible();
		await expect(main.getByText('A nudge')).toBeVisible();
		await expect(viewChange.getByText('Notion showed finished books')).toBeHidden();
		await expect(viewChange.getByText('Reading list › All books', { exact: true })).toBeVisible();
		await expect(
			viewChange.getByText('Reading list › Finished · Gallery · sorted by Rating, highest first')
		).toBeVisible();
		await expect(viewChange.getByText('type: gallery')).toBeHidden();
		await viewChange.getByRole('button', { name: 'Show YAML' }).click();
		await expect(viewChange.getByText('type: gallery')).toBeVisible();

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
			await set.getByRole('button', { name: 'Reading list' }).click();
			await page.getByRole('main').getByRole('button', { name: 'Keep', exact: true }).click();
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
		// E shows the page as it is on disk, to write on while the suggestion waits
		await expect(
			page.getByRole('main').getByRole('group', { name: 'Suggested change' })
		).toBeVisible();
		await page.keyboard.press('e');
		await editor(page).getByText('Tomatoes along the fence.').click();
		await page.keyboard.press('End');
		await page.keyboard.type(' Beans too.');
		await expect.poll(() => workspace.read('Garden plan.md')).toContain('Beans too.');

		await suggestionBar(page).getByRole('button', { name: 'See diff' }).click();
		await page.getByRole('main').getByRole('button', { name: 'Keep', exact: true }).click();
		await expect(page.getByText("Couldn't keep a change")).toBeVisible();
		expect(await workspace.read('Garden plan.md')).toContain('Beans too.');
		await expect(page.getByRole('main').getByText('suggested a change')).toBeVisible();
	});
});
