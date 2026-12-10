import type { Locator, Page } from '@playwright/test';
import {
	box,
	clickOnHover,
	editor,
	expect,
	openPage,
	pointAt,
	sidebar,
	tableRow,
	test,
	type TWorkspace
} from '../test';

/**
 * The one rule for choices that lead to more choices, see docs/components.md's nested choices: a floating menu's
 * submenu opens beside it, a panel drills in under its `← Title ×` header, a `⌄` choice drops down under its control,
 * an item's own menu is a popover at the item, and a chip's × sits inside it
 */
test.describe('nested choices', () => {
	// Wide enough for every view's tab of the playground's Property types
	test.use({ viewport: { width: 1600, height: 1000 } });

	test('should open a floating menu’s submenu beside it on hover or →, close it with ←, Escape or another row, and flip it where there is no room', async ({
		page,
		playground
	}) => {
		await openFiltered(page, playground);
		const menu = page
			.getByRole('dialog')
			.filter({ has: page.getByRole('textbox', { name: 'Property name' }) });
		await header(page, 'Tags').click();

		// One focus mark at a time: ↓ takes the keys from the name into the rows, and the name's ring goes with them;
		// ↑ brings both back
		const name = page.getByRole('textbox', { name: 'Property name' });
		await expect(name).toBeFocused();
		await expect(name).toHaveCSS('outline-style', 'solid');
		await page.keyboard.press('ArrowDown');
		await expect(page.getByRole('button', { name: 'Edit property' })).toBeFocused();
		await expect(name).toHaveCSS('outline-style', 'none');
		await page.keyboard.press('ArrowUp');
		await expect(name).toBeFocused();
		await expect(name).toHaveCSS('outline-style', 'solid');

		// A hover opens Edit property beside the menu, which stays, and the keys stay in the name
		await page.getByRole('button', { name: 'Edit property' }).hover();
		const edit = page.getByRole('dialog', { name: 'Edit property' });
		await expect(edit).toBeVisible();
		await expect(menu).toBeVisible();
		await expect(page.getByRole('textbox', { name: 'Property name' })).toBeFocused();
		expect((await box(edit)).x).toBeGreaterThanOrEqual(right(await box(menu)));

		// Resting on a row without a submenu closes it
		await page.getByRole('button', { name: 'Hide', exact: true }).hover();
		await expect(edit).toBeHidden();

		// → opens a submenu with the keys in it, ← closes it back to its row, Escape closes it and keeps the menu
		const changeType = page.getByRole('button', { name: /^Change type/ });
		const types = page.getByRole('dialog', { name: 'Change type' });
		await changeType.focus();
		await page.keyboard.press('ArrowRight');
		await expect(types).toBeVisible();
		await expect.poll(() => types.evaluate((el) => el.contains(document.activeElement))).toBe(true);
		await page.keyboard.press('ArrowLeft');
		await expect(types).toBeHidden();
		await expect(changeType).toBeFocused();
		await page.keyboard.press('ArrowRight');
		await expect(types).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(types).toBeHidden();
		await expect(menu).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(menu).toBeHidden();

		// Where the window has no room on the menu's right, the submenu opens on its left
		await header(page, 'Tags').click();
		const wide = await box(menu);
		await page.keyboard.press('Escape');
		await page.setViewportSize({ width: Math.ceil(right(wide) + 120), height: 1000 });
		await header(page, 'Tags').click();
		const narrow = await box(menu);
		expect(narrow.x).toBeGreaterThan(320);
		// eslint-disable-next-line e2e/hover-then-click -- a row of the menu, which shows without a hover
		await page.getByRole('button', { name: 'Edit property' }).click();
		await expect(edit).toBeVisible();
		expect(right(await box(edit))).toBeLessThanOrEqual(narrow.x + 1);
	});

	test('should close one level per Escape, a submenu opened by a hover first, then its menu, as Notion’s', async ({
		page,
		playground
	}) => {
		// A popover's: Edit property opened by a hover, with the keys still in the property's name
		await openFiltered(page, playground);
		const menu = page
			.getByRole('dialog')
			.filter({ has: page.getByRole('textbox', { name: 'Property name' }) });
		await header(page, 'Tags').click();
		const edit = page.getByRole('dialog', { name: 'Edit property' });
		await pointAt(page.getByRole('button', { name: 'Edit property' }));
		await expect(edit).toBeVisible();
		await pointAt(edit.getByRole('textbox').first());
		await page.keyboard.press('Escape');
		await expect(edit).toBeHidden();
		await expect(stillOpen(menu)).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(menu).toBeHidden();

		// A list's: the block menu's Turn into opened by a hover, with the keys in the menu's search
		await openPage(page, playground, 'Levels', 'One\n');
		await clickOnHover(
			editor(page).getByText('One'),
			page.getByRole('button', { name: 'Drag to move, click for block actions' })
		);
		const actions = page.getByRole('listbox', { name: 'Block actions' });
		const turn = page.getByRole('listbox', { name: 'Turn into' });
		await pointAt(actions.getByRole('option', { name: 'Turn into' }));
		await expect(turn).toBeVisible();
		// The pointer resting on one of its rows, as a person's does on the way to a pick
		await glide(
			page,
			middle(await box(actions.getByRole('option', { name: 'Turn into' }))),
			middle(await box(turn.getByRole('option', { name: 'Heading 1', exact: true })))
		);
		await pointAt(turn.getByRole('option', { name: 'Heading 1', exact: true }));
		await page.keyboard.press('Escape');
		await expect(turn).toBeHidden();
		await expect(stillOpen(actions)).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(actions).toBeHidden();

		// A menu's: a template's ⋯ menu, from the templates' menu, with Repeat's submenu opened by a hover
		await sidebar(page).getByRole('treeitem', { name: 'Daily', exact: true }).first().click();
		await page.getByRole('button', { name: 'Choose a template' }).click();
		const templates = page.getByRole('menu').filter({ hasText: 'Templates for Daily' });
		await clickOnHover(
			templates.getByRole('menuitem', { name: /^Today/ }),
			templates.getByRole('menuitem', { name: 'More for Today' })
		);
		const more = page
			.getByRole('menu')
			.filter({ has: page.getByRole('menuitem', { name: 'Duplicate', exact: true }) });
		await pointAt(more.getByRole('menuitem', { name: /^Duplicate every…/ }));
		const periods = page
			.getByRole('menu')
			.filter({ has: page.getByRole('menuitemradio', { name: 'Week' }) });
		await expect(periods).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(periods).toBeHidden();
		await expect(stillOpen(more)).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(more).toBeHidden();
		await expect(stillOpen(templates)).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(templates).toBeHidden();
	});

	test('should keep a submenu open while the pointer crosses other rows on its diagonal there, as Notion’s', async ({
		page,
		playground
	}) => {
		// A popover's: Edit property's submenu stays while the pointer crosses Change type below it
		await openFiltered(page, playground);
		await header(page, 'Tags').click();
		const editRow = page.getByRole('button', { name: 'Edit property' });
		const edit = page.getByRole('dialog', { name: 'Edit property' });
		await editRow.hover();
		await expect(edit).toBeVisible();
		await aimAcross(page, editRow, page.getByRole('button', { name: /^Change type/ }), edit);
		await expect(page.getByRole('dialog', { name: 'Change type' })).toBeHidden();
		await expect(edit).toBeVisible();
		await page.keyboard.press('Escape');
		await page.keyboard.press('Escape');

		// A list's: Turn into's blocks stay while the pointer crosses the two rows below it, Color and Copy link to block
		await openPage(page, playground, 'Aim', 'One\n');
		await clickOnHover(
			editor(page).getByText('One'),
			page.getByRole('button', { name: 'Drag to move, click for block actions' })
		);
		const actions = page.getByRole('listbox', { name: 'Block actions' });
		const turnRow = actions.getByRole('option', { name: 'Turn into' });
		const turn = page.getByRole('listbox', { name: 'Turn into' });
		await turnRow.hover();
		await expect(turn).toBeVisible();
		await aimAcross(
			page,
			turnRow,
			actions.getByRole('option', { name: 'Copy link to block' }),
			turn
		);
		await expect(page.getByRole('listbox', { name: 'Color' })).toBeHidden();
		await expect(turn).toBeVisible();
		await page.keyboard.press('Escape');
		await page.keyboard.press('Escape');

		// A menu's: a template's ⋯ menu opens on the menu's far side, so the pointer crosses the template's own row on
		// the way there, and the menu stays as the pointer moves from the row to its ⋯ and then into the ⋯'s menu
		await sidebar(page).getByRole('treeitem', { name: 'Daily', exact: true }).first().click();
		await page.getByRole('button', { name: 'Choose a template' }).click();
		const templates = page.getByRole('menu').filter({ hasText: 'Templates for Daily' });
		const today = templates.getByRole('menuitem', { name: /^Today/ });
		const todayAt = await box(today);
		await glide(
			page,
			{ x: todayAt.x + 24, y: middle(todayAt).y },
			middle(await box(templates.getByRole('menuitem', { name: 'More for Today' })))
		);
		await expect(templates).toBeVisible();
		await page.mouse.down();
		await page.mouse.up();
		const more = page
			.getByRole('menu')
			.filter({ has: page.getByRole('menuitem', { name: 'Duplicate', exact: true }) });
		await expect(more).toBeVisible();
		const repeatRow = more.getByRole('menuitem', { name: /^Duplicate every…/ });
		await glide(
			page,
			middle(await box(templates.getByRole('menuitem', { name: 'More for Today' }))),
			middle(await box(more.getByRole('menuitem', { name: 'Edit' })))
		);
		await expect(more).toBeVisible();

		// And on into a submenu that opens on hover, Repeat's, whose row is reached the same way
		await glide(
			page,
			middle(await box(more.getByRole('menuitem', { name: 'Edit' }))),
			middle(await box(repeatRow))
		);
		await pointAt(repeatRow);
		const periods = page
			.getByRole('menu')
			.filter({ has: page.getByRole('menuitemradio', { name: 'Week' }) });
		await expect(periods).toBeVisible();
		await glide(
			page,
			middle(await box(repeatRow)),
			middle(await box(periods.getByRole('menuitemradio', { name: 'Week' })))
		);
		await expect(periods).toBeVisible();
		await expect(more).toBeVisible();
		await expect(templates).toBeVisible();
	});

	test('should walk a floating menu’s rows with ↑ and ↓ from its name field, highlighting the row the keys reached as the pointer does', async ({
		page,
		playground
	}) => {
		await openFiltered(page, playground);
		await header(page, 'Tags').click();
		const name = page.getByRole('textbox', { name: 'Property name' });
		const edit = page.getByRole('button', { name: 'Edit property' });
		const changeType = page.getByRole('button', { name: /^Change type/ });
		await expect(name).toBeFocused();

		// ↓ leaves the name for the rows, as Notion's, and ↑ comes back
		await page.keyboard.press('ArrowDown');
		await expect(edit).toBeFocused();
		await page.keyboard.press('ArrowDown');
		await expect(changeType).toBeFocused();
		await expect(page.getByRole('dialog', { name: 'Change type' })).toBeHidden();
		await expect.poll(() => highlight(changeType)).not.toBe(NONE);
		await page.keyboard.press('ArrowUp');
		await page.keyboard.press('ArrowUp');
		await expect(name).toBeFocused();

		// The pointer highlights a row as the keys do, one look for both, as macOS's menus
		await page.keyboard.press('ArrowDown');
		const keyed = await highlight(edit);
		expect(keyed).not.toBe(NONE);
		const hide = page.getByRole('button', { name: 'Hide', exact: true });
		await hide.hover();
		await expect.poll(() => highlight(hide)).toBe(keyed);
	});

	test('should drill into a panel’s page under its ← Title × header, go back with ←, and close with Escape or ×', async ({
		page,
		playground
	}) => {
		await openFiltered(page, playground);
		const settings = page.getByRole('button', { name: 'View settings' });
		const panel = page.getByRole('dialog', { name: 'View settings' });
		const title = (name: string): Locator => panel.getByRole('heading', { name, exact: true });

		// The first page has no way back
		await settings.click();
		await expect(title('View settings')).toBeVisible();
		await expect(panel.getByRole('button', { name: 'Back' })).toHaveCount(0);

		// A row drills in under the page's header, and ← goes back
		await panel.getByRole('menuitem', { name: /^Group/ }).click();
		await expect(title('Group')).toBeVisible();
		await panel.getByRole('button', { name: 'Back' }).click();
		await expect(title('View settings')).toBeVisible();

		// Escape closes the panel from any page, which opens on its first page again
		await panel.getByRole('menuitem', { name: /^Layout/ }).click();
		await expect(title('Layout')).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(panel).toBeHidden();
		await settings.click();
		await expect(title('View settings')).toBeVisible();
		await panel.getByRole('button', { name: 'Close' }).click();
		await expect(panel).toBeHidden();
	});

	test('should drop a ⌄ choice’s list down under it in a popover, open a Settings pop-up over its control with the chosen value on it, and close each on a pick', async ({
		page,
		playground
	}) => {
		await openFiltered(page, playground);
		await page.getByRole('button', { name: 'View settings' }).click();
		const panel = page.getByRole('dialog', { name: 'View settings' });
		await panel.getByRole('menuitem', { name: /^Group/ }).click();
		const groupBy = panel.getByRole('combobox', { name: 'Group by' });
		const list = page.getByRole('listbox');
		const middle = (rect: { y: number; height: number }): number => rect.y + rect.height / 2;

		// Inside a popover, Notion's ⌄: the list drops down under the control, the chosen row checked
		const control = await box(groupBy);
		await groupBy.click();
		await expect(list).toBeVisible();
		await expect(list.getByRole('option', { selected: true })).toBeVisible();
		await expect
			.poll(async () => (await box(list)).y)
			.toBeGreaterThanOrEqual(control.y + control.height);
		await list.getByRole('option', { name: 'Size' }).click();
		await expect(list).toBeHidden();
		await expect(groupBy).toHaveText('Size');
		await page.keyboard.press('Escape');
		await expect(panel).toBeHidden();

		// In Settings, macOS's pop-up button: the list opens over the control, the chosen row on the value under the pointer
		await page.keyboard.press('Meta+Comma');
		const loadEmbeds = page
			.getByRole('main', { name: 'Settings: General' })
			.getByRole('combobox', { name: 'Load embeds' });
		await loadEmbeds.click();
		await expect(list).toBeVisible();
		const chosen = list.getByRole('option', { selected: true });
		await expect
			.poll(async () => Math.abs(middle(await box(chosen)) - middle(await box(loadEmbeds))))
			.toBeLessThanOrEqual(4);
		await list.getByRole('option', { name: 'On click' }).click();
		await expect(list).toBeHidden();
		await expect(loadEmbeds).toHaveText('On click');
	});

	test('should open an item’s menu as a popover at it: beside a picker’s row, which stays open, and below a panel’s row', async ({
		page,
		playground
	}) => {
		await openFiltered(page, playground);

		// Beside the picker, which stays open; Escape closes the option's menu alone
		await tableRow(page, 'Everything filled').locator('[data-property="Tags"]').click();
		const search = page.getByRole('textbox', { name: 'Search or create' });
		await expect(search).toBeVisible();
		const option = page.getByRole('option', { name: 'Delta' });
		await clickOnHover(option, option.getByRole('button', { name: 'Edit Delta' }));
		const beside = page.getByRole('dialog', { name: 'Delta option' });
		await expect(beside).toBeVisible();
		const [picker, menu] = [await box(page.getByRole('listbox')), await box(beside)];
		expect(menu.x >= right(picker) || right(menu) <= picker.x).toBe(true);
		await page.keyboard.press('Escape');
		await expect(beside).toBeHidden();
		await expect(search).toBeFocused();
		await page.keyboard.press('Escape');
		await expect(search).toBeHidden();

		// Below its row in Edit property
		await header(page, 'Tags').click();
		await page.getByRole('button', { name: 'Edit property' }).click();
		const row = page.getByRole('button', { name: 'Edit Beta' });
		await row.click();
		const below = page.getByRole('dialog', { name: 'Beta option' });
		await expect(below).toBeVisible();
		const rowBox = await box(row);
		expect((await box(below)).y).toBeGreaterThanOrEqual(rowBox.y + rowBox.height - 1);
		await expect(page.getByRole('dialog', { name: 'Edit property' })).toBeVisible();
	});

	test('should open Edit property from an option picker’s foot beside the picker, which stays open, and point an option’s chevron down while its menu is open', async ({
		page,
		playground
	}) => {
		await openFiltered(page, playground);
		await tableRow(page, 'Everything filled').locator('[data-property="Tags"]').click();
		const search = page.getByRole('textbox', { name: 'Search or create' });
		await expect(search).toBeVisible();
		const picker = await box(page.getByRole('listbox'));

		await page.getByRole('button', { name: 'Edit property' }).click();
		const edit = page.getByRole('dialog', { name: 'Edit property' });
		await expect(edit).toBeVisible();
		const beside = await box(edit);
		expect(beside.x >= right(picker) || right(beside) <= picker.x).toBe(true);
		await expect(search).toBeVisible();

		// The option's row marks its open menu, which turns its › to ⌄
		const beta = edit.getByRole('button', { name: 'Edit Beta' });
		await beta.click();
		await expect(page.getByRole('dialog', { name: 'Beta option' })).toBeVisible();
		await expect(beta).toHaveAttribute('data-popup-open', '');

		// Escape closes one at a time, and the keys go back to the picker's search
		await page.keyboard.press('Escape');
		await expect(page.getByRole('dialog', { name: 'Beta option' })).toBeHidden();
		await page.keyboard.press('Escape');
		await expect(edit).toBeHidden();
		await expect(search).toBeFocused();
	});

	test('should keep a chosen option’s × inside its chip, as Notion’s, and remove the value with it', async ({
		page,
		playground
	}) => {
		await openFiltered(page, playground);
		await tableRow(page, 'Everything filled').locator('[data-property="Tags"]').click();
		const remove = page.getByRole('button', { name: 'Remove Beta' });
		const chip = page.locator('[data-slot="badge"]').filter({ has: remove });
		const [chipBox, removeBox] = [await box(chip), await box(remove)];
		expect(removeBox.x).toBeGreaterThanOrEqual(chipBox.x);
		expect(right(removeBox)).toBeLessThanOrEqual(right(chipBox));

		await remove.click();
		await expect
			.poll(() => playground.read('property-types/everything-filled.md'))
			.toContain('Tags: [Alpha, Gamma]');
		await expect(page.getByRole('textbox', { name: 'Search or create' })).toBeFocused();
	});
});

async function openFiltered(page: Page, playground: TWorkspace): Promise<void> {
	await playground.open(page);
	await sidebar(page)
		.getByRole('treeitem', { name: 'Property types', exact: true })
		.first()
		.click();
	// Its few columns all show, Tags among them
	await page.getByRole('button', { name: 'Filtered', exact: true }).click();
	await expect(header(page, 'Tags')).toBeVisible();
}

function header(page: Page, name: string): Locator {
	return page.getByRole('columnheader', { name, exact: true }).getByRole('button');
}

// A row's highlight is its fill
const NONE = 'rgba(0, 0, 0, 0)';

function highlight(row: Locator): Promise<string> {
	return row.evaluate((el) => getComputedStyle(el).backgroundColor);
}

function right(of: { x: number; width: number }): number {
	return of.x + of.width;
}

/** Moves the pointer from `from` to `to` in steps at a hand's pace, as a person moves it across a menu */
async function glide(
	page: Page,
	from: { x: number; y: number },
	to: { x: number; y: number }
): Promise<void> {
	const steps = 16;
	await moveAlong(
		page,
		Array.from({ length: steps + 1 }, (_, step) => ({
			x: from.x + ((to.x - from.x) * step) / steps,
			y: from.y + ((to.y - from.y) * step) / steps
		}))
	);
}

/**
 * Moves the pointer through `points`, one a frame of the window's, with the events a real pointer sends as it goes:
 * over and out, enter and leave where the element under it changes, and a move with its movement. Playwright's own
 * moves each make a round trip from the test, which a loaded machine stretches past the time a menu takes a pointer
 * for resting, so the gesture runs in the window, at its own pace. Playwright's pointer then jumps to the last point,
 * so what follows, such as a click, happens there.
 */
async function moveAlong(page: Page, points: { x: number; y: number }[]): Promise<void> {
	await page.evaluate(async (path) => {
		const chain = (element: Element): Element[] => {
			const list: Element[] = [];
			for (let at: Element | null = element; at != null && at !== document.documentElement;) {
				list.push(at);
				at = at.parentElement;
			}
			return list;
		};
		let under: Element | null = null;
		let before = path[0];
		for (const at of path) {
			await new Promise(requestAnimationFrame);
			const element = document.elementFromPoint(at.x, at.y);
			if (element == null || before == null) {
				continue;
			}
			const mouse = {
				bubbles: true,
				cancelable: true,
				composed: true,
				view: window,
				clientX: at.x,
				clientY: at.y,
				movementX: at.x - before.x,
				movementY: at.y - before.y
			};
			const pointer = { ...mouse, pointerId: 1, pointerType: 'mouse', isPrimary: true };
			const send = (target: Element, type: string, init: MouseEventInit): void => {
				const isPointer = type.startsWith('pointer');
				const event = isPointer
					? new PointerEvent(type, { ...pointer, ...init })
					: new MouseEvent(type, { ...mouse, ...init });
				target.dispatchEvent(event);
			};
			if (element !== under) {
				const left = under == null ? [] : chain(under);
				const entered = chain(element);
				if (under != null) {
					send(under, 'pointerout', { relatedTarget: element });
					send(under, 'mouseout', { relatedTarget: element });
				}
				for (const gone of left.filter((e) => !entered.includes(e))) {
					send(gone, 'pointerleave', { bubbles: false, relatedTarget: element });
					send(gone, 'mouseleave', { bubbles: false, relatedTarget: element });
				}
				send(element, 'pointerover', { relatedTarget: under });
				send(element, 'mouseover', { relatedTarget: under });
				for (const come of entered.filter((e) => !left.includes(e)).reverse()) {
					send(come, 'pointerenter', { bubbles: false, relatedTarget: under });
					send(come, 'mouseenter', { bubbles: false, relatedTarget: under });
				}
				under = element;
			}
			send(element, 'pointermove', {});
			send(element, 'mousemove', {});
			before = at;
		}
	}, points);
	const last = points.at(-1);
	if (last != null) {
		await page.mouse.move(last.x, last.y);
	}
}

function middle(at: { x: number; y: number; width: number; height: number }): {
	x: number;
	y: number;
} {
	return { x: at.x + at.width / 2, y: at.y + at.height / 2 };
}

/**
 * Moves the pointer from the middle of `row` in a straight line through `crossed`, a row below it, on into `submenu`,
 * over every row between, at a person's pace, a move a frame
 */
async function aimAcross(
	page: Page,
	row: Locator,
	crossed: Locator,
	submenu: Locator
): Promise<void> {
	const start = await box(row);
	const over = await box(crossed);
	const into = await box(submenu);
	const from = { x: start.x + start.width / 2, y: start.y + start.height / 2 };
	const via = { x: over.x + over.width * 0.75, y: over.y + over.height / 2 };
	const x = into.x + 16;
	const to = { x, y: from.y + ((via.y - from.y) / (via.x - from.x)) * (x - from.x) };
	expect(to.y).toBeLessThan(into.y + into.height);
	// First a glide along the row to its middle, as a hand arrives, so the jump of a hover before isn't in the path,
	// then on in a straight line, over every row between, so a crossed row has the time its own submenu takes to open
	const steps = 24;
	await moveAlong(page, [
		...[3, 2, 1, 0].map((back) => ({ x: from.x - back * 8, y: from.y })),
		...Array.from({ length: steps }, (_, step) => ({
			x: from.x + ((to.x - from.x) * (step + 1)) / steps,
			y: from.y + ((to.y - from.y) * (step + 1)) / steps
		}))
	]);
}

/** A popup that stays open, rather than one that shows while it fades out */
function stillOpen(popup: Locator): Locator {
	return popup.locator('xpath=ancestor-or-self::*[@data-open][1]');
}
