import type { Locator, Page } from '@playwright/test';
import { box, clickOnHover, expect, openPage, overlaps, pageColumn, sidebar, test } from '../test';

// A window with room for either surface beside a page's column, and one with room for neither
const WINDOWS = [
	['a wide window, where they dock', { width: 1800, height: 900 }, 'docked'],
	['a narrow window, where they float', { width: 1000, height: 760 }, 'floating']
] as const;

/** The tab's card: its header, its page and, while no peek is in front, the page panel */
function tabCard(page: Page): Locator {
	return page.getByRole('main').locator('[data-slot="card"]').first();
}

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

async function openRow(page: Page, title: string): Promise<void> {
	const row = page.getByRole('row').filter({ hasText: title });
	await clickOnHover(row, row.getByRole('button', { name: 'Open', exact: true }));
}

/**
 * Where a side surface sits against `pane`, the tab's card or a peek: inside it level with its header, as a docked
 * panel; inside it below the header, as a floating surface; or beside it, as a docked peek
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
	for (const [label, size, placement] of WINDOWS) {
		test(`should place the page panel by the page’s column and keep it open while the page is edited, in ${label}`, async ({
			page,
			workspace
		}) => {
			await page.setViewportSize(size);
			await openPage(page, workspace, 'Garden plan');
			const card = tabCard(page);
			const title = card.getByRole('textbox', { name: 'Page title' });
			const column = Math.round((await box(title)).width);
			await card.getByRole('button', { name: 'Page info' }).click();
			const panel = pagePanel(page);
			await expect(panel.getByLabel('Path garden-plan.md')).toBeVisible();

			// Docked, it is part of the page's card behind a separator, its top row level with the page's header, the
			// page keeping its column beside it; floating, it is a card below the header over the page's edge. Neither
			// narrows the page's text.
			const scroll = card.locator('[data-page-scroll]').first();
			if (placement === 'docked') {
				await expect.poll(() => placeIn(panel, card)).toBe('level with the header');
				await expect
					.poll(
						async () =>
							(await box(panel)).x >= (await box(scroll)).x + (await box(scroll)).width - 1
					)
					.toBe(true);
				expect((await box(scroll)).width).toBeGreaterThanOrEqual((await pageColumn(page)) - 1);
				const frame = await frameOf(panel);
				expect(frame).toMatchObject({ radius: '0px', shadow: 'none' });
				expect(frame.line).not.toBe('0px');
			} else {
				await expect.poll(() => placeIn(panel, card)).toBe('below the header');
				expect(overlaps(await box(panel), await box(scroll))).toBe(true);
				const frame = await frameOf(panel);
				expect(frame.radius).not.toBe('0px');
				expect(frame.shadow).not.toBe('none');
			}
			await expect.poll(async () => Math.round((await box(title)).width)).toBe(column);
			for (const name of ['Page info', 'Page actions', /^(Add to|Remove from) Favorites$/]) {
				const button = card.getByRole('button', { name }).first();
				await expect.poll(async () => overlaps(await box(panel), await box(button))).toBe(false);
			}

			// It stays open while the page is edited, and Escape in it closes it, giving the keys back to the page
			const text = card.getByRole('textbox', { name: 'Page text' });
			await card.getByText('Tomatoes along the fence.').click();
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

		test(`should place the side peek by the page’s column, as a pane of its own or the panel’s floating card, in ${label}`, async ({
			page,
			workspace
		}) => {
			await page.setViewportSize(size);
			await workspace.open(page);
			await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
			const card = tabCard(page);
			const scroll = card.locator('[data-page-scroll]').first();
			const pageWidth = Math.round((await box(scroll)).width);
			// The panel's frame where it sits, to compare the peek's with
			await card.getByRole('button', { name: 'Page info' }).click();
			await expect(pagePanel(page).getByLabel('Path reading-list')).toBeVisible();
			const panelFrame = await frameOf(pagePanel(page));
			await pagePanel(page).getByRole('button', { name: 'Close page panel' }).click();
			await expect(pagePanel(page)).toBeHidden();

			await openRow(page, 'Piranesi');
			const peek = sidePeek(page);
			await expect(peek.getByRole('textbox', { name: 'Page title' })).toHaveValue('Piranesi');
			if (placement === 'docked') {
				// A pane of its own beside the tab's card, the page keeping its column, with the page panel as any page's
				await expect.poll(() => placeIn(peek, card)).toBe('beside');
				expect((await box(scroll)).width).toBeGreaterThanOrEqual((await pageColumn(page)) - 1);
				const frame = await frameOf(peek);
				expect(frame.radius).not.toBe('0px');
				expect(frame.shadow).not.toBe('none');
				await peek.getByRole('button', { name: 'Page info' }).click();
				await expect(pagePanel(peek).getByLabel('Path reading-list/piranesi.md')).toBeVisible();
				await expect.poll(() => placeIn(pagePanel(peek), peek)).not.toBe('elsewhere');
			} else {
				// The same card as the floating panel, below the tab's header, the page keeping its width under it and its
				// toolbar's New inside it, with its own page panel floating inside it below its bar
				await expect.poll(() => placeIn(peek, card)).toBe('below the header');
				expect(await frameOf(peek)).toEqual(panelFrame);
				await expect.poll(async () => Math.round((await box(scroll)).width)).toBe(pageWidth);
				const newButton = page.getByRole('button', {
					name: 'New page in Reading list',
					exact: true
				});
				const [pageBox, button] = [await box(scroll), await box(newButton)];
				expect(button.x + button.width).toBeLessThanOrEqual(pageBox.x + pageBox.width);
				await expect(peek.getByRole('button', { name: 'Open as full page' })).toBeVisible();
				await peek.getByRole('button', { name: 'Page info' }).click();
				await expect(pagePanel(peek).getByLabel('Path reading-list/piranesi.md')).toBeVisible();
				await expect.poll(() => placeIn(pagePanel(peek), peek)).toBe('below the header');
				// Escape with the keys in the panel closes the panel first, leaving the peek
				await historyRow(pagePanel(peek)).focus();
				await page.keyboard.press('Escape');
				await expect(pagePanel(peek)).toBeHidden();
				await expect(peek).toBeVisible();
			}

			// It stays open on a click in the page behind it
			await page.getByRole('heading', { name: 'Reading list' }).click({ position: { x: 8, y: 8 } });
			await expect(peek).toBeVisible();

			// Escape with the keys in it closes it, the panel in it first; its Close closes it too
			if (placement === 'docked') {
				await historyRow(pagePanel(peek)).focus();
				await page.keyboard.press('Escape');
				await expect(pagePanel(page)).toBeHidden();
				await expect(peek).toBeVisible();
			}
			await peek.locator('[data-peek]').focus();
			await page.keyboard.press('Escape');
			await expect(peek).toBeHidden();
			await openRow(page, 'Piranesi');
			await expect(peek.getByRole('textbox', { name: 'Page title' })).toHaveValue('Piranesi');
			await peek.getByRole('button', { name: 'Close side peek' }).click();
			await expect(peek).toBeHidden();
		});

		test(`should give the tab and the peek a page panel each, closing only where floating surfaces would collide, in ${label}`, async ({
			page,
			workspace
		}) => {
			await page.setViewportSize(size);
			await workspace.open(page);
			await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
			const card = tabCard(page);
			const tabInfo = card.getByRole('button', { name: 'Page info' }).first();
			const tabPanel = pagePanel(card);
			await tabInfo.click();
			await expect(tabPanel.getByLabel('Path reading-list')).toBeVisible();

			const peek = sidePeek(page);
			const peekInfo = peek.getByRole('button', { name: 'Page info' });
			const peekPanel = pagePanel(peek);
			await openRow(page, 'Piranesi');
			await expect(peek.getByRole('textbox', { name: 'Page title' })).toHaveValue('Piranesi');

			if (placement === 'docked') {
				// A docked peek is a pane of its own beside the tab's card: the tab's panel stays, and the peek's opens
				// beside it in the peek, each in its own pane by the usual rule, each pressed in its own header
				await expect.poll(() => placeIn(peek, card)).toBe('beside');
				await expect(tabPanel).toBeVisible();
				await expect(peekPanel).toBeHidden();
				await peekInfo.click();
				await expect(peekPanel.getByLabel('Path reading-list/piranesi.md')).toBeVisible();
				await expect(tabPanel.getByLabel('Path reading-list')).toBeVisible();
				await expect.poll(() => placeIn(tabPanel, card)).toMatch(/header$/);
				await expect.poll(() => placeIn(peekPanel, peek)).toMatch(/header$/);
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
				await historyRow(peekPanel).focus();
				await page.keyboard.press('Escape');
				await expect(peekPanel).toBeHidden();
				await expect(peek).toBeVisible();
				await expect(tabPanel).toBeVisible();
			} else {
				// A floating peek covers the tab's page: the tab's panel waits under it, still open, and shows again once
				// the peek closes
				await expect.poll(() => placeIn(peek, card)).toBe('below the header');
				await expect(tabPanel).toBeHidden();
				await expect(tabInfo).toHaveAttribute('aria-pressed', 'false');
				await peek.getByRole('button', { name: 'Close side peek' }).click();
				await expect(peek).toBeHidden();
				await expect(tabPanel.getByLabel('Path reading-list')).toBeVisible();

				// The tab's Page info closes a floating peek over its page to show its panel
				await openRow(page, 'Piranesi');
				await expect(peek.getByRole('textbox', { name: 'Page title' })).toHaveValue('Piranesi');
				await expect(tabPanel).toBeHidden();
				await tabInfo.click();
				await expect(peek).toBeHidden();
				await expect(tabPanel.getByLabel('Path reading-list')).toBeVisible();
				await expect(tabInfo).toHaveAttribute('aria-pressed', 'true');
			}
		});
	}
});
