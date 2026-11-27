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
		await expect(set).toBeHidden();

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
