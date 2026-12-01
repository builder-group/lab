import type { Database } from '../src/environment';
import { expect, invoke, rowTitles, sidebar, test } from './test';

// Rust reads database.yaml for the window, the index and agents alike (`read_database`); these tests check they
// agree: a view Rust can't fully read says why in its place, an agent is refused with the same reason, and what
// the app writes reads back without a problem.

const SCHEMA = 'reading-list/database.yaml';

test.describe('database schemas', () => {
	test('should show a bad view’s problem in the view and refuse an agent with the same reason', async ({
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

		// An agent writing the same view is refused with what the view says
		await page.getByRole('button', { name: 'Started' }).click();
		const shown = await note.innerText();
		const agent = workspace.agent();
		const view = `  - name: Next
    filter:
      - property: Stauts
        is: Reading
`;
		const refused = await agent
			.edit(SCHEMA, `${await workspace.read(SCHEMA)}${view}`, 'Add a view')
			.then(
				() => '',
				(error: unknown) => String(error)
			);
		expect(refused).toContain('In Reading list/database.yaml, view “Next”: ');
		expect(refused).toContain(shown.trim());
		expect(await workspace.read(SCHEMA)).not.toContain('name: Next');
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
		await page.getByRole('button', { name: 'Sort descending' }).click();
		await expect.poll(() => workspace.read(SCHEMA)).toContain('order: descending');

		// A rename, which the views follow, in one op with the rows
		await page.getByRole('columnheader', { name: 'Status' }).getByRole('button').click();
		await page.getByRole('textbox', { name: 'Property name', exact: true }).fill('Stage');
		await page.keyboard.press('Enter');
		await expect.poll(() => workspace.read(SCHEMA)).toContain('- name: Stage');
		await expect.poll(() => workspace.read('reading-list/piranesi.md')).toContain('Stage: Done');
		await page.keyboard.press('Escape');

		const text = await workspace.read(SCHEMA);
		expect(text).toContain('property: Stage\n        is: Done');
		const read = await invoke<Database>('check_database', {
			rootPath: workspace.root,
			database: 'Reading list',
			text
		});
		expect(read.diagnostics).toEqual([]);
		expect(read.properties.map((p) => p.name)).toEqual([
			'Stage',
			'Author',
			'Rating',
			'Finished on'
		]);
		expect(read.views.find((v) => v.name === 'Finished')).toMatchObject({
			filters: [{ property: 'Stage', op: 'is', value: 'Done' }],
			sorts: [{ property: 'Rating', descending: true }]
		});
		// The view shows the rows the file says
		await expect(page.getByLabel('1 of 3 pages', { exact: true })).toBeVisible();
		await expect(page.getByRole('note')).toHaveCount(0);
	});

	test('should rename an option in the rows and the schema together, or in neither', async ({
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

		// With database.yaml changed outside Kioku, Rust refuses the whole rename and no row changes
		const schema = await workspace.read(SCHEMA);
		const before = await workspace.read(row);
		const outside = schema.replace('    type: number\n', '    type: number\n# by hand\n');
		await workspace.write(SCHEMA, outside);
		await renameReading('Started');
		await expect(page.getByText('database.yaml changed outside Kioku')).toBeVisible();
		await page.keyboard.press('Escape');
		expect(await workspace.read(row)).toBe(before);
		expect(await workspace.read(SCHEMA)).toBe(outside);

		// Once it is in a version, the rows and the schema are renamed in one op
		workspace.commit();
		await renameReading('Started');
		await expect
			.poll(() => workspace.read(SCHEMA))
			.toBe(outside.replace('[To read, Reading, Done]', '[To read, Started, Done]'));
		expect(await workspace.read(row)).toBe(before.replace('Status: Reading', 'Status: Started'));
	});
});
