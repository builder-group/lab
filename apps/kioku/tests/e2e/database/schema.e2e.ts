import { expect, rowTitles, sidebar, test } from '../test';

// Rust reads database.yaml for the window, the index and agents alike (`read_database`); these tests check the
// window agrees: a view Rust can't fully read says why in its place, and what the app writes reads back without a
// problem. That an agent is refused with the same reason is `agents::mcp`'s test.

const SCHEMA = 'reading-list/database.yaml';

test.describe('database schemas', () => {
	test('should show a bad view’s problem in the view and its rows without the condition', async ({
		page,
		workspace
	}) => {
		const text = await workspace.read(SCHEMA);
		await workspace.write(
			SCHEMA,
			`${text}  - name: Started
    filter:
      - property: Stauts
        is: Reading
`
		);
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		const note = page.getByRole('note');

		// The views that fit show none
		await expect(page.getByLabel('3 pages', { exact: true })).toBeVisible();
		await expect(note).toHaveCount(0);

		// The bad one names what doesn't fit, and shows its rows without that condition
		await page.getByRole('button', { name: 'Started' }).click();
		await expect(note).toContainText('Reading list has no property "Stauts"');
		await expect.poll(async () => (await rowTitles(page)).length).toBe(3);
		await page.getByRole('button', { name: 'Finished', exact: true }).click();
		await expect(note).toHaveCount(0);
	});

	test('should write schema edits made in the app that Rust reads without a problem', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		await expect(page.getByLabel('3 pages', { exact: true })).toBeVisible();

		// A new property
		await page.getByRole('button', { name: 'Add a property' }).click();
		await page.getByRole('textbox', { name: 'New property name' }).fill('Finished on');
		await page.getByRole('button', { name: 'Date', exact: true }).click();
		await expect
			.poll(() => workspace.read(SCHEMA))
			.toContain('- name: Finished on\n    type: date');

		// A sort and a filter on a saved view
		await page.getByRole('button', { name: 'Finished', exact: true }).click();
		await page.getByRole('columnheader', { name: 'Rating' }).getByRole('button').click();
		await page.getByRole('dialog').getByRole('button', { name: 'Sort', exact: true }).click();
		await page.getByRole('button', { name: 'Sort descending' }).click();
		await expect.poll(() => workspace.read(SCHEMA)).toContain('direction: descending');

		// A rename, which the views follow, in one op with the rows
		await page.getByRole('columnheader', { name: 'Status' }).getByRole('button').click();
		await page.getByRole('textbox', { name: 'Property name', exact: true }).fill('Stage');
		await page.keyboard.press('Enter');
		await expect.poll(() => workspace.read(SCHEMA)).toContain('- name: Stage');
		await expect.poll(() => workspace.read('reading-list/piranesi.md')).toContain('Stage: Done');
		await page.keyboard.press('Escape');

		const text = await workspace.read(SCHEMA);
		expect(text).toContain('property: Stage\n        is: Done');
		// The view shows the rows the file says
		await expect(page.getByLabel('1 of 3 pages', { exact: true })).toBeVisible();
		await expect(page.getByRole('note')).toHaveCount(0);
	});

	test('should start every row of a new status at Not started, which ⌘Z takes out again', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		await expect(page.getByLabel('3 pages', { exact: true })).toBeVisible();
		const before = await workspace.read('reading-list/piranesi.md');
		const schema = await workspace.read(SCHEMA);
		await page.getByRole('button', { name: 'Add a property' }).click();
		await page.getByRole('textbox', { name: 'New property name' }).fill('Stage');
		await page.getByRole('dialog').getByRole('button', { name: 'Status', exact: true }).click();
		await expect(page.getByRole('grid').getByText('Not started', { exact: true })).toHaveCount(3);
		expect(await workspace.read('reading-list/piranesi.md')).toContain('Stage: Not started');

		await page.keyboard.press('ControlOrMeta+z');
		await expect.poll(() => workspace.read(SCHEMA)).toBe(schema);
		await expect.poll(() => workspace.read('reading-list/piranesi.md')).toBe(before);
	});

	test('should ask which database a new relation links to, and name it for that one', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		await expect(page.getByLabel('3 pages', { exact: true })).toBeVisible();
		await page.getByRole('button', { name: 'Add a property' }).click();
		await page.getByRole('button', { name: 'Relation', exact: true }).click();
		const choices = page.getByRole('dialog').getByRole('option');
		await expect(choices.first()).toHaveAccessibleName(/^Reading list/);
		await page.keyboard.type('read');
		await page.keyboard.press('Enter');
		const name = page.getByRole('textbox', { name: 'Name the new property' });
		await expect(name).toHaveValue('Reading list');
		await name.fill('Like it');
		await name.press('Enter');
		await expect
			.poll(() => workspace.read(SCHEMA))
			.toContain('- name: Like it\n    type: relation\n    database: reading-list');

		// Closed before a database is picked, it adds nothing
		const text = await workspace.read(SCHEMA);
		await page.getByRole('button', { name: 'Add a property' }).click();
		await page.getByRole('button', { name: 'Relation', exact: true }).click();
		await expect(choices.first()).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(choices).toHaveCount(0);
		expect(await workspace.read(SCHEMA)).toBe(text);
	});

	test('should rename an option in the rows and the schema together, keeping a change made outside Kioku', async ({
		page,
		workspace
	}) => {
		const row = 'reading-list/the-dispossessed.md';
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		const renameReading = async (to: string): Promise<void> => {
			await page.getByRole('columnheader', { name: 'Status' }).getByRole('button').click();
			await page.getByRole('button', { name: 'Edit property' }).click();
			await page.getByRole('button', { name: 'Edit Reading' }).click();
			const option = page.getByRole('textbox', { name: 'Option name' });
			await option.fill(to);
			await option.press('Enter');
		};

		// With database.yaml changed outside Kioku, the rows and the schema are renamed in one op that keeps that change
		const schema = await workspace.read(SCHEMA);
		const before = await workspace.read(row);
		const outside = schema.replace('    type: number\n', '    type: number\n# by hand\n');
		await workspace.write(SCHEMA, outside);
		await renameReading('Started');
		// The renamed option keeps the color it showed in, picked from its old name, now written
		await expect.poll(() => workspace.read(SCHEMA)).toContain('{ name: Started, color: pink }');
		expect(await workspace.read(SCHEMA)).toContain('# by hand\n');
		expect(await workspace.read(row)).toBe(before.replace('Status: Reading', 'Status: Started'));
	});
});
