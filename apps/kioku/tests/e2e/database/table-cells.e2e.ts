import type { Locator, Page } from '@playwright/test';
import {
	box,
	cell,
	clickOnHover,
	expect,
	expectPage,
	expectStill,
	openDatabase,
	openRow,
	rowHandle,
	rowTitles,
	settled,
	tableRow,
	test,
	windowTab
} from '../test';

/** Selects a cell without editing it: a click edits, and Escape leaves the cell selected */
async function selectCell(page: Page, title: string, column: string): Promise<void> {
	await (await cell(page, title, column)).click();
	await page.keyboard.press('Escape');
	await expect(page.getByRole('grid', { name: 'Pages' })).toBeFocused();
}

/** Clicks the page's empty part below its content */
async function clickBlank(page: Page): Promise<void> {
	// By the window, since a modal menu hides the page from roles
	const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
	await page.mouse.click(width / 2, height - 60);
}

test.describe('table cells', () => {
	test('should clear a cell and a range with Backspace and Delete, and bring them back with ⌘Z', async ({
		page,
		playground
	}) => {
		await playground.open(page);
		await openDatabase(page, 'People');
		await selectCell(page, 'Ada Example', 'Organization');
		await page.keyboard.press('Backspace');
		await expect.poll(() => playground.read('people/ada-example.md')).not.toContain('Organization');
		await expect(await cell(page, 'Ada Example', 'Organization')).toHaveText('');
		await page.keyboard.press('Meta+z');
		await expect
			.poll(() => playground.read('people/ada-example.md'))
			.toContain('Organization: Example Labs');
		// A cell acts on the value it shows, so the next step waits for the table to show the value back
		await expect(await cell(page, 'Ada Example', 'Organization')).toHaveText('Example Labs');

		// Shift+→ spans Organization and Tags, and Delete clears both as one step
		await selectCell(page, 'Ada Example', 'Organization');
		await page.keyboard.press('Shift+ArrowRight');
		await page.keyboard.press('Delete');
		await expectPage(playground, 'people/ada-example.md', {
			title: 'Ada Example',
			properties: { Email: 'ada@example.com', Phone: '+1 555 0100' },
			body: ''
		});
		await page.keyboard.press('Meta+z');
		await expect.poll(() => playground.read('people/ada-example.md')).toContain('Mentor');
		await expect.poll(() => playground.read('people/ada-example.md')).toContain('Example Labs');
	});

	test('should copy cells as tab-separated text and paste them into other cells, typed', async ({
		page,
		playground
	}) => {
		await page.addInitScript(() => {
			const copied: string[] = [];
			Object.assign(window, { copied });
			Object.defineProperty(navigator, 'clipboard', {
				value: {
					writeText: (text: string) => Promise.resolve(void copied.push(text)),
					write: async (items: ClipboardItem[]) => {
						for (const item of items) {
							copied.push(await (await item.getType('text/plain')).text());
						}
					}
				}
			});
		});
		const copied = (): Promise<string[]> =>
			page.evaluate(() => (window as unknown as { copied: string[] }).copied);
		await playground.open(page);
		await openDatabase(page, 'People');

		// A range of two rows by two columns, by Shift+click
		await selectCell(page, 'Ada Example', 'Organization');
		await (await cell(page, 'Bo Sample', 'Tags')).click({ modifiers: ['Shift'] });
		await page.keyboard.press('Meta+c');
		await expect.poll(copied).toHaveLength(1);
		const [tsv = ''] = await copied();
		expect(tsv.split('\n')[0]).toBe('Example Labs\tMentor');

		// Spreadsheet rows pasted from Cleo's Organization on: text as text, options matched by name
		await selectCell(page, 'Cleo Writer', 'Organization');
		await page.getByRole('grid', { name: 'Pages' }).evaluate((grid) => {
			const data = new DataTransfer();
			data.setData('text/plain', 'Quill Press\tmentor, Friend\r\n');
			grid.dispatchEvent(
				new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })
			);
		});
		await expect
			.poll(() => playground.read('people/cleo-writer.md'))
			.toContain('Organization: Quill Press');
		await expect
			.poll(() => playground.read('people/cleo-writer.md'))
			.toMatch(/Mentor[\s\S]*Friend/);
	});

	test('should go on through a row’s cells with Tab as they are typed, also once the view’s filter leaves the row out, as it does when the keys leave it', async ({
		page,
		workspace
	}) => {
		const names = ['Focus', 'Steps', 'Notes'];
		await workspace.write(
			'track/database.yaml',
			`title: Track\nproperties:\n${names.map((name) => `  - name: ${name}\n    type: text\n`).join('')}views:\n  - name: Open\n    type: table\n    filter:\n      - { property: Focus, is_empty: true }\n`
		);
		for (const day of ['One', 'Two', 'Three']) {
			await workspace.write(`track/${day.toLowerCase()}.md`, `---\ntitle: ${day}\n---\n`);
		}
		workspace.commit();
		await workspace.open(page);
		await openDatabase(page, 'Track');

		await (await cell(page, 'Three', 'Focus')).click();
		for (const name of names) {
			await page.keyboard.type(`a ${name}`);
			await page.keyboard.press('Tab');
			// Written and read again, by which the row would have left the view
			await expect.poll(() => workspace.read('track/three.md')).toContain(`a ${name}`);
			if (name !== names.at(-1)) {
				await expect(await cell(page, 'Three', name)).toHaveText(`a ${name}`);
			}
		}
		await expect(page.locator('tr[data-row-path="track/three.md"]')).toHaveCount(0);
		await expect(page.locator('tr[data-row-path]')).toHaveCount(2);
	});

	test('should go on from a cell’s picker with Tab and ⇧Tab, taking what is chosen, and open one with Space, as Notion does', async ({
		page,
		workspace
	}) => {
		await workspace.write(
			'track/database.yaml',
			`title: Track
properties:
  - name: Status
    type: select
    options: [To do, Done]
  - name: Tags
    type: multi_select
    options: [Alpha, Beta]
  - name: When
    type: date
  - name: Files
    type: files
  - name: Books
    type: relation
    database: reading-list
`
		);
		await workspace.write('track/one.md', '---\ntitle: One\n---\n');
		await workspace.write('track/two.md', '---\ntitle: Two\n---\n');
		workspace.commit();
		await workspace.open(page);
		await openDatabase(page, 'Track');
		const selected = async (column: string): Promise<void> => {
			await expect(await cell(page, 'One', column)).toHaveClass(/selected-ring/);
			await expect(page.locator('[data-slot="popover"]')).toHaveCount(0);
		};

		await selectCell(page, 'One', 'Status');
		await page.keyboard.press('Space');
		await page.keyboard.type('don');
		await page.keyboard.press('Tab');
		await selected('Tags');
		await page.keyboard.press('Space');
		// A typed name that is no option yet makes it, and the arrow keys' row is one more
		await page.keyboard.press('ArrowDown');
		await page.keyboard.press('Enter');
		await page.keyboard.type('Gamma');
		await page.keyboard.press('Tab');
		await selected('When');
		await page.keyboard.press('Space');
		await page.keyboard.type('2026-12-24');
		await page.keyboard.press('Tab');
		await selected('Files');
		await page.keyboard.press('Space');
		await page.keyboard.type('https://example.com/a.pdf');
		await page.keyboard.press('Tab');
		await selected('Books');
		await page.keyboard.press('Space');
		await expect(page.getByRole('option', { name: 'Piranesi' })).toBeVisible();
		await page.keyboard.type('pira');
		await page.keyboard.press('Shift+Tab');
		await selected('Files');
		await expectPage(workspace, 'track/one.md', {
			title: 'One',
			properties: {
				Status: 'Done',
				Tags: ['Alpha', 'Gamma'],
				When: '2026-12-24',
				Files: ['https://example.com/a.pdf'],
				Books: ['[[reading-list/piranesi]]']
			},
			body: ''
		});

		// Past the last column it goes to the next row, as it does outside a picker
		await page.keyboard.press('Tab');
		await page.keyboard.press('Space');
		await expect(page.getByRole('option', { name: 'Piranesi' })).toBeVisible();
		await page.keyboard.press('Tab');
		await expect(page.locator('td[data-cell="track/two.md:0"]')).toHaveClass(/selected-ring/);
	});

	test('should fill the cells below from the selected cell’s handle, and take the fill back with one ⌘Z', async ({
		page,
		playground
	}) => {
		await playground.open(page);
		await openDatabase(page, 'People');
		await selectCell(page, 'Ada Example', 'Organization');
		const handle = page.locator('[data-fill-handle]');
		await expect(handle).toHaveCount(1);

		// Dragged down over two rows, as Notion's handle is, the cells it passed take the value
		const from = await box(handle);
		const to = await box(await cell(page, 'Cleo Writer', 'Organization'));
		await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
		await page.mouse.down();
		await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 6 });
		await page.mouse.up();
		await expect
			.poll(() => playground.read('people/bo-sample.md'))
			.toContain('Organization: Example Labs');
		await expect
			.poll(() => playground.read('people/cleo-writer.md'))
			.toContain('Organization: Example Labs');

		// One step back restores both
		await page.keyboard.press('Meta+z');
		await expect.poll(() => playground.read('people/bo-sample.md')).not.toContain('Organization');
		await expect
			.poll(() => playground.read('people/cleo-writer.md'))
			.toContain('Organization: Imaginary Press');
	});

	test('should set a relation’s cells by pasted titles, the fill handle and Edit property on selected rows, on both sides', async ({
		page,
		workspace
	}) => {
		await workspace.write('Projects/database.yaml', 'properties: []\n');
		await workspace.write('Projects/Garden.md', 'Beds\n');
		await workspace.write('Projects/Website.md', 'Pages\n');
		await workspace.write(
			'Tasks/database.yaml',
			'properties:\n  - name: Project\n    type: relation\n    database: Projects\n    reverse: Tasks\n'
		);
		await workspace.write('Tasks/Mow.md', '---\nProject: "[[Website]]"\n---\nLawn\n');
		await workspace.write('Tasks/Paint.md', '---\nProject: "[[Website]]"\n---\nWalls\n');
		workspace.commit();
		const paste = (text: string): Promise<boolean> =>
			page.getByRole('grid', { name: 'Pages' }).evaluate((grid, pasted) => {
				const data = new DataTransfer();
				data.setData('text/plain', pasted);
				return grid.dispatchEvent(
					new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })
				);
			}, text);
		await workspace.open(page);
		await openDatabase(page, 'Tasks');

		// The titles pasted are the rows they name, and one that names none is told, changing nothing
		await selectCell(page, 'Mow', 'Project');
		await paste('garden');
		const garden = /^---\nProject:\n {2}- "\[\[Projects\/Garden\]\]"\n---\n/;
		await expect.poll(() => workspace.read('Tasks/Mow.md')).toMatch(garden);
		await paste('Shed');
		await expect(page.getByText('Project has no page “Shed”')).toBeVisible();

		// Filled down over the next row, whose link is written another way, and taken back
		const from = await box(page.locator('[data-fill-handle]'));
		const to = await box(await cell(page, 'Paint', 'Project'));
		await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
		await page.mouse.down();
		await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 6 });
		await page.mouse.up();
		await expect.poll(() => workspace.read('Tasks/Paint.md')).toMatch(garden);
		await page.keyboard.press('Meta+z');
		await expect.poll(() => workspace.read('Tasks/Paint.md')).toContain('Website');

		// Set on both rows selected
		await selectCell(page, 'Mow', 'Project');
		await page.keyboard.press('Shift+ArrowDown');
		await page.keyboard.press('Escape');
		const bar = page.getByRole('toolbar', { name: 'Selected pages' });
		await bar.getByRole('button', { name: 'Edit property' }).click();
		await page.getByRole('option', { name: 'Project' }).click();
		await page.getByRole('option', { name: 'Garden' }).click();
		await expect.poll(() => workspace.read('Tasks/Paint.md')).toContain('Projects/Garden');
		await page.keyboard.press('Escape');

		// Pasted on the other side, the link is written in the row that holds the relation
		await openDatabase(page, 'Projects');
		await selectCell(page, 'Website', 'Tasks');
		await paste('Mow');
		await expect.poll(() => workspace.read('Tasks/Mow.md')).toContain('Projects/Website');
		expect(await workspace.read('Tasks/Paint.md')).not.toContain('Website');
	});

	test('should come back to the selected cell after a click outside a menu or the cell’s picker', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await openDatabase(page, 'Reading list');
		const grid = page.getByRole('grid', { name: 'Pages' });
		const rating = await cell(page, 'Piranesi', 'Rating');
		const openings = [
			() => page.getByRole('button', { name: 'View settings' }).click(),
			() => page.getByRole('button', { name: 'Page actions' }).click(),
			() => page.keyboard.press('Meta+k')
		];
		for (const open of openings) {
			await selectCell(page, 'Piranesi', 'Rating');
			await open();
			await expect(page.locator('[data-slot="popover"], [data-slot="dialog"]')).toBeVisible();
			await settled(page);
			await clickBlank(page);
			await expect(grid).toBeFocused();
			await expect(rating.locator('[data-fill-handle]')).toBeVisible();
		}

		// The keys go on from the cell its picker opened on too
		await (await cell(page, 'Piranesi', 'Status')).click();
		await expect(page.getByRole('listbox')).toBeVisible();
		await clickBlank(page);
		await expect(page.getByRole('listbox')).toBeHidden();
		await expect(grid).toBeFocused();
		await page.keyboard.press('ArrowRight');
		await page.keyboard.type('Susanna Clarke');
		await page.keyboard.press('Enter');
		await expect
			.poll(() => workspace.read('reading-list/piranesi.md'))
			.toContain('Author: Susanna Clarke');
	});

	test('should stay in the table, on the next row, when a row is moved to Trash, and bring it back not selected', async ({
		page,
		playground
	}) => {
		await playground.open(page);
		await openDatabase(page, 'People');
		const grid = page.getByRole('grid', { name: 'Pages' });
		await expect(tableRow(page, 'Ada Example')).toBeVisible();
		const before = await rowTitles(page);
		const trashed = before[0] ?? '';

		// From the menu of its handle, which selects the row
		await (await rowHandle(page, trashed)).click();
		await page.getByRole('menuitem', { name: 'Move to Trash' }).click();
		await expect.poll(() => rowTitles(page)).toEqual(before.slice(1));
		await expect(grid).toBeFocused();
		await page.keyboard.press('Shift+ArrowDown');
		await page.keyboard.press('Escape');
		const selected = page.getByRole('row', { selected: true });
		await expect(selected).toHaveText([
			new RegExp(before[1] ?? '', 'u'),
			new RegExp(before[2] ?? '', 'u')
		]);
		await page.keyboard.press('Escape');
		await expect(selected).toHaveCount(0);

		await page.keyboard.press('Meta+z');
		await expect.poll(() => rowTitles(page)).toEqual(before);
		await expect(selected).toHaveCount(0);
		await expect(page.getByRole('toolbar', { name: 'Selected pages' })).toBeHidden();
	});

	test('should turn a range into selected rows with Escape, set a property on them and move them to Trash', async ({
		page,
		playground
	}) => {
		await playground.open(page);
		await openDatabase(page, 'People');
		await selectCell(page, 'Ada Example', 'Organization');
		await page.keyboard.press('Shift+ArrowDown');
		await page.keyboard.press('Escape');
		const bar = page.getByRole('toolbar', { name: 'Selected pages' });
		await expect(bar).toContainText('2 selected');

		// Edit property searches its properties, one line each
		await bar.getByRole('button', { name: 'Edit property' }).click();
		await page.getByRole('textbox', { name: 'Search…' }).fill('organ');
		await expect(page.getByRole('option')).toHaveText([/Organization/]);
		await page.getByRole('option', { name: 'Organization' }).click();
		await page.keyboard.type('Acme');
		await page.keyboard.press('Enter');
		await expect
			.poll(() => playground.read('people/ada-example.md'))
			.toContain('Organization: Acme');
		await expect.poll(() => playground.read('people/bo-sample.md')).toContain('Organization: Acme');

		await bar.getByRole('button', { name: 'Move to Trash' }).click();
		await expect.poll(() => playground.exists('people/ada-example.md')).toBe(false);
		await expect.poll(() => playground.exists('people/bo-sample.md')).toBe(false);
		await expect(bar).toBeHidden();
		// Both come back as one step
		await page.getByRole('grid', { name: 'Pages' }).focus();
		await page.keyboard.press('Meta+z');
		await expect.poll(() => playground.exists('people/ada-example.md')).toBe(true);
		await expect.poll(() => playground.exists('people/bo-sample.md')).toBe(true);
	});

	test('should select a cell’s row with Escape and move it to Trash with Backspace, as Notion does', async ({
		page,
		playground
	}) => {
		await playground.open(page);
		await openDatabase(page, 'People');
		await selectCell(page, 'Bo Sample', 'Email');
		await page.keyboard.press('Escape');
		const bar = page.getByRole('toolbar', { name: 'Selected pages' });
		await expect(bar).toContainText('1 selected');
		await expect(page.getByRole('row', { selected: true })).toContainText('Bo Sample');
		await page.keyboard.press('Backspace');
		await expect.poll(() => playground.exists('people/bo-sample.md')).toBe(false);
		await page.getByRole('grid', { name: 'Pages' }).focus();
		await page.keyboard.press('Meta+z');
		await expect.poll(() => playground.exists('people/bo-sample.md')).toBe(true);

		// Escape again lets go of the row
		await selectCell(page, 'Ada Example', 'Email');
		await page.keyboard.press('Escape');
		await expect(bar).toContainText('1 selected');
		await page.keyboard.press('Escape');
		await expect(bar).toBeHidden();
	});

	test('should keep the keys in the table when a group is folded, so the arrows go on from the selected cell', async ({
		page,
		workspace
	}) => {
		const definition = await workspace.read('reading-list/database.yaml');
		await workspace.write(
			'reading-list/database.yaml',
			definition.replace('  - name: All books\n', '  - name: All books\n    group_by: Status\n')
		);
		workspace.commit();
		await workspace.open(page);
		await openDatabase(page, 'Reading list');
		await selectCell(page, 'Piranesi', 'Author');

		// A click on a group's header leaves focus with the table, as any button's click does
		const toRead = page.getByRole('button', { name: /^To read\s*\d/ });
		await toRead.click();
		await expect(toRead).toHaveAttribute('aria-expanded', 'false');
		await expect(page.getByRole('grid', { name: 'Pages' })).toBeFocused();

		// ↑ moves to the row above Piranesi, in the group before, and Backspace clears its cell
		await page.keyboard.press('ArrowUp');
		await page.keyboard.press('Backspace');
		await expect
			.poll(() => workspace.read('reading-list/the-dispossessed.md'))
			.not.toContain('Author');
		await expect.poll(() => workspace.read('reading-list/piranesi.md')).toContain('Author');
	});

	test('should tick a row from the checkbox left of it once hovered, as Notion does, and span cells with Shift-click', async ({
		page,
		playground
	}) => {
		await playground.open(page);
		await openDatabase(page, 'People');
		const [first, second, third] = ['Ada Example', 'Bo Sample', 'Cleo Writer'];
		await expect(page.getByRole('row').locator('[data-row-title]')).toHaveText([
			first,
			second,
			third
		]);
		const box = (title: string): Locator =>
			page.getByRole('checkbox', { name: `Select ${title}`, exact: true });

		// A row's box shows while it is hovered
		await expect(box(first)).toHaveCount(0);
		await clickOnHover(page.getByRole('row').filter({ hasText: first }), box(first));
		const bar = page.getByRole('toolbar', { name: 'Selected pages' });
		await expect(bar).toContainText('1 selected');
		await expect(box(first)).toBeChecked();
		// The header's box lets go of it
		await page.getByRole('checkbox', { name: 'Select all' }).click();
		await expect(bar).toBeHidden();

		// A Shift-click across cells spans a range without the browser's text selection
		await (await cell(page, first, 'Organization')).click();
		await page.keyboard.press('Escape');
		await (await cell(page, third, 'Organization')).click({ modifiers: ['Shift'] });
		expect(await page.evaluate(() => window.getSelection()?.toString() ?? '')).toBe('');
	});

	test('should keep what was typed when Escape leaves a cell or a peek’s field, as Notion does', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await openDatabase(page, 'Reading list');

		// A cell: Escape ends editing with the text kept, back on the cell, and ⌘Z takes it back
		await (await cell(page, 'Piranesi', 'Author')).click();
		await page.keyboard.type(' zz');
		await page.keyboard.press('Escape');
		await expect
			.poll(() => workspace.read('reading-list/piranesi.md'))
			.toContain('Author: Susanna Clarke zz\n');
		await expect(page.getByRole('grid', { name: 'Pages' })).toBeFocused();
		await page.keyboard.press('Meta+z');
		await expect
			.poll(() => workspace.read('reading-list/piranesi.md'))
			.toContain('Author: Susanna Clarke\n');

		// A property in the side peek: Escape keeps the text and leaves the peek open
		const row = page.getByRole('row').filter({ hasText: 'Four Thousand Weeks' });
		await clickOnHover(row, row.getByRole('button', { name: 'Open', exact: true }));
		const peek = page.getByRole('complementary', { name: 'Side peek' });
		await peek.locator('[data-property="Author"]').click();
		await page.keyboard.type(' zz');
		await page.keyboard.press('Escape');
		await expect
			.poll(() => workspace.read('reading-list/four-thousand-weeks.md'))
			.toContain('Author: Oliver Burkeman zz\n');
		await expect(peek).toBeVisible();
	});

	test('should lay Open over a narrow title on hover, on a plate of its own, moving nothing, as Notion’s does', async ({
		page,
		workspace
	}) => {
		// A Name column narrower than a title and Open together, its text wrapping
		const definition = await workspace.read('reading-list/database.yaml');
		await workspace.write(
			'reading-list/database.yaml',
			definition.replace(
				'  - name: All books\n',
				'  - name: All books\n    wrap: [title]\n    widths:\n      title: 100\n'
			)
		);
		workspace.commit();
		await workspace.open(page);
		await openDatabase(page, 'Reading list');
		const row = page.getByRole('row').filter({ hasText: 'Four Thousand Weeks' });
		const title = row.getByText('Four Thousand Weeks', { exact: true });
		const open = row.getByRole('button', { name: 'Open', exact: true });
		await expectStill(page, { row, title }, async () => {
			// At the title's start, clear of where Open shows
			await title.hover({ position: { x: 2, y: 2 } });
			await expect(open).toBeVisible();
		});
		// Over the title, its plate hides the words under it rather than letting them show through
		await expect
			.poll(() => open.evaluate((button) => getComputedStyle(button).backgroundColor))
			.not.toMatch(/rgba\(.*, 0(\.\d+)?\)$|transparent/);
	});

	test('should fade a long title out before the Open its row shows on hover', async ({
		page,
		workspace
	}) => {
		const definition = await workspace.read('reading-list/database.yaml');
		await workspace.write(
			'reading-list/database.yaml',
			definition.replace(
				'  - name: All books\n',
				'  - name: All books\n    widths:\n      title: 180\n'
			)
		);
		workspace.commit();
		await workspace.open(page);
		await openDatabase(page, 'Reading list');
		const row = page.getByRole('row').filter({ hasText: 'Four Thousand Weeks' });
		const title = row.locator('[data-row-title]');
		const open = row.getByRole('button', { name: 'Open', exact: true });
		await expectStill(page, { row, title }, async () => {
			await title.hover({ position: { x: 2, y: 2 } });
			await expect(open).toBeVisible();
		});
		// What cuts and fades the title ends where Open starts
		const line = await box(title.locator('..'));
		expect(line.x + line.width).toBeLessThanOrEqual((await box(open)).x);
	});

	test('should rename a row from a click on its title, and open it from Open, ⌘Enter, ⌘-click and a middle click, as Notion does', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await openDatabase(page, 'Reading list');
		const grid = page.getByRole('grid', { name: 'Pages' });
		const peek = page.getByRole('complementary', { name: 'Side peek' });

		// A click on the title edits it in the cell, and opens nothing. The icon stays and the text starts where it did,
		// so nothing moves.
		const title = grid.locator('[data-row-title]', { hasText: 'Piranesi' });
		const icon = await box(title.locator(':scope > *').first());
		await title.click();
		const field = grid.getByRole('textbox', { name: 'Page title' });
		await expect(field).toBeFocused();
		const cell = grid.locator('td', { has: page.getByRole('textbox', { name: 'Page title' }) });
		expect((await box(cell.locator(':scope > div > *').first())).x).toBeCloseTo(icon.x, 0);
		expect((await box(field)).x).toBeCloseTo(icon.x + icon.width + 6, 0);
		await page.keyboard.type(' II');
		await page.keyboard.press('Enter');
		await expect(grid.locator('[data-row-title]', { hasText: 'Piranesi II' })).toBeVisible();
		await expect(peek).toBeHidden();

		// Open on the hovered row opens it in the side peek
		await openRow(page, 'Piranesi II');
		await expect(peek.getByRole('textbox', { name: 'Page title' })).toHaveText('Piranesi II');
		await page.keyboard.press('Escape');
		await expect(peek).toBeHidden();

		// ⌘Enter on a selected cell opens its row
		await selectCell(page, 'The Dispossessed', 'Author');
		await page.keyboard.press('Meta+Enter');
		await expect(peek.getByRole('textbox', { name: 'Page title' })).toHaveText('The Dispossessed');
		await page.keyboard.press('Escape');
		await expect(peek).toBeHidden();

		// ⌘-click and a middle click on a title open it in a tab behind
		await grid
			.locator('[data-row-title]', { hasText: 'Piranesi II' })
			.click({ modifiers: ['Meta'] });
		await expect(windowTab(page, 'Piranesi II')).toBeVisible();
		await grid
			.locator('[data-row-title]', { hasText: 'The Dispossessed' })
			.click({ button: 'middle' });
		await expect(windowTab(page, 'The Dispossessed')).toBeVisible();
		await expect(grid).toBeVisible();
	});

	test('should open a cell and a row’s title with the caret after the text, so typing adds to it, as Notion does', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await openDatabase(page, 'Reading list');

		await (await cell(page, 'Piranesi', 'Author')).click();
		await page.keyboard.type(' zz');
		await page.keyboard.press('Enter');
		await expect
			.poll(() => workspace.read('reading-list/piranesi.md'))
			.toContain('Author: Susanna Clarke zz\n');

		// Enter on the selected title, reached from the cell by the arrows
		const headers = (await page.getByRole('columnheader').allInnerTexts()).map((t) => t.trim());
		for (let i = 0; i < headers.indexOf('Author'); i++) {
			await page.keyboard.press('ArrowLeft');
		}
		await page.keyboard.press('Enter');
		await expect(
			page.getByRole('grid', { name: 'Pages' }).getByRole('textbox', { name: 'Page title' })
		).toBeFocused();
		await page.keyboard.type(' II');
		await page.keyboard.press('Enter');
		await expect(page.getByRole('row').filter({ hasText: 'Piranesi II' })).toBeVisible();
	});

	test('should edit a cell’s text in a box over the cell, as wide as it, that wraps a long value, as Notion does', async ({
		page,
		playground
	}) => {
		await playground.open(page);
		await openDatabase(page, 'People');
		const target = await cell(page, 'Ada Example', 'Organization');
		await target.click();
		await page.keyboard.type(' and a much longer name that runs well past the width of its column');

		// The whole value shows on more lines, where a one-line field would scroll its start out of view
		const [at, field] = await Promise.all([
			box(target),
			box(page.getByRole('textbox', { name: 'Organization' }))
		]);
		expect(field.x).toBeGreaterThan(at.x);
		expect(field.x + field.width).toBeLessThan(at.x + at.width);
		expect(field.height).toBeGreaterThan(at.height);

		await page.keyboard.press('Enter');
		await expect
			.poll(() => playground.read('people/ada-example.md'))
			.toContain(
				'Organization: Example Labs and a much longer name that runs well past the width of its column\n'
			);
		await expect(page.getByRole('grid', { name: 'Pages' })).toBeFocused();
	});
});
