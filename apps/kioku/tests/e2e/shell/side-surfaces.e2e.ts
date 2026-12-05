import type { Locator, Page } from '@playwright/test';
import {
	box,
	expect,
	openPage,
	openRow,
	overlaps,
	pageColumn,
	sidebar,
	tabCard,
	tabPane,
	test
} from '../test';

// A window with room for either surface beside a page's column, and one with room for neither, where they dock all the
// same, as Notion's do
const WINDOWS = [
	['a wide window', { width: 1800, height: 900 }, 'wide'],
	['a narrow window', { width: 1000, height: 760 }, 'narrow']
] as const;

function pagePanel(scope: Page | Locator): Locator {
	return scope.getByRole('complementary', { name: 'Page panel' });
}

function sidePeek(page: Page): Locator {
	return page.getByRole('complementary', { name: 'Side peek' });
}

/** A row of the panel's History, a place the keys can be in it without a tooltip to take Escape first */
function historyRow(panel: Locator): Locator {
	return panel.getByRole('list', { name: 'Page history' }).getByRole('button').first();
}

/**
 * Where a side surface sits against `pane`, the tab's pane or card or a peek: inside it level with its header, as the
 * panel in its pane and the peek in the tab's card; or beside it, as the peek beside the tab's pane; anything else is
 * out of place
 */
async function placeIn(surface: Locator, pane: Locator): Promise<string> {
	const [inner, outer, header] = [
		await box(surface),
		await box(pane),
		await box(pane.locator('header').first())
	];
	const isInside =
		inner.x >= outer.x - 1 &&
		inner.x + inner.width <= outer.x + outer.width + 1 &&
		inner.y >= outer.y - 1 &&
		inner.y + inner.height <= outer.y + outer.height + 1;
	if (!isInside) {
		return inner.x >= outer.x + outer.width ? 'beside' : 'elsewhere';
	}
	return inner.y >= header.y + header.height ? 'below the header' : 'level with the header';
}

/** A surface's frame: its corners, its shadow and the line on its left, which tell its form apart */
async function frameOf(
	surface: Locator
): Promise<{ radius: string; shadow: string; line: string }> {
	return surface.evaluate((element) => {
		const style = getComputedStyle(element);
		return {
			radius: style.borderTopLeftRadius,
			shadow: style.boxShadow,
			line: style.borderLeftWidth
		};
	});
}

test.describe('side surfaces', () => {
	for (const [label, size, room] of WINDOWS) {
		test(`should dock the page panel beside the page and keep it open while the page is edited, in ${label}`, async ({
			page,
			workspace
		}) => {
			await page.setViewportSize(size);
			await openPage(page, workspace, 'Garden plan');
			const pane = tabPane(page);
			const title = pane.getByRole('textbox', { name: 'Page title' });
			const column = Math.round((await box(title)).width);
			await pane.getByRole('button', { name: 'Page info' }).click();
			const panel = pagePanel(page);
			await expect(panel.getByLabel('Path garden-plan.md')).toBeVisible();

			// Part of the page's card behind a separator, its top row level with the page's header, the page beside it;
			// with room the page keeps its column, and without it narrows, as Notion's does
			const scroll = pane.locator('[data-page-scroll]').first();
			await expect.poll(() => placeIn(panel, pane)).toBe('level with the header');
			await expect
				.poll(
					async () => (await box(panel)).x >= (await box(scroll)).x + (await box(scroll)).width - 1
				)
				.toBe(true);
			const frame = await frameOf(panel);
			expect(frame).toMatchObject({ radius: '0px', shadow: 'none' });
			expect(frame.line).not.toBe('0px');
			if (room === 'wide') {
				await expect.poll(async () => Math.round((await box(title)).width)).toBe(column);
			} else {
				await expect.poll(async () => Math.round((await box(title)).width)).toBeLessThan(column);
			}
			for (const name of ['Page info', 'Page actions', /^(Add to|Remove from) Favorites$/]) {
				const button = pane.getByRole('button', { name }).first();
				await expect.poll(async () => overlaps(await box(panel), await box(button))).toBe(false);
			}

			// It stays open while the page is edited, and Escape in it closes it, giving the keys back to the page
			const text = pane.getByRole('textbox', { name: 'Page text' });
			await pane.getByText('Tomatoes along the fence.').click();
			await page.keyboard.press('End');
			await page.keyboard.type(' Basil too.');
			await expect.poll(() => workspace.read('garden-plan.md')).toContain('Basil too.');
			await expect(panel).toBeVisible();
			await historyRow(panel).focus();
			await page.keyboard.press('Escape');
			await expect(panel).toBeHidden();
			await expect(text).toBeFocused();

			// ⇧⌘I opens it again, and its Close closes it
			await page.keyboard.press('Meta+Shift+i');
			await expect(panel).toBeVisible();
			await panel.getByRole('button', { name: 'Close page panel' }).click();
			await expect(panel).toBeHidden();
		});

		test(`should dock the side peek in the tab’s card behind a separator, widened by its page panel, in ${label}`, async ({
			page,
			workspace
		}) => {
			await page.setViewportSize(size);
			await workspace.open(page);
			await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
			const pane = tabPane(page);
			await openRow(page, 'Piranesi');
			const peek = sidePeek(page);
			await expect(peek.getByRole('textbox', { name: 'Page title' })).toHaveText('Piranesi');

			// Part of the tab's card behind a separator line, as the panel is of its pane: right beside the tab's pane with no
			// gap, never over it, and the card's full height below the window's tabs, level with the tab's header; with room
			// the database's toolbar stays whole beside it
			await expect.poll(() => placeIn(peek, pane)).toBe('beside');
			await expect
				.poll(async () =>
					Math.round((await box(peek)).x - (await box(pane)).x - (await box(pane)).width)
				)
				.toBe(0);
			const tab = tabCard(page);
			await expect.poll(() => placeIn(peek, tab)).toBe('level with the header');
			await expect
				.poll(async () => Math.round((await box(tab)).height - (await box(peek)).height))
				.toBeLessThanOrEqual(1);
			const frame = await frameOf(peek);
			expect(frame).toMatchObject({ radius: '0px', shadow: 'none' });
			expect(frame.line).not.toBe('0px');
			if (room === 'wide') {
				const newButton = pane.getByRole('button', {
					name: 'New page in Reading list',
					exact: true
				});
				await expect(newButton).toBeVisible();
				await expect
					.poll(
						async () =>
							(await box(newButton)).x + (await box(newButton)).width <=
							(await box(pane)).x + (await box(pane)).width
					)
					.toBe(true);
			}

			// Its page panel docks inside it, level with its bar, and widens it by the panel's width where there is room,
			// so its page keeps its width, as Notion's peek does
			const before = await box(peek);
			await peek.getByRole('button', { name: 'Page info' }).click();
			const panel = pagePanel(peek);
			await expect(panel.getByLabel('Path reading-list/piranesi.md')).toBeVisible();
			await expect.poll(() => placeIn(panel, peek)).toBe('level with the header');
			if (room === 'wide') {
				await expect
					.poll(async () => Math.round((await box(peek)).width - before.width))
					.toBe(Math.round((await box(panel)).width));
			}

			// It stays open on a click in the page behind it
			await page.getByRole('heading', { name: 'Reading list' }).click({ position: { x: 8, y: 8 } });
			await expect(peek).toBeVisible();

			// Escape with the keys in it closes it, the panel in it first; its Close closes it too
			await historyRow(panel).focus();
			await page.keyboard.press('Escape');
			await expect(panel).toBeHidden();
			await expect(peek).toBeVisible();
			await peek.locator('[data-peek]').focus();
			await page.keyboard.press('Escape');
			await expect(peek).toBeHidden();
			await openRow(page, 'Piranesi');
			await expect(peek.getByRole('textbox', { name: 'Page title' })).toHaveText('Piranesi');
			await peek.getByRole('button', { name: 'Close side peek' }).click();
			await expect(peek).toBeHidden();
		});

		test(`should give the tab and the peek a page panel each, side by side, in ${label}`, async ({
			page,
			workspace
		}) => {
			await page.setViewportSize(size);
			await workspace.open(page);
			await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
			const pane = tabPane(page);
			const tabInfo = pane.getByRole('button', { name: 'Page info' }).first();
			const tabPanel = pagePanel(pane);
			await tabInfo.click();
			await expect(tabPanel.getByLabel('Path reading-list')).toBeVisible();

			const peek = sidePeek(page);
			const peekInfo = peek.getByRole('button', { name: 'Page info' });
			const peekPanel = pagePanel(peek);
			await openRow(page, 'Piranesi');
			await expect(peek.getByRole('textbox', { name: 'Page title' })).toHaveText('Piranesi');

			// The peek docks beside the tab's pane, a page pane with a panel of its own: the tab's panel stays, and the
			// peek's opens in the peek, each pressed in its own header
			await expect.poll(() => placeIn(peek, pane)).toBe('beside');
			await expect(tabPanel).toBeVisible();
			await expect(peekPanel).toBeHidden();
			await peekInfo.click();
			await expect(peekPanel.getByLabel('Path reading-list/piranesi.md')).toBeVisible();
			await expect(tabPanel.getByLabel('Path reading-list')).toBeVisible();
			await expect.poll(() => placeIn(tabPanel, pane)).toBe('level with the header');
			await expect.poll(() => placeIn(peekPanel, peek)).toBe('level with the header');
			await expect(tabInfo).toHaveAttribute('aria-pressed', 'true');
			await expect(peekInfo).toHaveAttribute('aria-pressed', 'true');

			// Each header's Page info closes and opens only its own pane's
			await tabInfo.click();
			await expect(tabPanel).toBeHidden();
			await expect(peekPanel).toBeVisible();
			await tabInfo.click();
			await expect(tabPanel).toBeVisible();
			await peekInfo.click();
			await expect(peekPanel).toBeHidden();
			await expect(tabPanel).toBeVisible();
			await peekInfo.click();
			await expect(peekPanel).toBeVisible();

			// Escape closes the panel the keys are in, and only that one
			await historyRow(tabPanel).focus();
			await page.keyboard.press('Escape');
			await expect(tabPanel).toBeHidden();
			await expect(peekPanel).toBeVisible();
			await tabInfo.click();
			await expect(tabPanel).toBeVisible();
			// Also with a tooltip shown under the pointer, which the Escape hides without keeping it from the panel
			await historyRow(peekPanel).focus();
			// From off the button the last click left the pointer on, whose tooltip shows again only once it was left
			await page.mouse.move(0, 0);
			await tabInfo.hover();
			await expect(page.locator('[data-slot="tooltip"]')).toBeVisible();
			await expect(historyRow(peekPanel)).toBeFocused();
			await page.keyboard.press('Escape');
			await expect(peekPanel).toBeHidden();
			await expect(peek).toBeVisible();
			await expect(tabPanel).toBeVisible();
		});
	}

	test('should lay a page out at a normal page’s width beside the side peek and scroll it sideways, its header in view, full width or not', async ({
		page,
		workspace
	}) => {
		const body = [
			'Read the [[Garden plan]] first.',
			'',
			'::::columns',
			':::column',
			'### Knowledge Lab',
			'Notes on reading and remembering.',
			':::',
			'',
			':::column',
			'### Garden Journal',
			'Seedlings and watering days.',
			':::',
			'',
			':::column',
			'> [!tip] Weekly review',
			'> Look back on Sunday.',
			':::',
			'::::',
			'',
			// Long enough to scroll down too, whose bar mustn't take the sideways bar's room
			...Array.from({ length: 40 }, (_, i) => `Line ${i + 1} of the page.\n`)
		].join('\n');
		await workspace.write('columns.md', `---\ntitle: Columns\n---\n${body}`);
		await workspace.write(
			'wide-columns.md',
			`---\ntitle: Wide columns\nfull_width: true\n---\n${body}`
		);
		workspace.commit('Add the pages');
		const pane = tabPane(page);
		const scroll = pane.locator('[data-page-scroll]');
		const layout = pane.locator('[data-page-layout]');
		const columnWidths = (): Promise<number[]> =>
			pane
				.locator('[data-kind="column"]')
				.evaluateAll((columns) => columns.map((c) => Math.round(c.getBoundingClientRect().width)));
		const peekLink = async (): Promise<void> => {
			await pane
				.getByRole('textbox', { name: 'Page text' })
				.getByText('Garden plan')
				.click({ modifiers: ['Alt'] });
			await expect(sidePeek(page).getByRole('textbox', { name: 'Page title' })).toHaveText(
				'Garden plan'
			);
		};

		// A normal page's columns in a wide window, at its whole column
		await page.setViewportSize({ width: 1800, height: 900 });
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Columns', exact: true }).click();
		await expect(pane.locator('[data-kind="column"]')).toHaveCount(3);
		const normal = await columnWidths();

		// Beside the peek in a narrow window, the page keeps a normal page's width, so its columns keep theirs, and
		// scrolls sideways under a scroll bar that keeps its room, while its header keeps to the width in view
		await page.setViewportSize({ width: 1000, height: 760 });
		await peekLink();
		const column = await pageColumn(page);
		await expect.poll(async () => Math.round((await box(scroll)).width)).toBeLessThan(column);
		await expect.poll(async () => Math.round((await box(layout)).width)).toBe(column);
		await expect.poll(columnWidths).toEqual(normal);
		expect(await scroll.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(
			true
		);
		expect(
			await scroll.evaluate(
				(element) => (element as HTMLElement).offsetHeight - element.clientHeight
			)
		).toBeGreaterThan(0);
		const header = pane.locator('header').first();
		const peekBox = await box(sidePeek(page));
		await expect
			.poll(async () => (await box(header)).x + (await box(header)).width)
			.toBeLessThanOrEqual(peekBox.x + 1);
		for (const name of ['Page info', 'Page actions']) {
			const button = pane.getByRole('button', { name }).first();
			await expect(button).toBeInViewport();
			expect(overlaps(await box(button), peekBox)).toBe(false);
		}

		// Scrolled to the cut part and closed, the page fits its pane again, back at its start
		await scroll.evaluate((element) => element.scrollTo({ left: element.scrollWidth }));
		await expect.poll(() => scroll.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
		await sidePeek(page).getByRole('button', { name: 'Close side peek' }).click();
		await expect(sidePeek(page)).toBeHidden();
		await expect
			.poll(() =>
				scroll.evaluate((element) => [
					element.scrollWidth > element.clientWidth,
					element.scrollLeft
				])
			)
			.toEqual([false, 0]);

		// A full-width page lays out at the same normal width beside the peek
		await sidebar(page).getByRole('treeitem', { name: 'Wide columns', exact: true }).click();
		await expect(pane.getByRole('textbox', { name: 'Page title' })).toHaveText('Wide columns');
		await peekLink();
		await expect.poll(async () => Math.round((await box(layout)).width)).toBe(column);
		expect(await scroll.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(
			true
		);
	});

	test('should keep a tall page’s scroll bar at its edge in view beside the side peek, never behind the peek', async ({
		page,
		workspace
	}) => {
		const lines = Array.from({ length: 80 }, (_, i) => `Line ${i + 1} of the page.\n`).join('\n');
		await workspace.write(
			'tall.md',
			`---\ntitle: Tall\nfull_width: true\n---\nRead the [[Garden plan]] first.\n\n${lines}`
		);
		workspace.commit('Add the page');
		await page.setViewportSize({ width: 1000, height: 760 });
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Tall', exact: true }).click();
		const pane = tabPane(page);
		await pane
			.getByRole('textbox', { name: 'Page text' })
			.getByText('Garden plan')
			.click({ modifiers: ['Alt'] });
		const peek = sidePeek(page);
		await expect(peek.getByRole('textbox', { name: 'Page title' })).toHaveText('Garden plan');

		// One scroll area scrolls both ways, as Notion's does, its bar down its side ending where the peek starts
		const scroll = pane.locator('[data-page-scroll]');
		await expect
			.poll(() =>
				scroll.evaluate((element) => [
					element.scrollWidth > element.clientWidth,
					element.scrollHeight > element.clientHeight
				])
			)
			.toEqual([true, true]);
		// Read as layout settles, since the pane narrows while the peek eases open
		const bar = (): Promise<{ width: number; right: number }> =>
			scroll.evaluate((element) => {
				const html = element as HTMLElement;
				const style = getComputedStyle(html);
				const left = Number.parseFloat(style.borderLeftWidth);
				const right = Number.parseFloat(style.borderRightWidth);
				return {
					width: html.offsetWidth - html.clientWidth - left - right,
					right: html.getBoundingClientRect().right - right
				};
			});
		await expect.poll(async () => (await bar()).width).toBeGreaterThan(0);
		await expect.poll(async () => Math.round((await bar()).right - (await box(peek)).x)).toBe(0);
	});

	test('should leave a database’s own page to narrow beside the side peek, its views scrolling sideways themselves', async ({
		page,
		workspace
	}) => {
		await page.setViewportSize({ width: 1000, height: 760 });
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		await openRow(page, 'Piranesi');
		await expect(sidePeek(page).getByRole('textbox', { name: 'Page title' })).toHaveText(
			'Piranesi'
		);

		// One scroll for each thing: the table's own, never the page's too
		const scroll = tabPane(page).locator('[data-page-scroll]');
		await expect
			.poll(async () => Math.round((await box(scroll)).width))
			.toBeLessThan(await pageColumn(page));
		expect(await scroll.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(
			false
		);
		const table = page.getByRole('grid', { name: 'Pages' });
		await expect(table).toBeVisible();
		await expect
			.poll(async () => (await box(table)).x + (await box(table)).width)
			.toBeLessThanOrEqual((await box(scroll)).x + (await box(scroll)).width + 1);
	});

	test('should collapse the sidebar for a side peek in a window too narrow for both, and bring it back when the peek closes, as Notion does', async ({
		page,
		workspace
	}) => {
		await page.setViewportSize({ width: 1000, height: 760 });
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		const pane = tabPane(page);
		const peek = sidePeek(page);
		const show = page.getByRole('button', { name: 'Show sidebar' });
		const hide = page.getByRole('button', { name: 'Hide sidebar' });
		await expect(hide).toBeVisible();

		// The peek keeps its width, and the sidebar gives way to it, so the page beside it keeps more than a strip
		await openRow(page, 'Piranesi');
		await expect(peek.getByRole('textbox', { name: 'Page title' })).toHaveText('Piranesi');
		await expect(show).toBeVisible();
		await expect.poll(async () => Math.round((await box(peek)).width)).toBe(560);
		await expect.poll(async () => (await box(pane)).width).toBeGreaterThan(300);

		// Closed, the sidebar comes back
		await peek.getByRole('button', { name: 'Close side peek' }).click();
		await expect(peek).toBeHidden();
		await expect(hide).toBeVisible();

		// Shown again by the person beside the peek, it stays
		await openRow(page, 'Piranesi');
		await expect(show).toBeVisible();
		await show.click();
		await expect(hide).toBeVisible();
		await page.mouse.move(0, 0);
		await expect(peek).toBeVisible();
		await expect(hide).toBeVisible();
		await peek.getByRole('button', { name: 'Close side peek' }).click();
		await expect(peek).toBeHidden();

		// Collapsed by the person, it stays collapsed once the peek closes
		await hide.click();
		await expect(show).toBeVisible();
		await openRow(page, 'Piranesi');
		await expect(peek.getByRole('textbox', { name: 'Page title' })).toHaveText('Piranesi');
		await peek.getByRole('button', { name: 'Close side peek' }).click();
		await expect(peek).toBeHidden();
		await expect(show).toBeVisible();
	});

	test('should collapse the sidebar in a window too narrow for it and a readable page, bring it back with room, and leave the person’s choice until the window crosses again', async ({
		page,
		workspace
	}) => {
		// Among the narrowest windows the app allows, too narrow for the sidebar at its first width and a readable page
		const NARROW = 844;
		const resize = async (width: number): Promise<void> => {
			await page.setViewportSize({ width, height: 800 });
			// The window has drawn at its new width, so the sidebar has answered the resize
			await page.evaluate(() => new Promise((done) => requestAnimationFrame(done)));
		};
		await resize(1280);
		await workspace.open(page);
		const show = page.getByRole('button', { name: 'Show sidebar' });
		const hide = page.getByRole('button', { name: 'Hide sidebar' });
		await expect(hide).toBeVisible();

		// Too narrow for the sidebar beside a readable page, it gives way, and the page keeps its room
		await resize(NARROW);
		await expect(show).toBeVisible();
		await expect.poll(async () => (await box(tabPane(page))).width).toBeGreaterThan(700);
		// With room again, it comes back
		await resize(1280);
		await expect(hide).toBeVisible();

		// Shown by hand in the narrow window, it stays while the window stays narrow, until it narrows past the line anew
		await resize(NARROW);
		await expect(show).toBeVisible();
		await show.click();
		await expect(hide).toBeVisible();
		await resize(NARROW - 4);
		await expect(hide).toBeVisible();
		await resize(1280);
		await resize(NARROW);
		await expect(show).toBeVisible();

		// Collapsed by hand in a wide window, it stays collapsed as the window narrows and widens
		await resize(1280);
		await expect(hide).toBeVisible();
		await hide.click();
		await expect(show).toBeVisible();
		await resize(NARROW);
		await resize(1280);
		await expect(show).toBeVisible();
	});

	test('should keep the page beside a side peek at a strip in the narrowest window, narrowing the peek below it', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		// The app's least width, where the peek keeps its width beside the page's strip
		await page.setViewportSize({ width: 840, height: 700 });
		const pane = tabPane(page);
		const peek = sidePeek(page);
		await openRow(page, 'Piranesi');
		await expect(peek.getByRole('textbox', { name: 'Page title' })).toHaveText('Piranesi');
		await expect.poll(async () => Math.round((await box(peek)).width)).toBe(560);
		await expect.poll(async () => Math.round((await box(pane)).width)).toBeGreaterThanOrEqual(240);

		// Narrower still, only in a browser, the peek narrows so the page keeps its strip
		await page.setViewportSize({ width: 700, height: 700 });
		await expect.poll(async () => Math.round((await box(peek)).width)).toBeLessThan(560);
		await expect.poll(async () => Math.round((await box(pane)).width)).toBeGreaterThanOrEqual(240);
	});
});
