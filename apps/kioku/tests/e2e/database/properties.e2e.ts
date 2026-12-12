import type { Locator, Page } from '@playwright/test';
import {
	box,
	cell,
	clickOnHover,
	drag,
	expect,
	openDatabase,
	openRow,
	recordAfterRelease,
	rowTitles,
	settled,
	sidebar,
	slide,
	test
} from '../test';

const SCHEMA = 'reading-list/database.yaml';

function header(page: Page, name: string): ReturnType<Page['getByRole']> {
	return page.getByRole('columnheader', { name, exact: true }).getByRole('button');
}

test.describe('properties', () => {
	test('should draw a status as a round pill with a dot, listed by its group', async ({
		page,
		playground
	}) => {
		await playground.open(page);
		await page
			.getByRole('tree', { name: 'Pages' })
			.getByRole('treeitem', { name: 'Property types', exact: true })
			.click();
		const status = await cell(page, 'Every size', 'Stage');
		const pill = status.locator('[data-slot="badge"]');
		await expect(pill.locator('[data-status-dot]')).toBeVisible();
		const { height } = await box(pill);
		const radius = await pill.evaluate((el) =>
			parseFloat(getComputedStyle(el).borderTopLeftRadius)
		);
		expect(radius).toBeGreaterThan(height / 2);

		await status.click();
		const list = page.getByRole('listbox').or(page.getByRole('dialog')).last();
		for (const group of ['To-do', 'In progress', 'Complete']) {
			await expect(list.getByText(group, { exact: true }).first()).toBeVisible();
		}
	});
});

test.describe('property menu', () => {
	test('should offer Edit property only for a type with settings, as Notion does, never an empty submenu', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		const menu = page
			.getByRole('dialog')
			.filter({ has: page.getByRole('textbox', { name: 'Property name' }) });
		// Text has none; a number has its format, a select its options
		for (const [name, hasEdit] of [
			['Author', false],
			['Rating', true],
			['Status', true]
		] as const) {
			await header(page, name).click();
			await expect(menu.getByRole('button', { name: /^Change type/ })).toBeVisible();
			await expect(menu.getByRole('button', { name: 'Edit property' })).toHaveCount(
				hasEdit ? 1 : 0
			);
			await page.keyboard.press('Escape');
			await expect(menu).toBeHidden();
		}
	});

	test("should color and reorder options in Edit property, like Notion's", async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		await header(page, 'Status').click();
		await page.getByRole('button', { name: 'Edit property' }).click();

		await page.getByRole('button', { name: 'Edit Reading' }).click();
		await page.getByRole('button', { name: 'Blue' }).click();
		await expect.poll(() => workspace.read(SCHEMA)).toContain('{ name: Reading, color: blue }');
		// Escape closes the option's menu, under its row, and Edit property stays
		await page.keyboard.press('Escape');
		await expect(page.getByRole('textbox', { name: 'Option name' })).toBeHidden();

		// Done dragged by its handle above To read, onto the top of To read's row
		const handle = page.getByLabel('Move Done');
		const [from, above] = [await box(handle), await box(page.getByLabel('Move To read'))];
		await slide(
			page,
			handle,
			{ x: from.x + from.width / 2, y: above.y + 2 },
			{ isReleased: false }
		);
		const frames = await recordAfterRelease(handle);
		await page.mouse.up();
		await expect
			.poll(async () => {
				const text = await workspace.read(SCHEMA);
				return text.indexOf('Done') < text.indexOf('To read');
			})
			.toBe(true);
		// From the release on it eases into its place and stays, never back where it started, as the list follows the file
		await settled(page);
		const top = (await box(handle)).y;
		const ys = (await frames()).map((at) => at.y);
		expect(ys.at(-1)).toBe(top);
		expect(ys.every((y) => y <= top + 0.5 && y < from.y - 1)).toBe(true);
	});

	test('should slide the other options aside while one is dragged, put them back on Escape, and move one by the keys', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		await header(page, 'Status').click();
		await page.getByRole('button', { name: 'Edit property' }).click();
		const schema = await workspace.read(SCHEMA);
		const options = page
			.locator('[data-slot="sortable-list"]')
			.filter({ has: page.getByLabel('Move Done') })
			.locator('[data-sortable-item]');
		const row = (name: string): Locator => options.filter({ has: page.getByLabel(`Move ${name}`) });
		// The handles show at rest, as Notion's option list shows them
		await expect(page.getByLabel('Move To read')).toBeVisible();
		const [toRead, reading, done] = [
			await box(row('To read')),
			await box(row('Reading')),
			await box(row('Done'))
		];

		// Mid-drag, Done held over Reading's top half: Reading slides down into Done's place, To read stays
		const handle = page.getByLabel('Move Done');
		const grip = await box(handle);
		await slide(
			page,
			handle,
			{ x: grip.x + grip.width / 2, y: reading.y + 2 },
			{ isReleased: false }
		);
		await expect.poll(async () => (await box(row('Reading'))).y).toBeCloseTo(done.y, 0);
		expect((await box(row('To read'))).y).toBeCloseTo(toRead.y, 0);

		// Escape slides everything back and writes nothing
		await page.keyboard.press('Escape');
		await page.mouse.up();
		await expect.poll(async () => (await box(row('Reading'))).y).toBeCloseTo(reading.y, 0);
		await expect.poll(async () => (await box(row('Done'))).y).toBeCloseTo(done.y, 0);
		await expect(page.getByRole('textbox', { name: 'Add an option' })).toBeVisible();
		await settled(page);
		expect(await workspace.read(SCHEMA)).toBe(schema);

		// From the keys: Space picks Done up, ↑ moves it above Reading, Space drops it there
		await handle.focus();
		await page.keyboard.press('Space');
		await page.keyboard.press('ArrowUp');
		await expect.poll(async () => (await box(row('Reading'))).y).toBeCloseTo(done.y, 0);
		await page.keyboard.press('Space');
		await expect
			.poll(() => workspace.read(SCHEMA))
			.toMatch(/To read[\s\S]*Done[\s\S]*Reading[\s\S]*views:/);
		await expect(options).toHaveText(['To read', 'Done', 'Reading']);
		await expect(handle).toBeFocused();
		await expect(page.getByRole('status').filter({ hasText: 'Done dropped' })).toHaveCount(1);
	});

	test('should open a select over its cell, drag its options into order, recolor and rename one from its ⋯, and preview a new one', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		const cell = page
			.getByRole('row')
			.filter({ hasText: 'Piranesi' })
			.locator('[data-property="Status"]');
		await cell.click();
		const search = page.getByRole('textbox', { name: 'Search or create' });
		await expect(search).toBeFocused();
		// Over the cell, as Notion's: the picker's top is the cell's
		await expect
			.poll(async () => {
				const [cellBox, fieldBox] = [await box(cell), await box(search)];
				return Math.abs(fieldBox.y - cellBox.y) < cellBox.height;
			})
			.toBe(true);
		await expect(page.getByText('Select an option or create one')).toBeVisible();

		// Typing a new name shows the chip it will be
		await search.fill('Abandoned');
		await expect(
			page.getByRole('option').filter({ hasText: 'Create' }).locator('[data-slot="badge"]')
		).toHaveText('Abandoned');
		await search.fill('');

		// ⋯ on an option opens its menu beside the picker, which stays open: a color, then a new name for the rows that
		// have it
		const option = page.getByRole('option', { name: 'Done' });
		await clickOnHover(option, option.getByRole('button', { name: 'Edit Done' }));
		const [picker, menu] = [
			await box(search),
			await box(page.getByRole('dialog', { name: 'Done option' }))
		];
		expect(menu.x >= picker.x + picker.width || menu.x + menu.width <= picker.x).toBe(true);
		await page.getByRole('button', { name: 'Green' }).click();
		await expect.poll(() => workspace.read(SCHEMA)).toContain('{ name: Done, color: green }');
		const name = page.getByRole('textbox', { name: 'Option name' });
		await name.fill('Finished');
		await name.press('Enter');
		await expect
			.poll(() => workspace.read('reading-list/piranesi.md'))
			.toContain('Status: Finished');
		// Escape closes the option's menu alone, giving the keys back to the picker's search
		await page.keyboard.press('Escape');
		await expect(name).toBeHidden();
		await expect(search).toBeFocused();

		// Its ⋮⋮, shown at rest, drags it, picking nothing
		const finished = page.getByRole('option', { name: 'Finished' });
		const from = await box(finished.getByLabel('Move Finished'));
		const first = await box(page.getByRole('option').first());
		await slide(page, finished.getByLabel('Move Finished'), { x: from.x, y: first.y + 4 });
		await expect(page.getByRole('option')).toHaveText(['Finished', 'To read', 'Reading']);
		await expect
			.poll(() => workspace.read(SCHEMA))
			.toMatch(/name: Finished[\s\S]*To read[\s\S]*Reading/);
		expect(await workspace.read('reading-list/piranesi.md')).toContain('Status: Finished');
	});

	test('should keep a multi-select picker’s caret on its chips’ line while a few letters fit there, as Notion’s', async ({
		page,
		workspace
	}) => {
		// Written before the window opens: one written while it watches is told by FSEvents, late on a busy Mac, and
		// the database read again then closes the picker
		const schema = await workspace.read(SCHEMA);
		await workspace.write(
			SCHEMA,
			schema.replace(
				'  - name: Rating\n    type: number\n',
				'  - name: Rating\n    type: number\n  - name: Tags\n    type: multi_select\n'
			)
		);
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		await page
			.getByRole('row')
			.filter({ hasText: 'Piranesi' })
			.locator('[data-property="Tags"]')
			.click();
		const search = page.getByRole('textbox', { name: 'Search or create' });
		await expect(search).toBeFocused();
		const field = page.locator('[data-slot="menu-search"]').filter({ has: search });
		for (const name of ['Fiction', 'Myth', 'Labyrinth', 'Tides', 'Statues', 'Birds', 'Halls']) {
			// Typed key by key: the text `fill` inserts at once sometimes never arrives in WebKit while the pick before is
			// drawn, which keys never did
			await search.pressSequentially(name);
			await search.press('Enter');
			const chip = field.locator('[data-slot="badge"]').last();
			await expect(chip).toContainText(name);
			// Read at one moment, and again until it holds: the pick's write draws the chips and the field anew, and reads
			// one after another could catch a chip where it was and the caret where it is
			await expect
				.poll(
					() =>
						field.evaluate((element) => {
							const chips = [...element.querySelectorAll('[data-slot="badge"]')];
							const last = chips.at(-1)?.getBoundingClientRect();
							const caret = element.querySelector('input')?.getBoundingClientRect();
							if (last == null || caret == null) {
								return 'nothing to measure';
							}
							if (element.getBoundingClientRect().right - last.right <= 40) {
								return 'beside';
							}
							const middle = last.y + last.height / 2;
							return caret.top <= middle && middle <= caret.bottom ? 'beside' : 'below';
						}),
					{ message: name }
				)
				.toBe('beside');
		}
	});

	test('should calculate a column in the table’s foot from its menu, kept in the view, as Notion’s Calculate', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		const menu = page.getByRole('dialog');
		await header(page, 'Rating').click();
		await menu.getByRole('button', { name: /^Calculate/ }).click();
		await menu.getByRole('button', { name: 'Sum' }).click();
		await expect.poll(() => workspace.read(SCHEMA)).toContain('calculate:\n      Rating: sum\n');
		const foot = page.getByRole('rowgroup', { name: 'Calculations' });
		// 5 + 4 + the third book's rating, whatever it is, so read it from the files
		const ratings = await Promise.all(
			['piranesi', 'the-dispossessed', 'four-thousand-weeks'].map(async (name) =>
				Number(/Rating: (\d+)/.exec(await workspace.read(`reading-list/${name}.md`))?.[1] ?? 0)
			)
		);
		await expect(foot).toContainText(`Sum${ratings.reduce((a, b) => a + b, 0)}`);

		// The title column counts
		await header(page, 'Name').click();
		await menu.getByRole('button', { name: /^Calculate/ }).click();
		await menu.getByRole('button', { name: 'Count all' }).click();
		await expect(foot).toContainText('Count3');
		await expect.poll(() => workspace.read(SCHEMA)).toContain('title: count');
		await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
		await page.keyboard.press('Meta+z');
		await expect(foot).not.toContainText('Count3');
	});

	test('should show the table’s foot only once a column calculates, then pick more from it, as Notion’s does', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		await expect.poll(() => rowTitles(page)).toHaveLength(3);
		// No calculation, no foot
		const foot = page.getByRole('rowgroup', { name: 'Calculations' });
		await expect(foot).toHaveCount(0);

		// One picked from a column's menu shows the foot
		const menu = page.getByRole('dialog');
		await header(page, 'Rating').click();
		await menu.getByRole('button', { name: /^Calculate/ }).click();
		await menu.getByRole('button', { name: 'Count all' }).click();
		await expect(foot).toContainText('Count3');

		// Then a column without one shows Calculate while the pointer is over its cell
		const calculate = foot.getByRole('button', { name: 'Calculate Author' });
		await expect(calculate).toHaveCSS('opacity', '0');
		await calculate.hover();
		await expect(calculate).toHaveCSS('opacity', '1');
		// Count all's write redraws the foot, which can hide it again under the pointer
		await clickOnHover(calculate, calculate);
		await page.getByRole('menuitemradio', { name: 'Count empty' }).click();
		await expect.poll(() => workspace.read(SCHEMA)).toContain('Author: empty');
		await expect(foot).toContainText('Empty0');

		// A calculation opens the same menu, where None takes it away, and the foot goes with the last
		for (const shown of [/^Empty/, /^Count/]) {
			await foot.getByRole('button', { name: shown }).click();
			await page.getByRole('menuitemradio', { name: 'None' }).click();
			// The menu closes before the next opens
			await expect(page.getByRole('menu')).toHaveCount(0);
		}
		await expect.poll(() => workspace.read(SCHEMA)).not.toContain('calculate:');
		await expect(foot).toHaveCount(0);
	});

	test('should wrap, insert, duplicate, hide and delete from a column header', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		const yaml = (): Promise<string> => workspace.read(SCHEMA);

		await header(page, 'Author').click();
		await page.getByRole('button', { name: 'Wrap content' }).click();
		await expect.poll(yaml).toMatch(/- name: All books\n[\s\S]*wrap:\n\s+- Author/);

		await header(page, 'Author').click();
		await page.getByRole('button', { name: 'Insert left' }).click();
		await expect.poll(yaml).toContain('- name: Property\n    type: text');
		await expect
			.poll(yaml)
			.toMatch(/columns:\n\s+- Status\n\s+- Property\n\s+- Author\n\s+- Rating/);
		await expect(page.getByRole('columnheader', { name: 'Property', exact: true })).toBeVisible();

		await header(page, 'Rating').click();
		await page.getByRole('button', { name: 'Duplicate property' }).click();
		await expect.poll(yaml).toContain('- name: Rating 2\n    type: number');
		await expect(page.getByRole('columnheader', { name: 'Rating 2' })).toBeVisible();

		await header(page, 'Rating 2').click();
		await page.getByRole('button', { name: 'Delete property' }).click();
		await expect.poll(yaml).not.toContain('Rating 2');

		await header(page, 'Author').click();
		await page.getByRole('button', { name: 'Hide', exact: true }).click();
		await expect(page.getByRole('columnheader', { name: 'Author' })).toBeHidden();
		await expect.poll(yaml).toMatch(/columns:\n\s+- Status\n\s+- Property\n\s+- Rating\n/);
	});

	test("should rename a property from a row's properties under its title and from its column", async ({
		page,
		workspace
	}) => {
		const piranesi = 'reading-list/piranesi.md';
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		await page
			.getByRole('row')
			.filter({ hasText: 'Piranesi' })
			.getByRole('button', { name: 'Open', exact: true })
			.click({ modifiers: ['Meta'] });
		await page.getByRole('tab', { name: 'Piranesi' }).click();

		// The name under the title opens the property's menu, without what a view does with a column
		const properties = page.locator('.kioku-properties');
		await properties.getByRole('button', { name: 'Status property' }).click();
		await expect(page.getByRole('button', { name: 'Sort ascending' })).toHaveCount(0);
		const name = page.getByRole('textbox', { name: 'Property name', exact: true });
		await name.fill('Stage');
		await name.press('Enter');
		await expect.poll(() => workspace.read(SCHEMA)).toContain('- name: Stage\n    type: select');
		await expect.poll(() => workspace.read(piranesi)).toContain('\nStage: Done\n');
		await expect(properties.getByRole('button', { name: 'Stage property' })).toBeVisible();
		await expect(properties.locator('[data-property="Stage"]')).toContainText('Done');
		await page.keyboard.press('Escape');

		// And from the table's column, every row with it
		await page.getByRole('tab', { name: 'Reading list' }).click();
		await header(page, 'Stage').click();
		await page.getByRole('textbox', { name: 'Property name', exact: true }).fill('Phase');
		await page.keyboard.press('Enter');
		await expect.poll(() => workspace.read(SCHEMA)).toContain('- name: Phase\n    type: select');
		await expect.poll(() => workspace.read(piranesi)).toContain('\nPhase: Done\n');
		await page.keyboard.press('Escape');
		await expect(page.getByRole('columnheader', { name: 'Phase' })).toBeVisible();
	});

	test('should add a property from the type grid, Enter taking the type typed', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		await page.getByRole('button', { name: 'Add a property' }).click();
		await page.getByRole('textbox', { name: 'New property name' }).fill('Date');
		await page.keyboard.press('Enter');
		await expect.poll(() => workspace.read(SCHEMA)).toContain('- name: Date\n    type: date');
	});

	test('should pick a relation’s database by its title, with where it is, as Notion does', async ({
		page,
		workspace
	}) => {
		const schema = await workspace.read(SCHEMA);
		await workspace.write(
			SCHEMA,
			schema.replace('properties:\n', 'properties:\n  - name: Related\n    type: relation\n')
		);
		await workspace.write('archive/old-books/database.yaml', 'title: Reading list\n');
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).first().click();
		await header(page, 'Related').click();
		await page.getByRole('button', { name: 'Edit property' }).click();
		await page.getByRole('combobox', { name: 'Related database' }).click();
		const options = page.getByRole('option');
		await expect(options).toHaveCount(2);
		// The pages and folders it is in, by their names, not its folder's path
		const archived = options.filter({ hasText: 'archive' });
		await expect(archived).toContainText('Reading list');
		await expect(archived).not.toContainText('old-books');
		await options.filter({ hasNotText: 'archive' }).click();
		await expect
			.poll(() => workspace.read(SCHEMA))
			.toContain('  - name: Related\n    type: relation\n    database: reading-list\n');
	});

	test('should draw a true formula as a ticked box that stays as it is, as Notion does', async ({
		page,
		playground
	}) => {
		await playground.open(page);
		await openDatabase(page, 'Recipes');
		await page.getByRole('link', { name: 'Overnight oats' }).click();
		// A value that can't change here, not a control that is off: ticked and drawn as the checkbox property's
		const quick = page
			.getByRole('complementary', { name: 'Side peek' })
			.locator('[data-property="Quick"]')
			.getByRole('checkbox', { name: 'Quick' });
		await expect(quick).toBeChecked();
		await expect(quick).toBeEnabled();
		await expect(quick).toHaveAttribute('aria-readonly', 'true');
	});

	test('should open a rollup’s setup from a click on its cell, as Notion’s does', async ({
		page,
		playground
	}) => {
		await playground.open(page);
		await openDatabase(page, 'Ingredients');
		await (await cell(page, 'Butter', 'Used in')).click();
		const setup = page.getByRole('dialog', { name: 'Used in setup' });
		await expect(setup.getByRole('combobox', { name: 'Rollup relation' })).toHaveText(/Recipes/);
		await expect(setup.getByRole('combobox', { name: 'Rollup property' })).toHaveText(/Name/);
		await setup.getByRole('combobox', { name: 'Rollup calculation' }).click();
		await page.getByRole('option', { name: 'Show original' }).click();
		await expect
			.poll(() => playground.read('ingredients/database.yaml'))
			.toContain('    property: title\n    function: show\n');
		await page.keyboard.press('Escape');
		await expect(setup).toBeHidden();
	});

	test('should name the rollups a removed property breaks, and bring it back with Undo', async ({
		page,
		playground
	}) => {
		const path = 'property-types/database.yaml';
		const schema = await playground.read(path);
		await playground.open(page);
		await sidebar(page)
			.getByRole('tree', { name: 'Pages' })
			.getByRole('treeitem', { name: 'Property types', exact: true })
			.click();
		await header(page, 'Count').click();
		await page.getByRole('button', { name: 'Delete property' }).click();
		await expect.poll(() => playground.read(path)).not.toContain('- name: Count\n');

		// Notion leaves a rollup or formula reading it broken; the toast says which
		const toast = page.getByRole('dialog').filter({ hasText: 'Deleted Count' });
		await expect(toast).toContainText('Related total and Total read it and show an error now.');
		await toast.getByRole('button', { name: 'Undo' }).click();
		await expect.poll(() => playground.read(path)).toBe(schema);
	});
});

test.describe('properties on a page', () => {
	test('should hide a property on every page, always or while it is empty, behind a line that shows it in its place, as Notion does', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await openDatabase(page, 'Reading list');
		await openRow(page, 'The Dispossessed');
		const names = page.locator('[data-property-row]').getByRole('button', { name: / property$/ });
		const add = page.locator('.kioku-properties').getByRole('button', { name: 'Add a property' });
		const setVisibility = async (property: string, visibility: string): Promise<void> => {
			await page.getByRole('button', { name: `${property} property`, exact: true }).click();
			await page.getByRole('button', { name: 'Property visibility' }).click();
			await page.getByRole('button', { name: visibility }).click();
		};
		await expect(names).toHaveText(['Status', 'Author', 'Rating']);

		await setVisibility('Author', 'Always hide');
		await expect(names).toHaveText(['Status', 'Rating']);
		expect(await workspace.read(SCHEMA)).toContain('page:\n  hide:\n    - Author\n');
		await expect(add).toBeHidden();
		await page.getByRole('button', { name: '1 more property' }).click();
		await expect(names).toHaveText(['Status', 'Author', 'Rating']);
		await expect(add).toBeVisible();
		await page.getByRole('button', { name: 'Hide 1 property' }).click();
		await expect(names).toHaveText(['Status', 'Rating']);

		// With a value it shows, and a page without one hides it
		await setVisibility('Rating', 'Hide when empty');
		await expect
			.poll(() => workspace.read(SCHEMA))
			.toContain('page:\n  hide_when_empty:\n    - Rating\n  hide:\n    - Author\n');
		await expect(names).toHaveText(['Status', 'Rating']);
		await openRow(page, 'Four Thousand Weeks');
		await expect(names).toHaveText(['Status']);
		await expect(page.getByRole('button', { name: '2 more properties' })).toBeVisible();

		// The table keeps its columns, and each step is one Undo
		await expect(page.getByRole('columnheader', { name: 'Author' })).toBeVisible();
		await page.keyboard.press('Meta+z');
		await expect.poll(() => workspace.read(SCHEMA)).not.toContain('hide_when_empty');
		await page.keyboard.press('Meta+z');
		await expect.poll(() => workspace.read(SCHEMA)).not.toContain('page:');
		await expect(names).toHaveText(['Status', 'Author', 'Rating']);
	});

	test('should reorder every page’s properties by dragging one by its name, whose icon turns into a grip', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await openDatabase(page, 'Reading list');
		await openRow(page, 'The Dispossessed');
		const names = page.locator('[data-property-row]').getByRole('button', { name: / property$/ });
		const rating = page.getByRole('button', { name: 'Rating property', exact: true });
		await expect(rating.locator('.lucide-grip-vertical')).toBeHidden();
		await rating.hover();
		await expect(rating.locator('.lucide-grip-vertical')).toBeVisible();

		const top = await box(names.first());
		await drag(page, rating, { x: top.x + 40, y: top.y + 4 });
		await expect(names).toHaveText(['Rating', 'Status', 'Author']);
		await expect
			.poll(() => workspace.read(SCHEMA))
			.toContain('page:\n  order:\n    - Rating\n    - Status\n    - Author\n');
		// Letting go opened no menu, and another page has the order too
		await expect(page.getByRole('textbox', { name: 'Property name' })).toBeHidden();
		await openRow(page, 'Piranesi');
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveText('Piranesi');
		await expect(names).toHaveText(['Rating', 'Status', 'Author']);

		await page.keyboard.press('Meta+z');
		await expect(names).toHaveText(['Status', 'Author', 'Rating']);
		await expect.poll(() => workspace.read(SCHEMA)).not.toContain('page:');
	});
});
