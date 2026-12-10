import type { Locator, Page } from '@playwright/test';
import {
	block,
	box,
	cell,
	changesList,
	editor,
	expect,
	expectStill,
	expectStillWhile,
	openDatabase,
	openPage,
	openRow,
	pointAt,
	showChanges,
	sidebar,
	sidebarTab,
	tabPane,
	test,
	windowTab,
	windowTabs
} from '../test';

/*
 * Size follows place, see docs/components.md: one suite holds the sizes the regions set, each read from the window's
 * own token rather than a number here, and that what a person does moves nothing they aren't moving
 */

// A token's value on the window, in pixels
function token(page: Page, name: string): Promise<number> {
	return page.evaluate(
		(property) =>
			Number.parseFloat(
				getComputedStyle(document.documentElement).getPropertyValue(property).trim()
			) ||
			// A token that is a `calc()` resolves through an element that takes it as a height
			(() => {
				const probe = document.createElement('div');
				probe.style.height = `var(${property})`;
				document.body.append(probe);
				const height = probe.getBoundingClientRect().height;
				probe.remove();
				return height;
			})(),
		name
	);
}

async function heightOf(locator: Locator): Promise<number> {
	return (await box(locator)).height;
}

// Interface size as the Settings slider sets it, on the window's root
async function setInterfaceSize(page: Page, scale: number): Promise<void> {
	await page.evaluate((value) => {
		document.documentElement.style.setProperty('--ui-scale', String(value));
	}, scale);
}

interface TSidebarAt {
	row: number;
	inset: number;
	label: number;
	icon: number;
	band: number;
	expectedRow: number;
	expectedLabel: number;
	expectedIcon: number;
}

test.describe('sizes by place', () => {
	for (const scale of [1, 1.3]) {
		test(`should size controls, fields and rows by their place at interface size ${String(scale)}`, async ({
			page,
			workspace
		}) => {
			await workspace.open(page);
			await workspace.write('Compost.md', 'Turn it weekly.\n');
			await setInterfaceSize(page, scale);
			const [bar, sidebarRow, menuRow, regular] = await Promise.all([
				token(page, '--step-control-large'),
				token(page, '--h-sidebar-row'),
				token(page, '--step-24'),
				token(page, '--step-control-regular')
			]);

			// A bar's plates and tabs, the band's and a page's header alike
			await expect.poll(() => heightOf(page.getByRole('button', { name: 'New tab' }))).toBe(bar);
			await expect.poll(() => heightOf(windowTabs(page).first())).toBe(bar);
			const pane = tabPane(page);
			await expect.poll(() => heightOf(pane.getByRole('button', { name: 'Page info' }))).toBe(bar);

			// A popup's rows, a menu's 24 wherever the menu opened from
			await pane.getByRole('button', { name: 'Page actions' }).click();
			const menu = page.getByRole('menu');
			await expect.poll(() => heightOf(menu.getByRole('menuitem').first())).toBe(menuRow);
			await page.keyboard.press('Escape');

			// The sidebar's search and rows, and Save version, at the sidebar's row
			await expect
				.poll(() => heightOf(sidebar(page).getByRole('button', { name: 'Search' })))
				.toBe(sidebarRow);
			await expect
				.poll(() => heightOf(sidebar(page).getByRole('treeitem').first()))
				.toBe(sidebarRow);
			await showChanges(page);
			await expect
				.poll(() => heightOf(sidebar(page).getByRole('button', { name: /^Save version/ })))
				.toBe(sidebarRow);

			// A pane's controls, the regular size, Theme's track among them
			await page.keyboard.press('Meta+Comma');
			await sidebar(page)
				.getByRole('navigation', { name: 'Settings sections' })
				.getByRole('button', { name: 'Appearance', exact: true })
				.click();
			await expect
				.poll(() =>
					heightOf(page.getByRole('main').getByRole('button', { name: 'Light', exact: true }))
				)
				.toBe(regular);
		});
	}

	test('should size the sidebar by the Mac’s sidebar size, its rows, labels and icons, and keep its bands and insets', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		const nav = sidebar(page);
		const row = nav.getByRole('treeitem').first();
		const section = nav.getByRole('button', { name: 'Pages', exact: true });
		const read = async (): Promise<TSidebarAt> => {
			const [rowBox, navBox] = await Promise.all([box(row), box(nav)]);
			const icon = await row.locator('svg, .icon-glyph').first().boundingBox();
			return {
				row: rowBox.height,
				inset: rowBox.x - navBox.x,
				label: await row.evaluate((el) => Number.parseFloat(getComputedStyle(el).fontSize)),
				icon: icon?.height ?? 0,
				band:
					(await section.evaluate((el) => el.parentElement?.getBoundingClientRect().height)) ?? 0,
				expectedRow: await token(page, '--h-sidebar-row'),
				expectedLabel: await token(page, '--sidebar-text'),
				expectedIcon: await token(page, '--icon-sidebar')
			};
		};
		const sizes: Partial<Record<'small' | 'medium' | 'large', TSidebarAt>> = {};
		for (const size of ['medium', 'small', 'large'] as const) {
			await page.evaluate((next) => {
				(
					window as unknown as { __kioku: { setSidebarSize: (s: string) => void } }
				).__kioku.setSidebarSize(next);
			}, size);
			await expect.poll(async () => (await read()).row).toBe((await read()).expectedRow);
			const at = await read();
			expect(at.label, size).toBe(at.expectedLabel);
			expect(at.icon, size).toBe(at.expectedIcon);
			sizes[size] = at;
		}
		const { small, medium, large } = sizes as Record<'small' | 'medium' | 'large', TSidebarAt>;
		expect(small.row).toBeLessThan(medium.row);
		expect(medium.row).toBeLessThan(large.row);
		expect(small.label).toBeLessThan(medium.label);
		expect(medium.label).toBeLessThan(large.label);
		expect(small.expectedIcon).toBeLessThan(large.expectedIcon);
		// A section's band and the selection's inset are the same at every size, as native's
		expect(new Set([small.band, medium.band, large.band]).size).toBe(1);
		expect(new Set([small.inset, medium.inset, large.inset]).size).toBe(1);
	});

	test('should keep ⌘K one size over results with long and short previews, and with none', async ({
		page,
		workspace
	}) => {
		// Wide enough for the preview beside the results, and a page long enough to fill it
		await page.setViewportSize({ width: 1600, height: 1000 });
		await workspace.open(page);
		await workspace.write(
			'Almanac.md',
			Array.from({ length: 60 }, (_, i) => `A line of the almanac, ${String(i + 1)}.`).join('\n\n')
		);
		const palette = page.getByRole('dialog', { name: 'Search' });
		const search = palette.getByRole('textbox', { name: 'Search pages or type a command' });
		await page.keyboard.press('Meta+k');
		await search.fill('a');
		const rows = palette.getByRole('option');
		await expect(palette.getByRole('option', { name: 'Almanac', exact: true })).toBeVisible();
		await expect(rows.nth(2)).toBeVisible();
		await expectStillWhile(page, { palette, search }, [
			...[0, 1, 2].map((index) => () => pointAt(rows.nth(index))),
			async () => {
				await search.fill('qqxjvz');
				await expect(palette.getByText('No results')).toBeVisible();
			}
		]);
	});

	test('should move nothing as the page panel switches between Info and Contents, or the sidebar between its modes', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		const pane = tabPane(page);
		await pane.getByRole('button', { name: 'Page info' }).click();
		const panel = page.getByRole('complementary', { name: 'Page panel' });
		const info = panel.getByRole('button', { name: 'Info', exact: true });
		const contents = panel.getByRole('button', { name: 'Contents', exact: true });
		await expect(contents).toBeVisible();
		await expectStill(page, { panel, info, contents }, () => contents.click());
		await expectStill(page, { panel, info, contents }, () => info.click());

		const search = sidebar(page).getByRole('button', { name: 'Search' });
		// The current mode's tab shows its name, so the tabs give it room; the bar they sit in stays
		const foot = sidebar(page).locator('footer');
		await expectStill(page, { search, foot }, () => sidebarTab(page, 'Workspace settings').click());
		await expectStill(page, { search, foot }, () => sidebarTab(page, 'Pages').click());
	});

	test('should move nothing around a peek as it switches between side and center', async ({
		page,
		workspace
	}) => {
		// Wide enough for the sidebar beside a page and the side peek
		await page.setViewportSize({ width: 1800, height: 900 });
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		await openRow(page, 'Piranesi');
		const side = page.getByRole('complementary', { name: 'Side peek' });
		await expect(side.getByRole('textbox', { name: 'Page title' })).toHaveText('Piranesi');
		// The center peek is modal, so what stays behind it is read past the accessibility tree it hides
		const hidden = { includeHidden: true };
		const still = {
			tab: page
				.getByRole('tablist', { name: 'Tabs', exact: true, ...hidden })
				.getByRole('tab', hidden)
				.first(),
			newTab: page.getByRole('button', { name: 'New tab', ...hidden }),
			search: page
				.getByRole('navigation', { name: 'Sidebar', ...hidden })
				.getByRole('button', { name: 'Search', ...hidden }),
			actions: page
				.locator('main [data-tab-pane]')
				.getByRole('button', { name: 'Page actions', ...hidden })
		};
		const switchTo = async (mode: string): Promise<void> => {
			await page.getByRole('button', { name: 'Switch peek mode' }).click();
			await page.getByRole('menuitemradio', { name: mode }).click();
		};
		await expectStill(page, still, async () => {
			await switchTo('Center peek');
			await expect(page.getByRole('dialog', { name: 'Center peek' })).toBeVisible();
		});
		await expectStill(page, still, async () => {
			await switchTo('Side peek');
			await expect(side).toBeVisible();
		});
	});

	test('should move nothing under the pointer over a capsule’s buttons and the window’s tabs', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		const tab = windowTabs(page).first();
		const newTab = page.getByRole('button', { name: 'New tab' });
		const pane = tabPane(page);
		const info = pane.getByRole('button', { name: 'Page info' });
		const actions = pane.getByRole('button', { name: 'Page actions' });
		await expectStillWhile(page, { tab, newTab, info, actions }, [
			() => pointAt(tab),
			() => pointAt(newTab),
			() => pointAt(info),
			() => pointAt(actions)
		]);

		// A capsule's hover is a plate inset in the capsule, its corner the capsule's less the inset
		const plate = await info.evaluate((button) => {
			const style = getComputedStyle(button);
			return { inset: style.borderTopWidth, clip: style.backgroundClip };
		});
		expect(plate.clip).toBe('padding-box');
		expect(Number.parseFloat(plate.inset)).toBeGreaterThan(0);
	});

	test('should keep Page and Markdown in place as a review switches between them', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await workspace.write('Compost.md', 'Turn it weekly.\n');
		await showChanges(page);
		await changesList(page).getByRole('button', { name: 'Compost', exact: true }).click();
		const modes = page.getByRole('tablist', { name: 'Show as' });
		const markdown = modes.getByRole('tab', { name: 'Markdown' });
		const pageTab = modes.getByRole('tab', { name: 'Page' });
		await expect(markdown).toBeVisible();
		await expectStill(page, { modes, markdown, pageTab }, () => markdown.click());
		await expectStill(page, { modes, markdown, pageTab }, () => pageTab.click());
	});
});

// An icon button's glyph as drawn: its box, its stroke and its color at rest
interface TGlyph {
	label: string;
	size: number;
	stroke: number;
	color: string;
	isAtRest: boolean;
}

// The glyph of every icon button inside `scope`
function glyphsIn(scope: Locator): Promise<TGlyph[]> {
	return scope.locator('[data-slot="icon-button"]').evaluateAll((buttons) =>
		buttons.flatMap((button) => {
			const svg = button.querySelector('svg');
			if (svg == null || button.getBoundingClientRect().width === 0) {
				return [];
			}
			const style = getComputedStyle(svg);
			// At rest: not hovered, pressed, open, selected or disabled by a pin or a state, and in no intent's color
			const isAtRest =
				button.closest('[data-pin]') == null &&
				!button.matches(
					':disabled, [data-disabled], [data-current], [data-popup-open], [class*="--intent-"]'
				);
			return [
				{
					label: button.getAttribute('aria-label') ?? '',
					size: svg.getBoundingClientRect().height,
					stroke: Number.parseFloat(style.strokeWidth),
					color: getComputedStyle(button).color,
					isAtRest
				}
			];
		})
	);
}

// A color role as drawn inside `scope`, such as `--muted`
function roleColor(scope: Locator, role: string): Promise<string> {
	return scope.evaluate((element, name) => {
		const probe = document.createElement('span');
		probe.style.color = `var(${name})`;
		element.append(probe);
		const color = getComputedStyle(probe).color;
		probe.remove();
		return color;
	}, role);
}

/*
 * The icons shown whose stroke isn't the one of their size: 2 at 12 and 14, 1.75 at 16 and 18, 1.5 at 20, see
 * `--icon-stroke`; a check's and a pop-up's 2.5 are a weight of their own
 */
async function wrongStrokes(page: Page, where: string): Promise<string[]> {
	const [xs, sm, base, lg, xl] = await Promise.all(
		['--icon-xs', '--icon-sm', '--icon-base', '--icon-lg', '--icon-xl'].map((name) =>
			token(page, name)
		)
	);
	const strokes = new Map([
		[xs, [2, 2.5]],
		[sm, [2, 2.5]],
		[base, [1.75]],
		[lg, [1.75]],
		[xl, [1.5]]
	]);
	const icons = await page.locator('svg.lucide').evaluateAll((svgs) =>
		svgs.flatMap((svg) => {
			const box = svg.getBoundingClientRect();
			// A spinner's box grows as it turns
			if (
				box.width === 0 ||
				box.bottom < 0 ||
				box.top > window.innerHeight ||
				svg.getAttribute('role') === 'status'
			) {
				return [];
			}
			const owner = svg.closest('[aria-label], button, [role]');
			return [
				{
					name: `${svg.getAttribute('class') ?? ''} in ${owner?.getAttribute('aria-label') ?? owner?.textContent?.slice(0, 24) ?? ''}`,
					size: Math.round(box.height),
					stroke: Number.parseFloat(getComputedStyle(svg).strokeWidth)
				}
			];
		})
	);
	return icons
		.filter((icon) => {
			const allowed = strokes.get(icon.size);
			return allowed != null && !allowed.includes(icon.stroke);
		})
		.map((icon) => `${where}: ${icon.name}, ${String(icon.size)} at ${String(icon.stroke)}`);
}

// A labeled button's gap between its leading icon and its label as drawn, and the gap its control size sets
interface TIconGap {
	label: string;
	drawn: number;
	recipe: number;
}

// Every button in `scope` that leads with an icon, an SVG or a page's icon, before its label
function iconGapsIn(scope: Locator): Promise<TIconGap[]> {
	return scope.locator('[data-slot="button"]').evaluateAll((buttons) =>
		buttons.flatMap((button) => {
			const icon = button.firstElementChild;
			if (
				icon == null ||
				!(icon.matches('svg') || icon.classList.contains('icon-glyph')) ||
				// A spinner's box grows as it turns
				icon.getAttribute('role') === 'status' ||
				button.getBoundingClientRect().width === 0
			) {
				return [];
			}
			// The label: the first text after the icon, a text node or an element's
			let text: Node | null = icon.nextSibling;
			while (text != null && (text.textContent ?? '').trim() === '') {
				text = text.nextSibling;
			}
			if (text == null) {
				return [];
			}
			const range = document.createRange();
			range.selectNodeContents(text);
			const start = range.getBoundingClientRect().left;
			const recipe = Number.parseFloat(getComputedStyle(button).getPropertyValue('--control-gap'));
			return [
				{
					label: (button.textContent ?? '').trim().slice(0, 24),
					drawn: Math.round(start - icon.getBoundingClientRect().right),
					recipe
				}
			];
		})
	);
}

test.describe('glyph recipes', () => {
	test('should draw every icon button in Settings › Components by one of the glyph recipes', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		const main = page.getByRole('main', { name: 'Settings: Components' });
		const palette = page.getByRole('dialog', { name: 'Search' });
		const [bar, base, mark] = await Promise.all([
			token(page, '--icon-lg'),
			token(page, '--icon-base'),
			token(page, '--icon-sm')
		]);
		let seen = 0;
		for (const category of ['Inputs', 'Overlays and menus', 'Layout and shell', 'Composites']) {
			await page.keyboard.press('Meta+k');
			await palette
				.getByRole('textbox', { name: 'Search pages or type a command' })
				.fill(`Components: ${category}`);
			await palette.getByRole('option', { name: new RegExp(`^Components: ${category}`) }).click();
			await expect(main.getByRole('heading', { name: category, exact: true })).toBeVisible();
			// Each theme's half, so a recipe's color is the theme's own
			for (const theme of ['Light', 'Dark']) {
				const half = main.getByRole('region', { name: theme });
				const [muted, ink, faint] = await Promise.all(
					['--muted', '--base-content', '--faint'].map((role) => roleColor(half, role))
				);
				// Bar glyph 18 muted, content tool 16 ink, row action 16 muted, all at 1.75; block tool 14 muted and disclosure
				// 14 faint at 2
				const recipes = [
					{ size: bar, stroke: 1.75, colors: [muted] },
					{ size: base, stroke: 1.75, colors: [ink, muted] },
					{ size: mark, stroke: 2, colors: [faint, muted] }
				];
				const glyphs = await glyphsIn(half);
				seen += glyphs.length;
				for (const glyph of glyphs) {
					const where = `${category}, ${theme}: ${glyph.label}`;
					const recipe = recipes.find(
						(candidate) => candidate.size === glyph.size && candidate.stroke === glyph.stroke
					);
					expect(recipe, where).toBeDefined();
					if (glyph.isAtRest) {
						expect(recipe?.colors, where).toContain(glyph.color);
					}
				}
			}
		}
		expect(seen).toBeGreaterThan(0);
	});

	test('should keep one gap between a button’s icon and its label, its control size’s, in Settings › Components and the breadcrumb', async ({
		page,
		workspace
	}) => {
		// A page's crumb, its icon a page's
		await openPage(page, workspace, 'Garden', 'Beds and paths.\n');
		const crumbs = page.getByRole('navigation', { name: 'Breadcrumb' });
		await expect(crumbs.getByRole('button', { name: 'Garden' })).toBeVisible();
		const gaps = await iconGapsIn(crumbs);

		const main = page.getByRole('main', { name: 'Settings: Components' });
		const palette = page.getByRole('dialog', { name: 'Search' });
		await page.setViewportSize({ width: 1440, height: 6000 });
		for (const category of ['Inputs', 'Layout and shell', 'Composites']) {
			await page.keyboard.press('Meta+k');
			await palette
				.getByRole('textbox', { name: 'Search pages or type a command' })
				.fill(`Components: ${category}`);
			await palette.getByRole('option', { name: new RegExp(`^Components: ${category}`) }).click();
			await expect(main.getByRole('heading', { name: category, exact: true })).toBeVisible();
			await expect(main.getByRole('region', { name: 'Dark' }).first()).toBeVisible();
			gaps.push(...(await iconGapsIn(main)));
		}

		expect(gaps.length).toBeGreaterThan(5);
		const off = gaps.filter((gap) => Math.abs(gap.drawn - gap.recipe) > 0.5);
		expect(off).toEqual([]);
	});

	test('should draw a split button’s arrow in the middle of its part, as Notion’s', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await openDatabase(page, 'Reading list');
		const toggle = page.getByRole('button', { name: 'Choose a template' });
		const [part, arrow] = await Promise.all([box(toggle), box(toggle.locator('svg'))]);
		const left = arrow.x - part.x;
		const right = part.x + part.width - (arrow.x + arrow.width);
		// The divider is on its left
		expect(Math.abs(left - right)).toBeLessThanOrEqual(1);
	});

	test('should draw a page’s icon one size in its crumb and its tab', async ({
		page,
		workspace
	}) => {
		await openPage(page, workspace, 'Garden', '---\nicon: 🌱\n---\n\nBeds and paths.\n');
		const crumb = page
			.getByRole('navigation', { name: 'Breadcrumb' })
			.getByRole('button', { name: 'Garden' })
			.locator('.icon-glyph');
		const tab = windowTab(page, 'Garden').locator('.icon-glyph');
		await expect(crumb).toBeVisible();
		const [inCrumb, inTab] = await Promise.all([box(crumb), box(tab)]);
		expect(inCrumb.height).toBe(inTab.height);
		expect(inCrumb.height).toBe(await token(page, '--icon-row'));
	});

	test('should draw every icon in Settings › Components at the stroke that goes with its size', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		const main = page.getByRole('main', { name: 'Settings: Components' });
		const palette = page.getByRole('dialog', { name: 'Search' });
		// Tall, so each category shows whole
		await page.setViewportSize({ width: 1440, height: 6000 });
		const wrong: string[] = [];
		for (const category of ['Inputs', 'Overlays and menus', 'Display', 'Layout and shell']) {
			await page.keyboard.press('Meta+k');
			await palette
				.getByRole('textbox', { name: 'Search pages or type a command' })
				.fill(`Components: ${category}`);
			await palette.getByRole('option', { name: new RegExp(`^Components: ${category}`) }).click();
			await expect(main.getByRole('heading', { name: category, exact: true })).toBeVisible();
			await expect(main.getByRole('region', { name: 'Dark' }).first()).toBeVisible();
			wrong.push(...(await wrongStrokes(page, category)));
		}
		expect(wrong).toEqual([]);
	});

	test('should draw a table’s column headers and a new tab’s ways to start at the stroke of their icons’ size', async ({
		page,
		playground
	}) => {
		await playground.open(page);
		await openDatabase(page, 'People');
		await expect(page.getByRole('columnheader').first()).toBeVisible();
		const wrong = await wrongStrokes(page, 'table');
		await page.keyboard.press('Meta+t');
		await expect(page.getByRole('group', { name: 'Quick actions' })).toBeVisible();
		wrong.push(...(await wrongStrokes(page, 'new tab')));
		expect(wrong).toEqual([]);
	});

	test('should draw a sidebar row’s ⋯ no larger and no heavier than the row’s icon', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await workspace.write('Compost.md', 'Turn it weekly.\n');
		const row = sidebar(page).getByRole('treeitem', { name: 'Compost' });
		await pointAt(row);
		const more = row.getByRole('button', { name: 'More' });
		await expect(more).toBeVisible();
		const [icon, action] = await Promise.all([
			row
				.locator('svg')
				.first()
				.evaluate((svg) => ({
					size: svg.getBoundingClientRect().height,
					stroke: Number.parseFloat(getComputedStyle(svg).strokeWidth)
				})),
			more.locator('svg').evaluate((svg) => ({
				size: svg.getBoundingClientRect().height,
				stroke: Number.parseFloat(getComputedStyle(svg).strokeWidth)
			}))
		]);
		expect(action.size).toBeLessThanOrEqual(icon.size);
		expect(action.stroke).toBeLessThanOrEqual(icon.stroke);
	});
});

/** A bar's height and corner, and its buttons' plates, the box less the inset `group-plate` draws them at */
async function barShape(
	bar: Locator,
	button: Locator
): Promise<{ height: number; radius: string; plate: number }> {
	await expect(bar).toBeVisible();
	const [height, radius, plate] = await Promise.all([
		heightOf(bar),
		bar.evaluate((element) => getComputedStyle(element).borderTopLeftRadius),
		button.evaluate((element) => {
			const style = getComputedStyle(element);
			return (
				element.getBoundingClientRect().height -
				Number.parseFloat(style.borderTopWidth) -
				Number.parseFloat(style.borderBottomWidth)
			);
		})
	]);
	return { height, radius, plate };
}

/** An icon button's glyph at rest: its size and color */
async function glyphOf(button: Locator): Promise<{ size: number; color: string }> {
	return button.locator('svg').evaluate((svg) => ({
		size: svg.getBoundingClientRect().height,
		color: getComputedStyle(svg).color
	}));
}

test.describe('menu glyphs', () => {
	test('should draw a menu’s glyphs in the secondary color, as a content toolbar’s', async ({
		page,
		workspace
	}) => {
		await openPage(page, workspace, 'Note', 'Water the tomatoes.\n');
		await editor(page).getByText('Water the tomatoes').click();
		await page.keyboard.press('Meta+/');
		const row = page.getByRole('option', { name: 'Duplicate' });
		await expect(row.locator('svg').first()).toHaveCSS(
			'color',
			await roleColor(page.locator('html'), '--muted')
		);
	});
});

test.describe('one bar', () => {
	test('should draw the selection bar, a block’s and a cover’s tools and the rows’ floating bar as one bar, a regular control’s: one height, corner and plate, a block’s tools smaller and quieter', async ({
		page,
		playground
	}) => {
		await playground.open(page);
		const [height, plate] = await Promise.all([
			token(page, '--h-toolbar'),
			token(page, '--step-control-regular')
		]);
		const expected = { height, plate };

		// Over selected text
		await openPage(
			page,
			playground,
			'Bar',
			'---\ntitle: Bar\ncover: sand\n---\nWater the tomatoes early.\n\n```python\nprint(1)\n```\n'
		);
		await editor(page)
			.getByText('Water the tomatoes')
			.dblclick({ position: { x: 90, y: 10 } });
		const format = page.getByRole('toolbar', { name: 'Format text' });
		const selection = await barShape(format, format.getByRole('button', { name: 'Bold' }));
		expect(selection).toMatchObject(expected);
		const overText = await glyphOf(format.getByRole('button', { name: 'Bold' }));
		await page.keyboard.press('Escape');

		// A block's tools
		const code = block(page, 'code');
		await code.locator('code').hover();
		const tools = code.getByRole('toolbar', { name: 'Block tools' });
		await expect(tools).toHaveCSS('opacity', '1');
		const blockTools = await barShape(tools, tools.getByRole('button', { name: 'Copy code' }));
		expect(blockTools).toMatchObject(expected);
		const copy = tools.getByRole('button', { name: 'Copy code' });
		const overBlock = await glyphOf(copy);
		const [base, small, ink, muted] = await Promise.all([
			token(page, '--icon-base'),
			token(page, '--icon-sm'),
			roleColor(page.locator('html'), '--base-content'),
			roleColor(page.locator('html'), '--muted')
		]);
		expect(overText).toEqual({ size: base, color: ink });
		expect(overBlock).toEqual({ size: small, color: muted });
		// A button's box is as wide as the bar is tall
		expect((await box(copy)).width).toBe(height);

		// A cover's
		await page.locator('[data-page-cover]').hover();
		const cover = page.getByRole('toolbar', { name: 'Cover' });
		await expect(cover).toHaveCSS('opacity', '1');
		const coverBar = await barShape(cover, cover.getByRole('button', { name: 'Change cover' }));
		expect(coverBar).toMatchObject(expected);

		// The rows' floating bar at the page's foot
		await openDatabase(page, 'People');
		await (await cell(page, 'Ada Example', 'Organization')).click();
		await page.keyboard.press('Escape');
		await expect(page.getByRole('grid', { name: 'Pages' })).toBeFocused();
		await page.keyboard.press('Escape');
		const rows = page.getByRole('toolbar', { name: 'Selected pages' });
		const floating = await barShape(rows, rows.getByRole('button', { name: 'Move to Trash' }));
		expect(floating).toMatchObject(expected);

		expect(
			new Set([selection, blockTools, coverBar, floating].map(({ radius }) => radius)).size
		).toBe(1);
	});
});
