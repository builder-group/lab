import { editor, expect, sidebar, test } from './test';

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
		const set = page.getByRole('region', { name: 'Suggested by Claude Code' });
		await expect(set.getByText('Tidy the garden and reading notes')).toBeVisible();
		await expect(set.getByText('Peppers by the shed.')).toBeVisible();
		await expect(set.getByText('Rating:')).toBeVisible();

		const row = (title: string) => set.getByRole('group', { name: title, exact: true });
		await row('Garden plan').getByRole('button', { name: 'Keep', exact: true }).click();
		await expect
			.poll(() => workspace.read('Garden plan.md'))
			.toBe('Tomatoes along the fence.\n\nPeppers by the shed.\n');
		await row('Ideas').getByRole('button', { name: 'Undo', exact: true }).click();
		await row('Piranesi').getByRole('button', { name: 'Keep', exact: true }).click();
		// The panel follows the 1.5 s change poll, which a busy machine can stretch
		await expect(set).toBeHidden({ timeout: 15_000 });

		expect(await workspace.exists('Ideas.md')).toBe(false);
		await expect.poll(() => workspace.read('Reading list/Piranesi.md')).toContain('Rating: 4');
		// Kept suggestions are the person's edits and name the agent in the version
		const panel = page.getByRole('complementary');
		await panel.getByRole('button', { name: /^Save version/ }).click();
		await expect.poll(() => workspace.lastVersion()).toContain('Kioku-Agent: Claude Code');
	});

	test('should keep one change on the page and undo the rest', async ({ page, workspace }) => {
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
		await expect(page.getByText('Claude Code suggests changes')).toBeVisible();
		await expect(editor(page)).toBeHidden();
		const changes = page.getByRole('main').getByRole('group', { name: 'Suggested change' });
		await expect(changes).toHaveCount(2);

		await changes.first().getByRole('button', { name: 'Keep', exact: true }).click();
		await expect.poll(() => workspace.read('Welcome.md')).toContain('as you type, instantly');
		await expect(changes).toHaveCount(1);
		await page.getByRole('button', { name: 'Undo', exact: true }).click();

		await expect(page.getByText('Claude Code suggests changes')).toBeHidden();
		await expect(editor(page)).toContainText('as you type, instantly');
		expect(await workspace.read('Welcome.md')).toContain('one jar of marmalade.');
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

		await sidebar(page).getByRole('button', { name: 'Books' }).click();
		const changes = page.getByRole('main').getByRole('group', { name: 'Suggested change' });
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

		await sidebar(page).getByRole('button', { name: '2 to review' }).click();
		const set = page.getByRole('region', { name: 'Suggested by Claude Code' });
		await expect(set.getByText('Adds view: Inbox')).toBeVisible();
		await expect(set.getByText('Table · Status is empty')).toBeVisible();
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
		const keep = (agent: string) =>
			page
				.getByRole('region', { name: `Suggested by ${agent}`, exact: true })
				.getByRole('button', { name: 'Keep', exact: true });
		await keep('Claude').click();
		await expect.poll(() => workspace.read('Reading list/database.yaml')).toBe(changed);
		await keep('Claude Code').click();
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
		await page.getByRole('button', { name: 'Show page' }).click();
		await editor(page).getByText('Tomatoes along the fence.').click();
		await page.keyboard.press('End');
		await page.keyboard.type(' Beans too.');
		await expect.poll(() => workspace.read('Garden plan.md')).toContain('Beans too.');

		await page.getByRole('button', { name: 'Keep', exact: true }).click();
		await expect(page.getByText("Couldn't keep a change")).toBeVisible();
		expect(await workspace.read('Garden plan.md')).toContain('Beans too.');
		await expect(page.getByText('Claude Code suggests changes')).toBeVisible();
	});
});
