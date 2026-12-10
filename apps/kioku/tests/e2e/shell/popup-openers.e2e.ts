import type { Locator, Page } from '@playwright/test';
import {
	block,
	box,
	cell,
	editor,
	expect,
	openDatabase,
	openPage,
	openRow,
	rowHandle,
	settled,
	sidebar,
	tabPane,
	test,
	type TWorkspace
} from '../test';

/*
 * A press on a button that opened a popup closes it, as Notion's do, for every button that opens one. Each test opens
 * one place, presses every button there that says it opens a popup (`aria-haspopup`), so a new one is held to it
 * without being listed, and then the ones listed here, which open a popup another part of the page draws.
 */

// How long the button is held, in ms: a tap on a trackpad, and a slow click, which a popup closing on the press's start
// would open again
const HOLDS = [0, 400];

const POPUPS =
	':is([data-slot="popover"], [data-slot="menu"], [data-slot="select-popup"], [data-slot="picker"]):visible';

// Every block and mark with a button that opens a popup
const EVERY_OPENER = `---
title: Openers
icon: 🌿
---
Some maths, $x^2$, a date, @2025-03-14, and a link, [[Twin]].

> [!note] A callout

![A leaf](field-notes/leaf.svg "Its caption")

[Trail map.pdf](field-notes/Trail%20map.pdf)

![]()

\`\`\`js
const steps = 3;
\`\`\`

\`\`\`mermaid
flowchart LR
  a --> b
\`\`\`

$$
E = mc^2
$$

| Bird | Seen |
| --- | --- |
| Heron | 2 |

:::synced ^kept

Synced text.

:::

\`\`\`kioku-view
database: Reading list
view: Table
\`\`\`
`;

test.describe('popup openers', () => {
	test.beforeEach(() => {
		// Each button pressed four times
		test.setTimeout(240_000);
	});

	test('should close a popup from a second press on the button that opened it, each on a database’s page', async ({
		page,
		visual
	}) => {
		await visual.open(page);
		await openDatabase(page, 'Reading list');
		await pressEach(tabPane(page));
		for (const name of ['Filter', 'Sort']) {
			await pressTwice(page, name, () => page.getByRole('button', { name, exact: true }));
		}
		await pressTwice(page, "a column's header", () =>
			page.getByRole('columnheader', { name: 'Status' })
		);
		await pressTwice(page, "a row's handle", () => rowHandle(page, 'Piranesi'));
		// The picker shows over its cell's lower edge, so the press is on what of the cell stays in view
		await (await cell(page, 'Piranesi', 'Status')).click();
		const options = page.locator(POPUPS);
		await options.getByRole('option', { name: 'Done' }).hover();
		await pressTwice(page, "an option's ⋯", () =>
			options.getByRole('option', { name: 'Done' }).getByRole('button')
		);
		await pressTwice(page, 'Edit property', () =>
			options.getByRole('button', { name: 'Edit property' })
		);
	});

	test('should close a popup from a second press on the button that opened it, each in a board and a gallery', async ({
		page,
		visual
	}) => {
		await visual.open(page);
		await openDatabase(page, 'Reading list');
		for (const [layout, list] of [
			['Board', 'Board'],
			['Gallery', 'Pages']
		] as const) {
			await page.getByRole('button', { name: layout, exact: true }).click();
			const cards = page.getByRole('list', { name: list }).first();
			await expect(cards).toBeVisible();
			await pressEach(cards);
			const card = page.locator('[data-row-path]', { hasText: 'Piranesi' });
			await pressTwice(page, `a card's ⋯ in the ${layout.toLowerCase()}`, async () => {
				await card.hover();
				return card.getByRole('button', { name: 'More' });
			});
		}
	});

	test('should close a popup from a second press on the button that opened it, each of a page’s blocks and marks', async ({
		page,
		visual
	}) => {
		await openEveryOpener(page, visual);
		await pressEach(tabPane(page));

		const text = editor(page);
		for (const [name, kind] of [
			["an image's ⋯", 'image'],
			["a file's ⋯", 'file'],
			["code's ⋯", 'code'],
			["a diagram's ⋯", 'mermaid']
		] as const) {
			await pressTwice(page, name, async () => {
				await block(page, kind).first().hover();
				return block(page, kind).first().getByRole('button', { name: 'More actions' });
			});
		}
		const synced = block(page, 'synced');
		await synced.getByText('Synced text.').click();
		await pressTwice(page, "a synced block's ⋯", () =>
			synced.getByRole('button', { name: 'More actions' })
		);
		await pressTwice(page, "a block's handle", async () => {
			await text.getByText('Some maths').hover();
			return page.getByRole('button', { name: 'Drag to move, click for block actions' });
		});
		await pressTwice(page, 'a block to fill in', () =>
			text.getByRole('button', { name: 'Add an image' })
		);
		await pressTwice(page, 'a date', () => text.getByRole('button', { name: /^Date / }));
		await pressTwice(page, 'inline math', () => text.locator('.kioku-math-inline-view'));
		await pressTwice(page, 'a link to one of two pages', () => text.locator('a[data-ambiguous]'));
		const view = block(page, 'view');
		for (const name of ['Filter', 'Sort']) {
			await pressTwice(page, `${name} of a view in a page`, async () => {
				await view.hover();
				return view.getByRole('button', { name, exact: true });
			});
		}
		await pressTwice(page, "a table's row handle", async () => {
			await text.getByRole('cell', { name: 'Heron' }).hover();
			return page.getByRole('button', { name: 'Row actions' });
		});
		await pressTwice(page, "a table's column handle", async () => {
			await text.getByRole('cell', { name: 'Heron' }).hover();
			return page.getByRole('button', { name: 'Column actions' });
		});
	});

	test('should close a popup from a second press on the button that opened it, each on a row’s page', async ({
		page,
		visual
	}) => {
		await visual.open(page);
		await openDatabase(page, 'Reading list');
		await openRow(page, 'Piranesi');
		await settled(page);
		await pressEach(page.getByRole('complementary', { name: 'Side peek' }));
	});

	test('should close a popup from a second press on the button that opened it, each in the sidebar, Settings and Versions', async ({
		page,
		visual
	}) => {
		await visual.open(page);
		const item = sidebar(page).getByRole('treeitem', { name: 'Field notes' });
		await item.click();
		await pressTwice(page, "a page's ⋯ in the sidebar", async () => {
			await item.hover();
			return item.getByRole('button', { name: 'More' });
		});
		await pressEach(sidebar(page));
		await page.keyboard.press('Meta+,');
		await settled(page);
		await pressEach(page.locator('body'));
		await page.keyboard.press('Meta+Shift+g');
		await settled(page);
		await pressEach(page.locator('body'));
	});
});

/**
 * Presses every button in reach in `within` that says it opens a popup, see `pressTwice`, but a pop-up, whose list
 * opens over it as a Mac's does: a press held picks the row under the pointer, and a second press is one on that row
 */
async function pressEach(within: Locator): Promise<void> {
	const buttons = within.locator(
		':is(button, [role="button"], [role="combobox"])[aria-haspopup]:not([disabled]):not([data-kind="popup"]):visible'
	);
	// Some come and go under the pointer, such as a block's
	for (let at = 0; at < (await buttons.count()); at += 1) {
		const button = buttons.nth(at);
		// Not one out of reach, such as under a side peek
		if (!(await button.evaluate(isOnTop))) {
			continue;
		}
		const name = await button.evaluate(
			(element) => element.getAttribute('aria-label') ?? element.textContent ?? ''
		);
		await pressTwice(within.page(), name, () => button);
	}
}

/** Whether a press on the middle of `element` reaches it, once it is scrolled into view */
function isOnTop(element: Element): boolean {
	element.scrollIntoView({ block: 'nearest' });
	const { x, y, width, height } = element.getBoundingClientRect();
	return element.contains(document.elementFromPoint(x + width / 2, y + height / 2));
}

/**
 * Presses a button twice, tapped and held: the first press opens its popup, the second closes it, nothing opens again
 * after it, and the button shows no longer pressed. `find` shows the button, such as by hovering its block; each press
 * goes to where it is by then, with the pointer alone, as a person's does.
 */
async function pressTwice(
	page: Page,
	name: string,
	find: () => Locator | Promise<Locator>
): Promise<void> {
	const popups = page.locator(POPUPS);
	const open = await popups.count();
	for (const delay of HOLDS) {
		const button = await find();
		await button.scrollIntoViewIfNeeded();
		const press = async (): Promise<void> => {
			const { x, y, width, height } = await box(button);
			await page.mouse.move(x + width / 2, y + height / 2);
			await page.mouse.click(x + width / 2, y + height / 2, { delay });
		};
		await press();
		await expect(popups, `${name} opens, held ${delay}ms`).toHaveCount(open + 1);
		await press();
		await expect(popups, `${name} closes, held ${delay}ms`).toHaveCount(open);
		await settled(page, 200);
		await expect(popups, `${name} stays closed, held ${delay}ms`).toHaveCount(open);
		await expect(button, `${name} no longer pressed`).not.toHaveAttribute('data-popup-open');
	}
}

/** Opens a page with one of each button a page's text can have that opens a popup */
async function openEveryOpener(page: Page, workspace: TWorkspace): Promise<void> {
	await workspace.write('A/Twin.md', 'One.\n');
	await workspace.write('B/Twin.md', 'Two.\n');
	await openPage(page, workspace, 'Openers', EVERY_OPENER, 'openers.md');
	// A diagram draws as it comes into view, which would move a block under it away from the first press on it
	const diagram = block(page, 'mermaid');
	await diagram.scrollIntoViewIfNeeded();
	await expect(diagram.locator('.kioku-mermaid-diagram svg')).toBeVisible({ timeout: 15_000 });
	await settled(page);
}
