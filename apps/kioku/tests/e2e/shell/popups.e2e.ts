import type { Locator } from '@playwright/test';
import {
	box,
	budget,
	clickOnHover,
	editor,
	expect,
	openDatabase,
	openPage,
	openPalette,
	openRow,
	openTrash,
	pointAt,
	rowHandle,
	settled,
	showsWholeRows,
	sidebar,
	tableRow,
	test,
	windowTabs
} from '../test';

test.describe('popups', () => {
	test('should end every list that scrolls in a popup on a whole row, the / menu above its foot and an option picker above Edit property', async ({
		page,
		playground
	}) => {
		const scrolls = (list: Locator): Promise<boolean> =>
			list.evaluate((element) => element.scrollHeight > element.clientHeight + 1);

		// The / menu, cut by the room below the line or its own height, its rows scrolling above its Close menu foot
		await openPage(page, playground, 'Garden', 'Beans by the fence.\n');
		await editor(page).getByText('Beans by the fence.').click();
		await page.keyboard.press('End');
		await page.keyboard.press('Enter');
		const blocks = page.getByRole('listbox', { name: 'Blocks' });
		for (const height of [560, 640, 720, 900]) {
			await page.setViewportSize({ width: 1280, height });
			await page.keyboard.type('/');
			await expect(blocks).toBeVisible();
			expect(await scrolls(blocks)).toBe(true);
			await expect.poll(() => showsWholeRows(page.locator('[data-slash-menu]'))).toBe(true);
			// Still whole as its rows change with what is typed
			await page.keyboard.type('h');
			await expect.poll(() => showsWholeRows(page.locator('[data-slash-menu]'))).toBe(true);
			await page.keyboard.press('Escape');
			await expect(blocks).toBeHidden();
			await page.keyboard.press('Backspace');
			await page.keyboard.press('Backspace');
		}

		// A select's options, cut by the window below its cell, above the picker's Edit property
		await page.setViewportSize({ width: 1280, height: 560 });
		await sidebar(page)
			.getByRole('tree', { name: 'Pages' })
			.getByRole('treeitem', { name: 'Property types' })
			.click();
		await tableRow(page, 'Everything filled').locator('[data-property="Size"]').click();
		const options = page
			.getByRole('listbox')
			.filter({ has: page.getByRole('option', { name: 'Gray' }) });
		await expect(options).toBeVisible();
		expect(await scrolls(options)).toBe(true);
		await expect
			.poll(() => showsWholeRows(page.locator('[data-slot="popover"]').last()))
			.toBe(true);
	});

	test('should keep the caret, or the blocks selected, where they were on a click outside a menu', async ({
		page,
		workspace
	}) => {
		await openPage(page, workspace, 'Garden', 'Beans by the fence.\n\nPeas too.\n');
		const line = editor(page).getByText('Beans by the fence.');
		const main = await box(page.getByRole('main'));
		const clickBlank = (): Promise<void> =>
			page.mouse.click(main.x + main.width / 2, main.y + main.height - 40);

		await line.click();
		await page.keyboard.press('End');
		// Trash opens from a menu, which had focus as it opened and is gone as it closes
		await openTrash(page);
		await settled(page);
		await clickBlank();
		await expect(editor(page)).toBeFocused();
		await page.keyboard.type(' Tall ones.');
		await expect(editor(page).getByText('Beans by the fence. Tall ones.')).toBeVisible();

		await page.keyboard.press('Meta+/');
		const menu = page.getByRole('listbox', { name: 'Block actions' });
		await expect(menu).toBeVisible();
		await settled(page);
		await clickBlank();
		await expect(menu).toBeHidden();
		await page.keyboard.press('Backspace');
		await expect.poll(() => workspace.read('Garden.md')).toContain('Peas too.');
		await expect(editor(page).getByText('Beans by the fence.')).toHaveCount(0);
	});

	test('should open and close every popup by one motion, the same on each open, showing from its first frame: a menu, the block menu, ⌘K, the / menu and the center peek', async ({
		page,
		workspace
	}) => {
		const schema = 'reading-list/database.yaml';
		await workspace.write(
			schema,
			(await workspace.read(schema)).replace(
				'- name: All books',
				'- name: All books\n    open: center_peek'
			)
		);
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Welcome' }).click();
		await expect(editor(page)).toContainText('a plain file in a folder you own');
		// Records each popup's motion as it starts, read from its animations, so the timings hold on a loaded run, where
		// frames come late
		await page.evaluate(() => {
			const log: { phase: string; slot: string; ms: number[]; at: number }[] = [];
			// Each popup's opacity on its first frame, which shows it already, as a native menu's
			const first: { slot: string; opacity: number }[] = [];
			Object.assign(window, { __motion: { log, first } });
			const POPUPS =
				'[data-slot=popover], [data-slot=dialog], [data-slot=popup-surface], [data-slot=center-peek]';
			const durations = (element: Element): number[] =>
				element.getAnimations().map((a) => Number(a.effect?.getComputedTiming().duration ?? 0));
			const note = (phase: string, element: Element): void => {
				const slot = element.getAttribute('data-slot') ?? '';
				// A copy taken out in the moment it came, as a popup mounts anew in its place, never showed
				if (slot !== '' && element.isConnected) {
					log.push({ phase, slot, ms: durations(element), at: performance.now() });
				}
			};
			new MutationObserver((records) => {
				for (const record of records) {
					const target = record.target as Element;
					if (
						record.attributeName === 'data-starting-style' &&
						!target.hasAttribute(record.attributeName)
					) {
						note('open', target);
					} else if (
						record.attributeName === 'data-ending-style' &&
						target.hasAttribute(record.attributeName)
					) {
						note('close', target);
					}
					for (const added of record.addedNodes) {
						const popups =
							added instanceof Element ? [added, ...added.querySelectorAll(POPUPS)] : [];
						for (const popup of popups.filter((element) => element.matches(POPUPS))) {
							requestAnimationFrame(() =>
								first.push({
									slot: popup.getAttribute('data-slot') ?? '',
									opacity: Number(getComputedStyle(popup).opacity)
								})
							);
						}
						if (added instanceof Element && added.matches('[data-slot=popup-surface]')) {
							note('open', added);
						} else if (added instanceof Element && added.matches('[data-slot=popup-leaving]')) {
							note('close', added);
						}
					}
				}
			}).observe(document.body, {
				subtree: true,
				childList: true,
				attributes: true,
				attributeFilter: ['data-starting-style', 'data-ending-style']
			});
		});

		// Settled, so a close doesn't reverse an open still on its way, nor an open a close, which CSS shortens
		const settled = (): Promise<void> =>
			expect
				.poll(() =>
					page.evaluate(
						() =>
							document
								.getAnimations()
								.filter(
									(a) => (a.effect as KeyframeEffect | null)?.target?.closest('[data-slot]') != null
								)
								.filter((a) => a.playState === 'running').length
					)
				)
				.toBe(0);

		// The page's menu twice, the second time as the first, then ⌘K, a dialog, each closed with Escape
		const menu = page.getByRole('menu');
		for (let i = 0; i < 2; i++) {
			await page.getByRole('button', { name: 'Page actions' }).click();
			await expect(menu).toBeVisible();
			await settled();
			await page.keyboard.press('Escape');
			await expect(menu).toBeHidden();
			await settled();
		}
		// The block menu, which keeps its popup while it fades out as every popup does
		await clickOnHover(
			editor(page).getByText('a plain file in a folder you own'),
			page.getByRole('button', { name: 'Drag to move, click for block actions' })
		);
		const blockMenu = page.getByRole('listbox', { name: 'Block actions' });
		await expect(blockMenu).toBeVisible();
		await settled();
		// Its search changes the menu, not its popup, which stays as it is
		const popup = await blockMenu.elementHandle();
		await page.keyboard.type('dup');
		await expect(blockMenu.getByRole('option')).toHaveText([/^Duplicate/]);
		expect(await popup?.evaluate((element) => element.isConnected)).toBe(true);
		await settled();
		await page.keyboard.press('Escape');
		await expect(blockMenu).toBeHidden();
		await settled();
		const palette = page.getByRole('dialog', { name: 'Search' });
		await page.keyboard.press('Meta+k');
		await expect(palette).toBeVisible();
		await settled();
		await page.keyboard.press('Escape');
		await expect(palette).toBeHidden();
		// The / menu, placed by hand at the caret, fades out from a copy of it as it unmounts
		await editor(page).getByText('a plain file in a folder you own').click();
		await page.keyboard.press('End');
		await page.keyboard.press('Enter');
		await page.keyboard.type('/');
		await expect(page.getByRole('listbox', { name: 'Blocks' })).toBeVisible();
		await settled();
		await page.keyboard.press('Escape');
		await expect(page.getByRole('listbox', { name: 'Blocks' })).toBeHidden();
		// The center peek, a dialog over the whole window, opened by a click as by the keys
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		await openRow(page, 'Piranesi');
		const center = page.getByRole('dialog', { name: 'Center peek' });
		await expect(center).toBeVisible();
		await settled();
		await page.keyboard.press('Escape');
		await expect(center).toBeHidden();
		await settled();

		const { log, first } = await page.evaluate(
			() =>
				(
					window as unknown as {
						__motion: {
							log: { phase: string; slot: string; ms: number[] }[];
							first: { slot: string; opacity: number }[];
						};
					}
				).__motion
		);
		const motion = (phase: string): { slot: string; ms: number }[] =>
			log
				.filter((entry) => entry.phase === phase)
				.map((entry) => ({ slot: entry.slot, ms: Math.max(0, ...entry.ms) }));
		const opens = motion('open');
		const closes = motion('close');
		console.log('overlay motion', JSON.stringify({ opens, closes }));
		// Every open and close faded, the menu's second as its first, and all by one rule: in by about 100ms, out by 80
		const slots = (moved: { slot: string }[]): string[] => [...new Set(moved.map((m) => m.slot))];
		expect(opens.filter((o) => o.slot === 'popover')).toHaveLength(3);
		expect(closes.filter((c) => c.slot === 'popover')).toHaveLength(3);
		// No popup spends its first frame unseen
		expect(first.filter((f) => f.opacity === 0)).toEqual([]);
		expect(slots(opens)).toEqual(['popover', 'dialog', 'popup-surface', 'center-peek']);
		expect(slots(closes)).toEqual(['popover', 'dialog', 'popup-leaving', 'center-peek']);
		expect(new Set(opens.map((o) => o.ms)).size).toBe(1);
		expect(new Set(closes.map((c) => c.ms)).size).toBe(1);
		expect(opens[0]?.ms).toBeGreaterThan(0);
		expect(opens[0]?.ms).toBeLessThanOrEqual(100);
		expect(closes[0]?.ms).toBeGreaterThan(0);
		expect(closes[0]?.ms).toBeLessThanOrEqual(80);
	});

	test('should open a dialog from ⌘K with focus on itself, ringing nothing until Tab moves into it', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await openPalette(page, 'Connect an agent');
		await page.keyboard.press('Enter');
		const dialog = page.getByRole('dialog', { name: 'Connect an agent' });
		await expect(dialog).toBeFocused();
		await page.keyboard.press('Tab');
		await expect(dialog.getByRole('switch', { name: /Read only/ })).toBeFocused();
		await page.keyboard.press('Escape');
		await expect(dialog).toBeHidden();
	});

	test('should leave no keyboard ring where the pointer acted, and give a menu opened from the keys its ring back', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		const tree = sidebar(page).getByRole('tree', { name: 'Pages' });
		const ringed = page.locator(':focus-visible');
		await tree.getByRole('treeitem', { name: 'Welcome' }).click();
		await expect(ringed).toHaveCount(0);

		// A row reached by the keys shows its ring, and a ⌘-click on it opens it in a tab and leaves no ring at rest
		await page.keyboard.press('ArrowDown');
		const row = page.locator(':focus');
		const name = (await row.getAttribute('aria-label')) ?? '';
		await expect(ringed).toHaveCount(1);
		await tree.getByRole('treeitem', { name, exact: true }).click({ modifiers: ['Meta'] });
		await expect(windowTabs(page)).toHaveCount(2);
		await expect(ringed).toHaveCount(0);

		// The row's menu opened from the keys gives the row its ring back as Escape closes it
		await tree.getByRole('treeitem', { name, exact: true }).focus();
		await page.keyboard.press('ArrowUp');
		await page.keyboard.press('ArrowDown');
		await expect(ringed).toHaveCount(1);
		await page.keyboard.press('Shift+F10');
		await expect(page.getByRole('menu')).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(page.getByRole('menu')).toBeHidden();
		await expect(tree.getByRole('treeitem', { name, exact: true })).toBeFocused();
		await expect(ringed).toHaveCount(1);

		// A select opened and closed with the pointer leaves no ring, whether a value is picked or Escape closes it
		await page.keyboard.press('Meta+,');
		const select = page.getByRole('combobox', { name: 'Open on start' });
		for (const close of ['pick', 'Escape'] as const) {
			await select.click();
			const options = page.getByRole('option');
			await expect(options.first()).toBeVisible();
			if (close === 'pick') {
				await options.last().click();
			} else {
				await page.keyboard.press('Escape');
			}
			await expect(options.first()).toBeHidden();
			await expect(ringed).toHaveCount(0);
		}
	});

	test(
		'should show a tooltip soon after the pointer rests on its button, as Notion’s, and a neighbor’s at once, as macOS’s',
		{ tag: '@budget' },
		async ({ page, workspace }) => {
			await openPage(page, workspace, 'Garden', 'Beans by the fence.\n');
			await editor(page).getByText('Beans by the fence.').dblclick();
			const toolbar = page.getByRole('toolbar', { name: 'Format text' });
			const tip = (name: string): Locator =>
				page.locator('[data-slot="tooltip"]', { hasText: name });

			// About Notion's 180ms, where 500ms made the gutter and the toolbars feel slow
			await pointAt(toolbar.getByRole('button', { name: 'Bold' }));
			await expect(tip('Bold')).toBeVisible(budget(400));
			// Warm, the neighbor's swaps in at once
			await pointAt(toolbar.getByRole('button', { name: 'Italic' }));
			await expect(tip('Italic')).toBeVisible(budget(120));
			await expect(tip('Bold')).toBeHidden();
		}
	);

	test('should leave no hover plate on a trigger closed with Escape while the pointer rests on it, until the pointer moves', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		const filter = page.getByRole('button', { name: 'Filter', exact: true });
		const plate = (): Promise<string> =>
			filter.evaluate((element) => getComputedStyle(element).backgroundColor);
		const rest = await plate();
		await filter.hover();
		await expect.poll(plate).not.toBe(rest);
		// Read once the plate's fade ended, not partway, which a loaded run can catch
		await filter.evaluate(async (element) => {
			await Promise.all(element.getAnimations().map((animation) => animation.finished));
		});
		const hovered = await plate();

		// eslint-disable-next-line e2e/hover-then-click -- Filter shows without a hover, hovered for its plate
		await filter.click();
		await expect(filter).toHaveAttribute('aria-expanded', 'true');
		await page.keyboard.press('Escape');
		await expect(filter).toHaveAttribute('aria-expanded', 'false');
		await expect.poll(plate).toBe(rest);

		// The pointer moving on it brings its hover back
		const box = await filter.boundingBox();
		await page.mouse.move((box?.x ?? 0) + 4, (box?.y ?? 0) + 4);
		await expect.poll(plate).toBe(hovered);
	});

	test('should close a popup from a second press on its trigger, every kind of trigger, leaving it unpressed, as Notion does', async ({
		page,
		workspace
	}) => {
		// Ten triggers, each opened and closed
		test.slow();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		await expect(page.getByRole('heading', { name: 'Reading list' })).toBeVisible();
		const popups = page.locator(
			'[data-slot="popover"]:visible, [data-slot="menu"]:visible, [role="dialog"][aria-label="Block actions"]:visible'
		);
		// Matches Notion: the first press opens it, the second where the trigger is closes it, it stays closed, and the
		// trigger shows no longer pressed. The second press goes where a person's would, also where the open popup
		// keeps a trigger shown on hover from being hovered, as a row's handle.
		const pressTwice = async (name: string, trigger: Locator): Promise<void> => {
			const { x, y, width, height } = await box(trigger);
			await trigger.click();
			await expect(popups, `${name} opens`).toHaveCount(1);
			await page.mouse.click(x + width / 2, y + height / 2);
			await expect(popups, `${name} closes`).toHaveCount(0);
			await settled(page);
			await expect(popups, `${name} stays closed`).toHaveCount(0);
			await expect(page.locator('[data-popup-open]:visible'), `${name} unpressed`).toHaveCount(0);
		};

		// The view's toolbar
		for (const name of ['Filter', 'Sort', 'View settings', 'Add a view']) {
			await pressTwice(name, page.getByRole('button', { name, exact: true }));
		}
		await pressTwice('New ▾', page.getByRole('button', { name: 'Choose a template' }));
		// A column's property menu; a cell's picker opens over the cell, so the cell is no trigger to press again
		await pressTwice('Status column', page.getByRole('columnheader', { name: 'Status' }));
		// A row's handle, shown on hover
		await pressTwice('row handle', await rowHandle(page, 'Piranesi'));
		// A row's Open, shown on hover: on the row the peek shows it reads Close and closes it
		const row = tableRow(page, 'Piranesi');
		await clickOnHover(row, row.getByRole('button', { name: 'Open', exact: true }));
		const peek = page.getByRole('complementary', { name: 'Side peek' });
		await expect(peek, 'row Open opens').toBeVisible();
		// The peek takes its room beside the table, which can move the row's chip, so the second press finds it again
		await clickOnHover(row, row.getByRole('button', { name: 'Close', exact: true }));
		await expect(peek, 'row Close closes').toBeHidden();
		await settled(page);
		await expect(peek, 'row peek stays closed').toBeHidden();
		await expect(row.getByRole('button', { name: 'Open', exact: true })).toBeVisible();

		// A block's handle and the sidebar's ⋯, both shown on hover
		const item = sidebar(page).getByRole('treeitem', { name: 'Welcome', exact: true });
		await item.click();
		await editor(page).getByText('Everything here is a plain file').hover();
		await pressTwice(
			'block handle',
			page.getByRole('button', { name: 'Drag to move, click for block actions' })
		);
		await item.hover();
		await pressTwice('sidebar ⋯', item.getByRole('button', { name: 'More' }));
	});

	// A page whose view sits below forty lines, and whose caret stays in its third, so whatever gives focus back to the
	// page as a popup closes would scroll it away from the view
	const lines = (from: number): string =>
		Array.from({ length: 40 }, (_, at) => `Line ${from + at} of the page.\n`).join('\n');
	const text = `${lines(0)}\n\`\`\`kioku.view\ndatabase: Reading list\nview: All books\n\`\`\`\n\n\`\`\`js\nlet a = 1;\n\`\`\`\n\n${lines(40)}`;

	for (const place of ['page', 'side_peek', 'center_peek'] as const) {
		const name = { page: 'a page', side_peek: 'the side peek', center_peek: 'the center peek' }[
			place
		];
		test(`should scroll nothing as a popup opens and closes in ${name}, whichever popup and however it closes`, async ({
			page,
			workspace
		}) => {
			test.slow();
			const database = 'reading-list/database.yaml';
			const mode = place === 'center_peek' ? 'center_peek' : 'side_peek';
			await workspace.write(
				database,
				(await workspace.read(database)).replace('- name: All books', `$&\n    open: ${mode}`)
			);
			await workspace.write(
				'reading-list/piranesi.md',
				`---\ntitle: Piranesi\nicon: 🌊\n---\n\n${text}`
			);
			await openPage(
				page,
				workspace,
				'Garden plan',
				`---\ntitle: Garden plan\nicon: 🌱\n---\n\n${text}`,
				'garden-plan.md'
			);
			if (place !== 'page') {
				await openDatabase(page, 'Reading list');
				await openRow(page, 'Piranesi');
			}
			// Hidden from the accessibility tree under a dialog, which scrolls it no more than another popup
			const includeHidden = true;
			const scope = {
				page: page.getByRole('main', { includeHidden }),
				side_peek: page.getByRole('complementary', { name: 'Side peek', includeHidden }),
				center_peek: page.getByRole('dialog', { name: 'Center peek', includeHidden })
			}[place];
			const pageText = scope.getByRole('textbox', { name: 'Page text', includeHidden });
			const line = (at: number): Locator =>
				pageText.getByText(`Line ${at} of the page.`, { exact: true });
			const button = (label: string): Locator =>
				scope.getByRole('button', { name: label, exact: true }).first();
			const scrollTop = (): Promise<number> =>
				pageText.evaluate((element) => {
					let pane: Element | null = element;
					while (pane != null && !/auto|scroll/.test(getComputedStyle(pane).overflowY)) {
						pane = pane.parentElement;
					}
					return pane?.scrollTop ?? -1;
				});
			const popups = page.locator(
				'[data-slot="popover"]:visible, [data-slot="menu"]:visible, [data-slot="select-popup"]:visible, [data-slot="dialog"]:visible, [role="dialog"][aria-label="Block actions"]:visible, [role="listbox"]:visible'
			);

			const view = button('View settings');
			const viewSettings = { open: () => view.click(), from: view };
			const ways: Record<string, (from: Locator | undefined) => Promise<void>> = {
				'its button': async (from) => from?.click(),
				'Escape': async () => {
					// A popup's own popup closes first
					while ((await popups.count()) > 0) {
						await page.keyboard.press('Escape');
						await settled(page);
					}
				},
				'×': () => popups.getByRole('button', { name: 'Close' }).first().click(),
				'a click outside': async () => {
					// An empty part of the bar over the page, which no popup covers
					const bar = await box(scope);
					const y = bar.y + 22;
					const x = await page.evaluate(
						([from, to, at]) => {
							for (let x = to; x > from; x -= 8) {
								const hit = document.elementFromPoint(x, at);
								if (hit?.closest('button, a, [data-slot="popover"], [data-slot="menu"]') == null) {
									return x;
								}
							}
							return from;
						},
						[bar.x + bar.width / 4, bar.x + (bar.width * 3) / 4, y] as const
					);
					await page.mouse.click(x, y);
				}
			};
			/** Opens a popup with the caret in `caret` and `at` in view, and closes it each of `closings` */
			const check = async (
				popup: string,
				open: () => Promise<void>,
				closings: string[],
				{
					from,
					caret = 2,
					near = 39,
					at = view
				}: { from?: Locator; caret?: number; near?: number; at?: Locator } = {}
			): Promise<void> => {
				for (const closing of closings) {
					await line(caret).click();
					// A view shows its parts once it is near what shows
					await line(near).scrollIntoViewIfNeeded();
					await at.evaluate((element) => element.scrollIntoView({ block: 'center' }));
					await settled(page);
					const before = await scrollTop();
					await open();
					await expect(popups.first(), popup).toBeVisible();
					await settled(page);
					const opened = await scrollTop();
					await ways[closing]?.(from);
					await expect(popups, `${popup} by ${closing}`).toHaveCount(0);
					await settled(page);
					expect(
						{ opened, closed: await scrollTop() },
						`Where the page is scrolled to as ${popup} opens, and closes by ${closing}`
					).toEqual({ opened: before, closed: before });
				}
			};

			// A view's popover, a select and a menu in it, and its picker and dialog
			await check(
				'View settings',
				viewSettings.open,
				['its button', 'Escape', '×', 'a click outside'],
				viewSettings
			);
			await check(
				'a select in View settings',
				async () => {
					await view.click();
					await page.getByRole('menuitem', { name: /^Layout/ }).click();
					await popups.getByRole('combobox').first().click();
				},
				['Escape']
			);
			await check(
				'a column’s menu',
				() => scope.getByRole('columnheader', { name: 'Status' }).click(),
				['Escape', 'a click outside']
			);
			await check(
				'a cell’s picker',
				() =>
					scope
						.getByRole('grid', { name: 'Pages' })
						.locator('[data-property="Status"]')
						.first()
						.click(),
				['Escape', 'a click outside']
			);
			// A block's own
			const last = line(39);
			const handle = page.getByRole('button', { name: 'Drag to move, click for block actions' });
			await check(
				'a block’s menu',
				() => clickOnHover(last, handle.last()),
				['Escape', 'a click outside'],
				{ at: last }
			);
			const code = pageText.locator('.kioku-code');
			await check(
				'a code block’s languages',
				() => clickOnHover(code, code.getByRole('combobox', { name: 'Language' })),
				['Escape'],
				{ at: code }
			);
			// The page header's, from a caret far below it, and the bar's
			await check(
				'the icon’s picker',
				() => button('Change icon').click(),
				['Escape', 'a click outside'],
				{
					caret: 78,
					near: 0,
					at: button('Change icon')
				}
			);
			if (place === 'page') {
				await check('the page’s menu', () => button('Page actions').click(), [
					'Escape',
					'a click outside'
				]);
				await check(
					'Move to',
					async () => {
						await button('Page actions').click();
						await page.getByRole('menuitem', { name: /^Move to…/ }).click();
					},
					['Escape']
				);
			}
			// The window's
			await check('⌘K', () => page.keyboard.press('Meta+k'), ['Escape']);
		});
	}
});
