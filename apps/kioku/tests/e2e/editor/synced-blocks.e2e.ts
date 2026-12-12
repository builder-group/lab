import type { Locator, Page } from '@playwright/test';
import {
	block,
	box,
	clickOnHover,
	editor,
	expect,
	linkedView,
	openPage,
	paste,
	settled,
	sidebar,
	test
} from '../test';

// A synced block in its own page, as Notion's import and Turn into write one
const ORIGINAL = ':::synced ^read-my-commitment\n\n> [!tip] Read my commitment\n\n:::\n';
const COPY = '![[Commitment#^read-my-commitment]]';

test.describe('synced blocks', () => {
	test('should show the original in every copy, open it from a copy and show its edits in the copy at once', async ({
		page,
		workspace
	}) => {
		await workspace.write('Commitment.md', `Kept here.\n\n${ORIGINAL}`);
		await workspace.write('Weekly.md', `${COPY}\n`);
		await openPage(page, workspace, 'Daily', `## Morning\n\n${COPY}\n`);
		const copy = block(page, 'embedded');
		await expect(copy).toContainText('Read my commitment');

		// A click in its text opens the original at the block in the side peek
		await copy.getByText('Read my commitment').click();
		const peek = page.getByRole('complementary', { name: 'Side peek' });
		await expect(peek.getByRole('textbox', { name: 'Page title' })).toHaveText('Commitment');
		const original = peek.locator('.kk-block[data-kind="synced"]');
		await expect(original).toHaveClass(/kioku-block-selected/);

		// Edited in its own page, the copy shows the edit
		await original.getByText('Read my commitment').click();
		await page.keyboard.press('End');
		await page.keyboard.type(' daily');
		await expect(copy).toContainText('Read my commitment daily');
		await expect
			.poll(() => workspace.read('Commitment.md'))
			.toBe(
				`Kept here.\n\n${ORIGINAL.replace('Read my commitment\n', 'Read my commitment daily\n')}`
			);
		// The copy's page holds only its line
		expect(await workspace.read('Daily.md')).toBe(`## Morning\n\n${COPY}\n`);
	});

	test('should keep a copy inside a copy as it is while its original changes around it', async ({
		page,
		workspace
	}) => {
		await workspace.write('Inner.md', ':::synced ^inner\n\nInner words\n\n:::\n');
		const outer = ':::synced ^outer\n\nOuter words\n\n![[Inner#^inner]]\n\n:::\n';
		await workspace.write('Outer.md', outer);
		await openPage(page, workspace, 'Daily', '![[Outer#^outer]]\n');
		const copy = block(page, 'embedded').first();
		const inner = copy.locator('.kioku-embed .kioku-embed .ProseMirror');
		await expect(inner).toContainText('Inner words');
		const shown = await inner.elementHandle();

		await workspace.write('Outer.md', outer.replace('Outer words', 'Outer words, changed'));
		await expect(copy).toContainText('Outer words, changed');
		// The inner copy's editor is the one it had, not made again
		expect(await shown?.evaluate((element) => element.isConnected)).toBe(true);
	});

	test('should write a view changed in a copy into the original’s fence', async ({
		page,
		workspace
	}) => {
		const synced = (view: string): string => `:::synced ^shelf\n\n${view}\n:::\n`;
		await workspace.write('Shelf.md', synced(linkedView('Books', 'reading-list')));
		await openPage(page, workspace, 'Home', '![[Shelf#^shelf]]\n');
		const shown = page.getByRole('region', { name: 'Reading list · Books' });
		await expect(shown.getByText('Piranesi')).toBeVisible();

		await clickOnHover(shown, shown.getByRole('button', { name: 'View settings' }));
		await page.getByRole('menuitem', { name: /^Layout/ }).click();
		await page.getByRole('radio', { name: 'List' }).click();
		await expect
			.poll(() => workspace.read('Shelf.md'))
			.toBe(synced(linkedView('Books', 'reading-list', 'type: list')));
		await expect(shown.getByRole('grid')).toHaveCount(0);
		expect(await workspace.read('Home.md')).toBe('![[Shelf#^shelf]]\n');
	});

	test('should give a database view first in a synced block its own handle, the synced block’s at its top', async ({
		page,
		workspace
	}) => {
		await openPage(
			page,
			workspace,
			'Shelf',
			`Above\n\n:::synced ^shelf\n\n${linkedView('Books', 'reading-list')}\n:::\n\nBelow\n`
		);
		const shown = page.getByRole('region', { name: 'Reading list · Books' });
		await expect(shown.getByText('Piranesi')).toBeVisible();

		// Over its title or its rows, the view's own menu
		const viewMenu = await blockMenu(page, shown.getByRole('heading').first());
		await expect(viewMenu.getByText('Database - Inline', { exact: true })).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(viewMenu).toBeHidden();

		// Over the synced block's top, above the view, the synced block's
		const synced = await box(block(page, 'synced'));
		await page.mouse.move(synced.x + 200, synced.y + 3);
		await page.getByRole('button', { name: 'Drag to move, click for block actions' }).click();
		const menu = page.getByRole('listbox', { name: 'Block actions' });
		await expect(menu.getByText('Synced block', { exact: true })).toBeVisible();
	});

	test('should unsync a copy into the original’s blocks, one step of ⌘Z and ⌘⇧Z in the editor', async ({
		page,
		workspace
	}) => {
		await workspace.write('Commitment.md', ORIGINAL);
		await openPage(page, workspace, 'Daily', `Morning\n\n${COPY}\n`);
		await expect(block(page, 'embedded')).toContainText('Read my commitment');

		const menu = await blockMenu(page, block(page, 'embedded'));
		await expect(menu.getByRole('option', { name: 'Copy and sync' })).toBeVisible();
		await menu.getByRole('option', { name: 'Unsync', exact: true }).click();
		await expect
			.poll(() => workspace.read('Daily.md'))
			.toBe('Morning\n\n> [!tip] Read my commitment\n');
		await expect(block(page, 'callout')).toContainText('Read my commitment');
		expect(await workspace.read('Commitment.md')).toBe(ORIGINAL);

		await page.keyboard.press('Meta+z');
		await expect.poll(() => workspace.read('Daily.md')).toBe(`Morning\n\n${COPY}\n`);
		await expect(block(page, 'embedded')).toContainText('Read my commitment');
		await page.keyboard.press('Meta+Shift+z');
		await expect
			.poll(() => workspace.read('Daily.md'))
			.toBe('Morning\n\n> [!tip] Read my commitment\n');
	});

	test('should ask before deleting an original other pages show, and unsync its copies, one step of ⌘Z and ⌘⇧Z in the editor', async ({
		page,
		workspace
	}) => {
		await workspace.write('Daily.md', `Morning\n\n${COPY}\n`);
		await openPage(page, workspace, 'Commitment', `Kept here.\n\n${ORIGINAL}`);
		const original = block(page, 'synced');
		await expect(original).toContainText('Read my commitment');

		const menu = await syncedMenu(page);
		await expect(menu.getByText('Synced block', { exact: true })).toBeVisible();
		await menu.getByRole('option', { name: 'Delete', exact: true }).click();
		const ask = page.getByRole('alertdialog', { name: 'Delete original?' });
		await expect(ask).toContainText('These blocks are synced in 1 other page.');
		await ask.getByRole('button', { name: 'Delete and unsync copies' }).click();
		// Rust writes the original's page before the copies'
		await expect.poll(() => workspace.read('Commitment.md')).toBe('Kept here.\n');
		await expect
			.poll(() => workspace.read('Daily.md'))
			.toBe('Morning\n\n> [!tip] Read my commitment\n');
		await expect(block(page, 'synced')).toHaveCount(0);

		// Both pages come back from the editor's ⌘Z, and go again with ⌘⇧Z
		await page.keyboard.press('Meta+z');
		await expect.poll(() => workspace.read('Commitment.md')).toBe(`Kept here.\n\n${ORIGINAL}`);
		await expect.poll(() => workspace.read('Daily.md')).toBe(`Morning\n\n${COPY}\n`);
		await page.keyboard.press('Meta+Shift+z');
		await expect.poll(() => workspace.read('Commitment.md')).toBe('Kept here.\n');
		await expect
			.poll(() => workspace.read('Daily.md'))
			.toBe('Morning\n\n> [!tip] Read my commitment\n');
	});

	test('should turn blocks into a synced block, one step of ⌘Z and ⌘⇧Z, and paste a copy that stays synced', async ({
		page,
		workspace
	}) => {
		await page.addInitScript(recordCopies);
		await workspace.write('Weekly.md', 'Plans:\n');
		await openPage(page, workspace, 'Notes', 'Call the garage\n\nBook the ferry\n');

		const menu = await blockMenu(page, editor(page).getByText('Call the garage'));
		await menu.getByRole('option', { name: 'Turn into' }).click();
		await page
			.getByRole('listbox', { name: 'Turn into' })
			.getByRole('option', { name: 'Synced block' })
			.click();
		const synced = ':::synced ^call-the-garage\n\nCall the garage\n\n:::\n\nBook the ferry\n';
		await expect.poll(() => workspace.read('Notes.md')).toBe(synced);
		await expect(block(page, 'synced')).toContainText('Call the garage');
		await page.keyboard.press('Meta+z');
		await expect.poll(() => workspace.read('Notes.md')).toBe('Call the garage\n\nBook the ferry\n');
		await expect(block(page, 'synced')).toHaveCount(0);
		await page.keyboard.press('Meta+Shift+z');
		await expect.poll(() => workspace.read('Notes.md')).toBe(synced);
		await expect(block(page, 'synced')).toContainText('Call the garage');

		const syncedRows = await syncedMenu(page);
		await expect(syncedRows.getByText('Synced block', { exact: true })).toBeVisible();
		await syncedRows.getByRole('option', { name: 'Copy and sync' }).click();
		await expect.poll(() => copied(page)).toEqual(['![[Notes#^call-the-garage]]']);

		await sidebar(page).getByRole('treeitem', { name: 'Weekly', exact: true }).click();
		await editor(page).getByText('Plans:').click();
		await page.keyboard.press('End');
		await page.keyboard.press('Enter');
		await paste(editor(page), { 'text/plain': '![[Notes#^call-the-garage]]' });
		await expect(block(page, 'embedded')).toContainText('Call the garage');
		await expect
			.poll(() => workspace.read('Weekly.md'))
			.toBe('Plans:\n\n![[Notes#^call-the-garage]]\n');
	});

	test('should make a synced block from the / menu, written with its anchor, and type into it at once', async ({
		page,
		workspace
	}) => {
		const code = '```js\nconst steps = 1;\n```\n';
		await openPage(page, workspace, 'Notes', `Intro\n\n${code}`);
		await editor(page).getByText('Intro').click();
		await page.keyboard.press('End');
		await page.keyboard.press('Enter');
		await page.keyboard.type('/synced');
		await page.keyboard.press('Enter');
		// Typed at once and key by key, so keys land before, while and after its anchor is written: it keeps them all,
		// and the anchor, which Rust names from what the block holds when it writes it
		await page.keyboard.type('Water the plants', { delay: 25 });
		await expect(block(page, 'synced')).toContainText('Water the plants');
		// Its anchor's id as `^id`, so a missing anchor still fails
		const file = async (): Promise<string> =>
			(await workspace.read('Notes.md')).replace(/^(:::synced) \^[a-z0-9-]+$/m, '$1 ^id');
		const written = `Intro\n\n:::synced ^id\n\nWater the plants\n\n:::\n\n${code}`;
		await expect.poll(file).toBe(written);
		await settled(page);
		expect(await file()).toBe(written);
	});

	for (const [where, text, line, keys, after] of [
		[
			'after leaving a quote',
			'> A quote to keep\n\n> The next quote\n',
			'A quote to keep',
			['Enter', 'Enter'],
			'> The next quote\n'
		],
		[
			'after leaving a quote, just before a code block',
			'> A quote, set apart\n\n```js\nconst steps = 1;\n```\n',
			'A quote, set apart',
			['Enter', 'Enter'],
			'```js\nconst steps = 1;\n```\n'
		]
	] as const) {
		test(`should put the caret in a synced block made from the / menu ${where}, also once its anchor is written`, async ({
			page,
			workspace
		}) => {
			await openPage(page, workspace, 'Notes', text);
			await editor(page).getByText(line).click();
			await page.keyboard.press('End');
			for (const key of keys) {
				await page.keyboard.press(key);
			}
			await page.keyboard.type('/synced');
			await page.keyboard.press('Enter');
			// The anchor is written while the block is still empty, before the first key, as a pause after Enter gives
			await expect.poll(() => workspace.read('Notes.md')).toMatch(/^:::synced \^[a-z0-9-]+$/m);
			await settled(page);
			await page.keyboard.type('Water the beds');
			await expect(block(page, 'synced')).toContainText('Water the beds');
			// The empty line before it stays, in the page and in the file
			await expect(editor(page).locator(':scope > .kk-block[data-kind="text"]')).toHaveCount(1);
			const file = async (): Promise<string> =>
				(await workspace.read('Notes.md')).replace(/^(:::synced) \^[a-z0-9-]+$/m, '$1 ^id');
			await expect
				.poll(file)
				.toBe(
					`${text.slice(0, text.length - after.length)}\n:::synced ^id\n\nWater the beds\n\n:::\n\n${after}`
				);
		});
	}

	test('should say why a copy shows nothing', async ({ page, workspace }) => {
		await workspace.write('Wiring.md', 'Fuses\n');
		await openPage(
			page,
			workspace,
			'Loop',
			'![[Loop]]\n\n![[Wiring#^gone]]\n\n![[Nowhere#^fuses]]\n'
		);
		const copies = block(page, 'embedded');
		await expect(copies.nth(0)).toHaveText("A synced block can't show itself");
		await expect(copies.nth(1)).toHaveText('The original block was deleted');
		await expect(copies.nth(2)).toHaveText("There's no page “Nowhere”");
	});

	test('should show a synced block’s frame and label while the caret is in it or it is selected, never on hover', async ({
		page,
		workspace
	}) => {
		await workspace.write('Commitment.md', `Kept here.\n\n${ORIGINAL}`);
		await openPage(page, workspace, 'Daily', `Morning\n\n${COPY}\n`);
		const copy = block(page, 'embedded');
		await expect(copy).toContainText('Read my commitment');
		const copyLabel = copy.getByRole('button', { name: 'Synced to 1 other page' });

		// Matches Notion: a hovered copy shows only the gutter's handle; selected, its frame and label
		await copy.hover();
		await settled(page);
		expect(await shows(copyLabel)).toBe(false);
		await expect(copy).toHaveCSS('outline-color', TRANSPARENT);
		await page.getByText('Morning').click();
		await page.keyboard.press('Escape');
		await page.keyboard.press('ArrowDown');
		await expect(copy).toHaveClass(/kioku-block-selected/);
		await expect.poll(() => shows(copyLabel)).toBe(true);
		await expect(copy).not.toHaveCSS('outline-color', TRANSPARENT);

		// The original shows them while the caret is in it, and while it or a block in it is selected
		await sidebar(page).getByRole('treeitem', { name: 'Commitment', exact: true }).click();
		const original = block(page, 'synced');
		const label = original.getByRole('button', { name: 'Editing original' });
		await expect(original).toContainText('Read my commitment');
		await original.hover();
		await settled(page);
		expect(await shows(label)).toBe(false);
		await expect(original).toHaveCSS('outline-color', TRANSPARENT);
		await original.getByText('Read my commitment').click();
		await expect.poll(() => shows(label)).toBe(true);
		await expect(original).not.toHaveCSS('outline-color', TRANSPARENT);
		await page.getByText('Kept here.').click();
		await expect.poll(() => shows(label)).toBe(false);
		await original.getByText('Read my commitment').click();
		await page.keyboard.press('Escape');
		await expect(block(page, 'callout')).toHaveClass(/kioku-block-selected/);
		await expect.poll(() => shows(label)).toBe(true);
	});

	test('should show no frame and no bar over a synced block or its copy while several blocks are selected, as Notion does', async ({
		page,
		workspace
	}) => {
		await openPage(page, workspace, 'Commitment', `${ORIGINAL}\n${COPY}\n`);
		// The first, as its copy shows it once more
		const original = block(page, 'synced').first();
		const copy = block(page, 'embedded');
		await expect(copy).toContainText('Read my commitment');
		const bars = page.getByRole('toolbar', { name: 'Synced block' });
		await original.getByText('Read my commitment').click();
		await expect.poll(() => shows(bars.first())).toBe(true);

		// The text's blocks, then the page's, both synced ones
		await page.keyboard.press('Meta+a');
		await page.keyboard.press('Meta+a');
		await expect(original).toHaveClass(/kioku-block-selected/);
		await expect(copy).toHaveClass(/kioku-block-selected/);
		for (const [at, one] of [original, copy].entries()) {
			await expect.poll(() => shows(bars.nth(at))).toBe(false);
			await expect(one).toHaveCSS('outline-color', TRANSPARENT);
		}
	});

	test('should offer Unsync first in a synced block’s menu, opened from its first line’s handle, as Notion does', async ({
		page,
		workspace
	}) => {
		await openPage(page, workspace, 'Commitment', `${ORIGINAL}\n${COPY}\n`);
		await expect(block(page, 'embedded')).toContainText('Read my commitment');

		for (const [kind, unsync] of [
			['synced', 'Unsync all'],
			['embedded', 'Unsync']
		] as const) {
			const menu = await blockMenu(page, block(page, kind).getByText('Read my commitment').first());
			await expect(menu.getByText('Synced block', { exact: true })).toBeVisible();
			await expect(menu.getByRole('option').first()).toHaveText(unsync);
			await page.keyboard.press('Escape');
			await expect(menu).toBeHidden();
		}
	});

	test('should end the bar over a selected synced block and its copy in Copy and sync and the block menu’s ⋯, as Notion’s', async ({
		page,
		workspace
	}) => {
		await workspace.write('Commitment.md', `Kept here.\n\n${ORIGINAL}`);
		await openPage(page, workspace, 'Daily', `Morning\n\n${COPY}\n`);
		const copy = block(page, 'embedded');
		await expect(copy).toContainText('Read my commitment');
		await page.getByText('Morning').click();
		await page.keyboard.press('Escape');
		await page.keyboard.press('ArrowDown');
		const ofCopy = copy.getByRole('toolbar', { name: 'Synced block' }).getByRole('button');
		await expect(ofCopy).toHaveText(['Synced to 1 other page', '', '']);
		await expect.poll(() => shows(ofCopy.last())).toBe(true);

		await sidebar(page).getByRole('treeitem', { name: 'Commitment', exact: true }).click();
		const bar = block(page, 'synced').getByRole('toolbar', { name: 'Synced block' });
		await block(page, 'synced').getByText('Read my commitment').click();
		const copySynced = bar.getByRole('button', { name: 'Copy and sync' });
		await expect.poll(() => shows(copySynced)).toBe(true);
		await copySynced.click();
		await expect(page.getByText(/Copied .*synced block/)).toBeVisible();
		await bar.getByRole('button', { name: 'More actions' }).click();
		await expect(page.getByRole('option', { name: 'Unsync all' })).toBeVisible();
	});

	test('should list the pages a synced block shows in from its label and open them', async ({
		page,
		workspace
	}) => {
		await workspace.write('Commitment.md', `Kept here.\n\n${ORIGINAL}`);
		await workspace.write('Weekly.md', `${COPY}\n`);
		await openPage(page, workspace, 'Daily', `## Morning\n\n${COPY}\n`);
		const copy = block(page, 'embedded');
		await expect(copy).toContainText('Read my commitment');

		// The copy selected from the keys shows its label, which stays while the pointer goes up to it
		await page.getByText('Morning').click();
		await page.keyboard.press('Escape');
		await page.keyboard.press('ArrowDown');
		const label = copy.getByRole('button', { name: 'Synced to 2 other pages' });
		await expect.poll(() => shows(label)).toBe(true);
		const target = await box(label);
		await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 8 });
		await page.mouse.down();
		await page.mouse.up();
		const menu = page.getByRole('menu');
		// Matches Notion: the original first, then the other pages showing it, each opening as a whole row
		await expect(menu.getByRole('group', { name: 'Original' })).toContainText('Commitment');
		await menu
			.getByRole('group', { name: 'Shown in 1 page' })
			.getByRole('menuitem', { name: 'Weekly' })
			.click();
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveText('Weekly');

		// The original's label lists the pages showing it the same way
		await sidebar(page).getByRole('treeitem', { name: 'Commitment', exact: true }).click();
		const original = block(page, 'synced');
		await original.getByText('Read my commitment').click();
		const originalLabel = original.getByRole('button', { name: 'Editing original' });
		await expect.poll(() => shows(originalLabel)).toBe(true);
		await originalLabel.click();
		await page
			.getByRole('menu')
			.getByRole('group', { name: 'Shown in 2 pages' })
			.getByRole('menuitem', { name: 'Daily' })
			.click();
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveText('Daily');
	});
});

test.describe('block links', () => {
	test('should copy a link to a block, which opens the page at the block', async ({
		page,
		workspace
	}) => {
		await page.addInitScript(recordCopies);
		await workspace.write('Plans.md', 'Next:\n');
		await openPage(
			page,
			workspace,
			'Wiring',
			'Intro\n\nThe fuse list is behind the seat.\n\nOutro\n'
		);
		const menu = await blockMenu(page, editor(page).getByText('The fuse list is behind the seat.'));
		// Matches Notion: after Turn into and Color
		await expect(menu.getByRole('option')).toHaveText([
			'Turn into',
			'Color',
			'Copy link to block',
			/^Copy as Markdown/,
			/^Duplicate/,
			/^Move to/,
			/^Move up/,
			/^Move down/,
			/^Delete/
		]);
		await menu.getByRole('option', { name: 'Copy link to block' }).click();
		await expect
			.poll(() => workspace.read('Wiring.md'))
			.toBe('Intro\n\nThe fuse list is behind the seat. ^the-fuse-list\n\nOutro\n');
		await expect.poll(() => copied(page)).toEqual(['[[Wiring#^the-fuse-list]]']);

		await sidebar(page).getByRole('treeitem', { name: 'Plans', exact: true }).click();
		await editor(page).getByText('Next:').click();
		await page.keyboard.press('End');
		await page.keyboard.type(' ');
		await paste(editor(page), { 'text/plain': '[[Wiring#^the-fuse-list]]' });
		await expect.poll(() => workspace.read('Plans.md')).toBe('Next: [[Wiring#^the-fuse-list]]\n');

		await editor(page).locator('a[data-type="wikilink"]').click();
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveText('Wiring');
		await expect(
			editor(page).locator('.kk-block', { hasText: 'The fuse list is behind the seat.' })
		).toHaveClass(/kioku-block-selected/);
	});

	test('should move a block with its anchor, so links to it follow', async ({
		page,
		workspace
	}) => {
		await workspace.write('Van.md', 'Parts\n');
		await workspace.write('Links.md', 'See [[Wiring#^fuses]].\n');
		await openPage(page, workspace, 'Wiring', 'Intro\n\nThe fuse list. ^fuses\n');
		const menu = await blockMenu(page, editor(page).getByText('The fuse list.'));
		await menu.getByRole('option', { name: 'Move to…' }).click();
		await page.getByRole('option', { name: 'Van' }).click();
		await expect.poll(() => workspace.read('Van.md')).toBe('Parts\n\nThe fuse list. ^fuses\n');
		await expect.poll(() => workspace.read('Wiring.md')).toBe('Intro\n');
		await expect.poll(() => workspace.read('Links.md')).toBe('See [[Van#^fuses]].\n');

		await sidebar(page).getByRole('treeitem', { name: 'Links', exact: true }).click();
		await editor(page).locator('a[data-type="wikilink"]').click();
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveText('Van');
		await expect(editor(page).locator('.kk-block', { hasText: 'The fuse list.' })).toHaveClass(
			/kioku-block-selected/
		);
	});

	test('should move several runs of selected blocks with their anchors, one step of ⌘Z and ⌘⇧Z', async ({
		page,
		workspace
	}) => {
		const wiring = 'The fuse list. ^fuses\n\nIntro\n\nRelays ^relays\n';
		const moved = 'Parts\n\nThe fuse list. ^fuses\n\nRelays ^relays\n';
		await workspace.write('Van.md', 'Parts\n');
		await workspace.write('Links.md', 'See [[Wiring#^relays]].\n');
		await openPage(page, workspace, 'Wiring', wiring);
		await editor(page).getByText('The fuse list.').click();
		await page.keyboard.press('Escape');
		await editor(page)
			.getByText('Relays', { exact: true })
			.click({ modifiers: ['Meta', 'Shift'] });
		await expect(editor(page).locator('.kioku-block-selected')).toHaveCount(2);
		await page.keyboard.press('Meta+Shift+p');
		await page.keyboard.type('Van');
		await page.getByRole('option', { name: 'Van' }).click();
		await expect.poll(() => workspace.read('Van.md')).toBe(moved);
		await expect.poll(() => workspace.read('Wiring.md')).toBe('Intro\n');
		// One op, whose pages are written one after another
		await expect.poll(() => workspace.read('Links.md')).toBe('See [[Van#^relays]].\n');
		// ⌘Z once the page shows the move
		await expect(editor(page).getByText('Relays', { exact: true })).toHaveCount(0);

		await page.keyboard.press('Meta+z');
		await expect.poll(() => workspace.read('Wiring.md')).toBe(wiring);
		await expect.poll(() => workspace.read('Van.md')).toBe('Parts\n');
		await expect.poll(() => workspace.read('Links.md')).toBe('See [[Wiring#^relays]].\n');
		await page.keyboard.press('Meta+Shift+z');
		await expect.poll(() => workspace.read('Wiring.md')).toBe('Intro\n');
		await expect.poll(() => workspace.read('Van.md')).toBe(moved);
		await expect.poll(() => workspace.read('Links.md')).toBe('See [[Van#^relays]].\n');
	});
});

/** Opens the block menu of the block holding `target` from its handle */
async function blockMenu(page: Page, target: Locator): Promise<Locator> {
	await clickOnHover(
		target,
		page.getByRole('button', { name: 'Drag to move, click for block actions' })
	);
	const menu = page.getByRole('listbox', { name: 'Block actions' });
	await expect(menu).toBeVisible();
	return menu;
}

/** Opens the block menu of the page's synced block, from its first line's handle */
function syncedMenu(page: Page): Promise<Locator> {
	return blockMenu(page, block(page, 'synced').locator('.kk-block').first());
}

const TRANSPARENT = 'rgba(0, 0, 0, 0)';

/** Whether a part shows: a synced block's label fades out rather than leaving, so its opacity and its parents' */
function shows(part: Locator): Promise<boolean> {
	return part.evaluate((element) => {
		for (let at: Element | null = element; at != null; at = at.parentElement) {
			if (Number(getComputedStyle(at).opacity) < 1) {
				return false;
			}
		}
		return true;
	});
}

// Records what the page copies, since WebKit's clipboard can't be read in tests
function recordCopies(): void {
	const copies: string[] = [];
	Object.assign(window, { copies });
	Object.defineProperty(navigator, 'clipboard', {
		value: { writeText: (text: string) => Promise.resolve(void copies.push(text)) }
	});
}

function copied(page: Page): Promise<string[]> {
	return page.evaluate(() => (window as unknown as { copies: string[] }).copies);
}
