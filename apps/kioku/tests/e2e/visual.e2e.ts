import type { Locator, Page } from '@playwright/test';
import {
	clickOnHover,
	expect,
	openTrash,
	shownPane,
	sidebar,
	sidebarTab,
	test,
	type TWorkspace
} from './test';

/*
 * Screenshots of the surfaces that share the design scales, so a change of size, spacing, radius or color shows as
 * a failed test. Each compares with its image in `visual.e2e.ts-snapshots/`, see docs/testing.md for how to update
 * them. The thresholds let font rendering differ by a few pixels and still catch a row, a gap or a width that moved.
 */

test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });

// A whole window: font rendering differs by a few pixels at most, and a row 2px taller moves hundreds
const WINDOW = { maxDiffPixels: 150 } as const;
// A menu or dialog: smaller, so a moved row is a larger share of it
const SURFACE = { maxDiffPixelRatio: 0.01 } as const;

async function open(page: Page, visual: TWorkspace, title: string): Promise<void> {
	// The window's clock stays at the moment the workspace was made, so its pages read "Edited just now"
	await page.clock.setFixedTime(new Date());
	await visual.open(page);
	await sidebar(page).getByRole('treeitem', { name: title, exact: true }).click();
	await page.evaluate(() => document.fonts.ready);
}

/** What changes from run to run: the times of History's versions */
function changing(page: Page): Locator[] {
	return [sidebar(page).getByText(/^\d{1,2}:\d{2}$/)];
}

/** Waits for the parts of blocks that load after the page: the equation's KaTeX, the code's colors and the image */
async function blocksDrawn(page: Page): Promise<void> {
	await expect(page.locator('.katex').first()).toBeVisible();
	await expect(page.locator('[data-math-pending]')).toHaveCount(0);
	await expect(page.locator('.kk-code-text span[style]').first()).toBeAttached();
	await expect
		.poll(() =>
			page
				.locator('img')
				.evaluateAll((images) => images.every((i) => (i as HTMLImageElement).complete))
		)
		.toBe(true);
}

/** Scrolls the box that scrolls `inside` to its end */
async function scrollToEnd(inside: Locator): Promise<void> {
	await inside.evaluate((element) => {
		let box = element.parentElement;
		while (
			box != null &&
			!(getComputedStyle(box).overflowY === 'auto' && box.scrollHeight > box.clientHeight)
		) {
			box = box.parentElement;
		}
		box?.scrollTo({ top: box.scrollHeight });
	});
}

function popup(page: Page): Locator {
	return page.locator('[data-slot=popover], [data-slot=menu]').last();
}

test.describe('visual', { tag: '@visual' }, () => {
	for (const scheme of ['light', 'dark'] as const) {
		test(`should draw a page with each block, ${scheme}`, async ({ page, visual }) => {
			await page.emulateMedia({ colorScheme: scheme });
			await open(page, visual, 'Field notes');
			await expect(page).toHaveScreenshot(`page-${scheme}.png`, {
				...WINDOW,
				mask: changing(page)
			});
			// The rest of the page, from the quote to the image, below the window's fold
			await blocksDrawn(page);
			await scrollToEnd(page.getByRole('textbox', { name: 'Page text' }));
			await expect(page).toHaveScreenshot(`page-end-${scheme}.png`, {
				...WINDOW,
				mask: changing(page)
			});
			// The code block hovered: its tools bare and muted in the card's padding, as Notion's
			const code = page.locator('.kk-block[data-kind="code"]').first();
			await code.scrollIntoViewIfNeeded();
			await code.locator('code').hover();
			await expect(code.getByRole('toolbar', { name: 'Block tools' })).toHaveCSS('opacity', '1');
			await expect(page).toHaveScreenshot(`page-code-hovered-${scheme}.png`, {
				...WINDOW,
				mask: changing(page)
			});
		});

		test(`should draw a table, ${scheme}`, async ({ page, visual }) => {
			await page.emulateMedia({ colorScheme: scheme });
			await open(page, visual, 'Reading list');
			await expect(page).toHaveScreenshot(`table-${scheme}.png`, {
				...WINDOW,
				mask: changing(page)
			});
			// A cell selected with the keys, ringed in the accent
			await page.getByRole('grid', { name: 'Pages' }).focus();
			await page.keyboard.press('ArrowDown');
			await page.keyboard.press('ArrowRight');
			await expect(page).toHaveScreenshot(`table-cell-selected-${scheme}.png`, {
				...WINDOW,
				mask: changing(page)
			});
		});

		test(`should draw Settings, ${scheme}`, async ({ page, visual }) => {
			await page.emulateMedia({ colorScheme: scheme });
			// Named, as Home's is, since Kioku settings names the workspace in its Workspaces, and a folder's name is made
			// anew each run
			await visual.write('kioku.yaml', 'name: Field journal\n');
			await open(page, visual, 'Field notes');
			await page.keyboard.press('Meta+Comma');
			await expect(page.getByRole('main', { name: 'Settings: General' })).toBeVisible();
			await expect(
				sidebar(page).getByRole('button', { name: 'Field journal', exact: true })
			).toBeVisible();
			// The pointer leaves the sidebar row it opened the page from, which now holds a settings section
			await page.mouse.move(1200, 880);
			await expect(page).toHaveScreenshot(`settings-${scheme}.png`, WINDOW);
			// Appearance, whose Theme is macOS 27's form control, the chosen segment on the accent
			await sidebar(page)
				.getByRole('navigation', { name: 'Settings sections' })
				.getByRole('button', { name: 'Appearance', exact: true })
				.click();
			await expect(page.getByRole('main', { name: 'Settings: Appearance' })).toBeVisible();
			await page.mouse.move(1200, 880);
			await expect(page).toHaveScreenshot(`settings-appearance-${scheme}.png`, WINDOW);
		});

		test(`should draw Home, ${scheme}`, async ({ page, visual }) => {
			await page.emulateMedia({ colorScheme: scheme });
			// A name of its own, since the folder's is made up for each run
			await visual.write('kioku.yaml', 'name: Field journal\n');
			await open(page, visual, 'Reading list');
			await sidebar(page).getByRole('treeitem', { name: 'Field notes', exact: true }).click();
			await page.getByRole('button', { name: 'Home', exact: true }).click();
			const workspaces = page.getByRole('region', { name: 'Workspaces' });
			await expect(workspaces.getByRole('button', { name: 'Field journal' })).toContainText(
				'Field notes'
			);
			await expect(
				page.getByRole('region', { name: 'Recently visited' }).getByRole('button')
			).toHaveCount(2);
			// The folder's path, which differs from run to run, cut in its middle to fit
			await expect(page).toHaveScreenshot(`home-${scheme}.png`, {
				...WINDOW,
				mask: [workspaces.getByTitle(visual.root)]
			});
		});
	}

	test('should draw a synced block and its copy, light', async ({ page, visual }) => {
		await visual.write(
			'Promise.md',
			':::synced ^promise\n\n> [!tip] Read my commitment\n\nWalk before work.\n\n:::\n'
		);
		await visual.write('Morning.md', 'Before anything else:\n\n![[Promise#^promise]]\n');
		visual.commit();
		await open(page, visual, 'Morning');
		// The copy selected, with its frame and label, as the selection shows them
		const copy = page.locator('.kk-block[data-kind="embedded"]');
		await expect(copy).toContainText('Walk before work.');
		await page.getByText('Before anything else:').click();
		await page.keyboard.press('Escape');
		await page.keyboard.press('ArrowDown');
		await page.mouse.move(0, 0);
		await expect(copy.getByRole('button', { name: 'Synced to 1 other page' })).toBeVisible();
		await expect(page).toHaveScreenshot('synced-copy-light.png', {
			...WINDOW,
			mask: changing(page)
		});

		await sidebar(page).getByRole('treeitem', { name: 'Promise', exact: true }).click();
		// The original with the caret in it, its frame and label showing
		const original = page.locator('.kk-block[data-kind="synced"]');
		await original.getByText('Walk before work.').click();
		await page.mouse.move(0, 0);
		await expect(original.getByRole('button', { name: 'Editing original' })).toBeVisible();
		await expect(page).toHaveScreenshot('synced-original-light.png', {
			...WINDOW,
			mask: changing(page)
		});
	});

	test('should draw bullets by depth, starting at • again in a callout and a column, light', async ({
		page,
		visual
	}) => {
		await visual.write(
			'Lists.md',
			[
				'- One',
				'  - Two',
				'    - Three',
				'      - Four',
				'',
				'> [!note] Beds',
				'>',
				'> - Cover the beds',
				'>   - With straw',
				'',
				'::::columns',
				':::column',
				'- Left',
				'  - Under it',
				':::',
				'',
				':::column',
				'Right',
				':::',
				'::::',
				''
			].join('\n')
		);
		visual.commit();
		await open(page, visual, 'Lists');
		const text = page.getByRole('textbox', { name: 'Page text' });
		await expect(text).toContainText('Under it');
		await expect(text).toHaveScreenshot('bullets-by-depth-light.png', SURFACE);
	});

	test('should draw a board, a list and a gallery', async ({ page, visual }) => {
		await open(page, visual, 'Reading list');
		for (const layout of ['Board', 'List', 'Gallery']) {
			await page.getByRole('button', { name: layout, exact: true }).click();
			await expect(page).toHaveScreenshot(`${layout.toLowerCase()}.png`, {
				...WINDOW,
				mask: changing(page)
			});
		}
	});

	test('should draw the page menu, the / menu and the block menu', async ({ page, visual }) => {
		await open(page, visual, 'Field notes');
		await page.getByRole('button', { name: 'Page actions' }).click();
		// The menu's foot says when the page was last edited
		await expect(popup(page)).toHaveScreenshot('page-menu.png', {
			...SURFACE,
			mask: [popup(page).getByText(/^You · /)]
		});
		await page.keyboard.press('Escape');

		await page.getByText('The right column.').click();
		await page.keyboard.press('End');
		await page.keyboard.press('Enter');
		await page.keyboard.type('/');
		await expect(page.getByRole('listbox').last()).toHaveScreenshot('slash-menu.png', SURFACE);
		await page.keyboard.press('Escape');

		await clickOnHover(
			page.getByText('Heading two', { exact: true }),
			page.getByRole('button', { name: 'Drag to move, click for block actions' }).first()
		);
		await expect(page.getByRole('dialog', { name: 'Block actions' })).toHaveScreenshot(
			'block-menu.png',
			{
				...SURFACE,
				// The menu's foot says when the block was last edited
				mask: [page.getByText(/^You · /)]
			}
		);
	});

	test('should draw the filter menu, a filter and the side peek', async ({ page, visual }) => {
		await open(page, visual, 'Reading list');
		await page.getByRole('button', { name: 'Filter', exact: true }).click();
		await expect(popup(page)).toHaveScreenshot('filter-menu.png', SURFACE);
		await page.getByRole('option', { name: 'Status' }).click();
		await expect(popup(page)).toHaveScreenshot('filter-rule.png', SURFACE);
		await page.keyboard.press('Escape');

		const row = page.getByRole('row').filter({ hasText: 'Piranesi' });
		await clickOnHover(row, row.getByRole('button', { name: 'Open', exact: true }));
		await expect(page.getByRole('complementary', { name: 'Side peek' })).toBeVisible();
		await expect(page).toHaveScreenshot('side-peek.png', { ...WINDOW, mask: changing(page) });
	});

	test('should draw the page panel docked beside a page, and beside a database in a narrow window', async ({
		page,
		visual
	}) => {
		await open(page, visual, 'Field notes');
		await blocksDrawn(page);
		await page.keyboard.press('Meta+Shift+i');
		const panel = page.getByRole('complementary', { name: 'Page panel' });
		await expect(panel.getByRole('list', { name: 'Page history' })).toBeVisible();
		// Info's times are the clock's at the run's start
		const times = [
			panel.getByRole('group', { name: 'Edited' }),
			panel.getByRole('group', { name: 'Created' })
		];
		await expect(page).toHaveScreenshot('page-panel-docked.png', {
			...WINDOW,
			mask: [...changing(page), ...times]
		});

		await sidebar(page).getByRole('treeitem', { name: 'Reading list', exact: true }).click();
		await expect(panel.getByLabel('Path reading-list')).toBeVisible();
		await page.setViewportSize({ width: 1000, height: 760 });
		await expect(page).toHaveScreenshot('page-panel-narrow.png', {
			...WINDOW,
			mask: [...changing(page), ...times]
		});
	});

	test('should draw ⌘K, Trash and Versions', async ({ page, visual }) => {
		await open(page, visual, 'Field notes');
		await page.keyboard.press('Meta+k');
		await expect(page.getByRole('dialog')).toHaveScreenshot('command-palette.png', SURFACE);
		await page.keyboard.press('Escape');

		await expect(await openTrash(page)).toHaveScreenshot('trash.png', SURFACE);
		await page.keyboard.press('Escape');

		await page.getByText('The left column.').click();
		await page.keyboard.press('End');
		await page.keyboard.type(' Edited.');
		await sidebarTab(page, 'Versions').click();
		await sidebar(page).getByRole('button', { name: 'Field notes', exact: true }).click();
		await expect(shownPane(page).getByText('Edited.')).toBeVisible();
		await expect(page).toHaveScreenshot('versions.png', { ...WINDOW, mask: changing(page) });
	});
});

/*
 * Settings › Components, each category whole, light and dark side by side, so a change to a token or a component shows
 * in the rulebook as well as where it is used. Inputs and Overlays hover a control and Tab to one, since their
 * pinned states leave hover and focus to the pointer and the keys.
 */
test.describe('visual components', { tag: '@visual' }, () => {
	const CATEGORIES = [
		'Foundations',
		'Inputs',
		'Overlays and menus',
		'Display',
		'Layout and shell',
		'Editor surfaces',
		'Database surfaces',
		'Composites'
	];

	for (const category of CATEGORIES) {
		test(`should draw Settings › Components: ${category}`, async ({ page, visual }) => {
			// One day, so the calendars show the same month
			await page.clock.setFixedTime(new Date('2026-12-04T10:00:00'));
			await visual.open(page);
			await page.keyboard.press('Meta+k');
			const palette = page.getByRole('dialog', { name: 'Search' });
			await palette
				.getByRole('textbox', { name: 'Search pages or type a command' })
				.fill(`Components: ${category}`);
			await palette.getByRole('option', { name: new RegExp(`^Components: ${category}`) }).click();
			const main = page.getByRole('main', { name: 'Settings: Components' });
			await expect(main.getByRole('heading', { name: category, exact: true })).toBeVisible();
			await expect(main.getByRole('region', { name: 'Dark' })).toBeVisible();
			await page.evaluate(() => document.fonts.ready);
			await drawn(page, category);

			// The window as tall as the category, so the shot holds all of it
			const height = await main.evaluate((element) => element.scrollHeight);
			await page.setViewportSize({ width: 1440, height: Math.min(height + 120, 12000) });
			const hovered = HOVERED[category];
			if (hovered != null) {
				await main
					.getByRole('region', { name: 'Light' })
					.getByRole('button', hovered)
					.first()
					.hover();
				await page.keyboard.press('Tab');
			}
			await expect(main).toHaveScreenshot(`components-${slug(category)}.png`, SURFACE);
		});
	}
});

// The control each category hovers before Tab moves focus on from where it is
const HOVERED: Record<string, { name: string; exact: true }> = {
	'Inputs': { name: 'Ghost', exact: true },
	'Overlays and menus': { name: 'Open menu', exact: true }
};

/** Waits for what a category loads after it shows: the emoji, a code block's colors */
async function drawn(page: Page, category: string): Promise<void> {
	const main = page.getByRole('main', { name: 'Settings: Components' });
	if (category === 'Inputs') {
		await expect(main.locator('[frimousse-emoji]:visible').first()).toBeVisible();
	}
	if (category === 'Editor surfaces') {
		await expect(main.locator('.kk-code-text span[style]').first()).toBeAttached();
	}
}

function slug(category: string): string {
	return category.toLowerCase().replaceAll(' ', '-');
}
