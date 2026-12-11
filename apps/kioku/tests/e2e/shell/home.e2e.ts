import path from 'node:path';
import type { Page } from '@playwright/test';
import {
	box,
	createWorkspace,
	editor,
	expect,
	holdCalls,
	settingsTab,
	settled,
	sidebar,
	test,
	windowTab,
	windowTabs
} from '../test';

/*
 * Home, the place above workspaces, as Figma's file browser is above files: the house pinned at the tab strip's start,
 * under the same top bar as every screen, its sidebar with the ways to start a workspace and Kioku settings, and in its
 * card the pages visited last across workspaces and the workspaces this device remembers. See docs/decisions/home.md.
 */

function home(page: Page) {
	const chip = page.getByRole('button', { name: 'Home', exact: true });
	return {
		chip,
		tabs: page.getByRole('tablist', { name: 'Tabs', exact: true }),
		workspaces: page.getByRole('region', { name: 'Workspaces' }),
		recent: page.getByRole('region', { name: 'Recently visited' })
	};
}

async function closeWorkspace(page: Page): Promise<void> {
	await page.keyboard.press('Meta+k');
	const palette = page.getByRole('dialog', { name: 'Search' });
	await palette
		.getByRole('textbox', { name: 'Search pages or type a command' })
		.fill('Close workspace');
	await palette.getByRole('option', { name: /^Close workspace/ }).click();
}

test.describe('home', () => {
	test('should go Home from the tab strip and back, and open a recent page from it @smoke', async ({
		page,
		workspace
	}) => {
		await workspace.write(
			'garden-plan.md',
			'---\ntitle: Garden plan\nicon: 🍅\n---\nTomatoes along the fence.\n'
		);
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click();
		await expect(editor(page)).toContainText('Tomatoes along the fence.');
		await sidebar(page).getByRole('treeitem', { name: 'Welcome' }).click();
		await expect(editor(page)).toContainText('a plain file in a folder you own');

		// The house shows Home under the same top bar, current, with the workspace's tabs kept and no way back of its own
		const { chip, tabs, workspaces, recent } = home(page);
		const name = path.basename(workspace.root);
		await chip.click();
		await expect(chip).toHaveAttribute('aria-current', 'page');
		await expect(windowTab(page, 'Welcome')).toHaveAttribute('aria-selected', 'false');
		await expect(page.getByRole('button', { name: /^Back to / })).toHaveCount(0);
		// A plate of its own, apart from the workspace's tabs, since it belongs to no workspace
		await expect(tabs.getByRole('button', { name: 'Home' })).toHaveCount(0);
		await expect(windowTabs(page)).toHaveCount(1);
		// Its card titled as a pane, its sections from the top
		const title = page.getByRole('heading', { name: 'Home', exact: true });
		await expect(title).toBeVisible();
		expect((await box(recent)).y).toBeGreaterThan((await box(title)).y);
		expect((await box(recent)).y - (await box(title)).y).toBeLessThan(120);
		// Home's sidebar: search, the ways to start a workspace, and Kioku settings at its foot
		await expect(sidebar(page).getByRole('button', { name: 'Search' })).toBeVisible();
		await expect(
			sidebar(page).getByRole('group', { name: 'Start a workspace' }).getByRole('button')
		).toHaveText(['New workspace…', 'Open folder…', 'Import from Notion…', 'Take the tour']);
		await expect(
			sidebar(page).locator('footer').getByRole('button', { name: 'Kioku settings' })
		).toBeVisible();
		// No gear in the bar, which is the same on every screen
		await expect(page.getByRole('button', { name: 'Kioku settings' })).toHaveCount(1);
		expect((await box(recent)).y).toBeLessThan((await box(workspaces)).y);
		const card = workspaces.getByRole('button', { name, exact: true });
		await expect(card).toHaveAttribute('aria-current', 'page');
		// The open workspace's card shows the page visited last in small
		await expect(card).toContainText('Welcome');
		await expect(recent.getByRole('button')).toHaveText([/^Welcome/, /Garden plan/]);
		// ⌘K on Home shows a recent page by its own icon, as the workspace's sidebar does
		await page.keyboard.press('Meta+k');
		const palette = page.getByRole('dialog', { name: 'Search' });
		await expect(palette.getByRole('option', { name: /^Garden plan/ })).toContainText('🍅');
		await page.keyboard.press('Escape');

		// The open workspace's card goes back to the pages as they were
		await card.click();
		await expect(windowTab(page, 'Welcome')).toHaveAttribute('aria-selected', 'true');
		await expect(chip).not.toHaveAttribute('aria-current');
		await expect(editor(page)).toContainText('a plain file in a folder you own');
		await expect(tabs).toBeVisible();

		// A recent page opens in the tab, and the open workspace's card goes back to it
		await chip.click();
		await recent.getByRole('button', { name: 'Garden plan' }).click();
		await expect(editor(page)).toContainText('Tomatoes along the fence.');
		await chip.click();
		await card.click();
		await expect(editor(page)).toContainText('Tomatoes along the fence.');
	});

	test('should show a database’s icon on the page that introduces it, in its tab, the crumbs and Home’s card, as the sidebar does', async ({
		page,
		workspace
	}) => {
		await workspace.write('reading-list.md', '---\ntitle: Reading list\n---\nWhat to read next.\n');
		const schema = 'reading-list/database.yaml';
		await workspace.write(schema, `icon: 📚\n${await workspace.read(schema)}`);
		await workspace.write('welcome.md', '---\ntitle: Welcome\n---\nSee [[reading-list]].\n');
		workspace.commit();
		await workspace.open(page);
		await expect(sidebar(page).getByRole('treeitem', { name: 'Reading list' })).toContainText('📚');
		await sidebar(page).getByRole('treeitem', { name: 'Welcome' }).click();
		await editor(page).getByText('Reading list').click();

		// The page itself, not its database, which has no icon of its own
		await expect(editor(page)).toContainText('What to read next.');
		await expect(windowTabs(page)).toContainText('📚');
		await expect(
			page.getByRole('main').getByRole('navigation', { name: 'Breadcrumb' })
		).toContainText('📚');
		const { chip, recent } = home(page);
		await chip.click();
		await expect(recent.getByRole('button', { name: /Reading list/ })).toContainText('📚');
		await expect(windowTabs(page)).toContainText('📚');
	});

	test('should show Recently visited with the workspaces at once, so no card moves under the pointer', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Welcome' }).click();
		await expect(editor(page)).toContainText('a plain file in a folder you own');
		await settled(page);

		// The Workspaces section's top on every frame it shows, from the press on the house
		const frames = await page.evaluateHandle(() => {
			const state = { tops: [] as number[], isDone: false };
			const tick = (): void => {
				if (state.isDone) {
					return;
				}
				const section = document.querySelector('section[aria-label="Workspaces"]');
				if (section?.checkVisibility({ visibilityProperty: true }) === true) {
					state.tops.push(Math.round(section.getBoundingClientRect().top));
				}
				requestAnimationFrame(tick);
			};
			window.addEventListener('pointerup', () => requestAnimationFrame(tick), {
				capture: true,
				once: true
			});
			return state;
		});
		const { chip, recent, workspaces } = home(page);
		await chip.click();
		await expect(recent.getByRole('button', { name: /Welcome/ })).toBeVisible();
		await expect(workspaces).toBeVisible();
		await settled(page);
		const tops = await frames.evaluate((state) => {
			state.isDone = true;
			return state.tops;
		});
		expect(tops.length).toBeGreaterThan(0);
		expect(new Set(tops).size).toBe(1);
	});

	test('should show Home at once, its heading, frame and cards on the first frames, the cards as they were last while it reads the workspaces again', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Welcome' }).click();
		await expect(editor(page)).toContainText('a plain file in a folder you own');
		const { chip, recent, workspaces } = home(page);
		const card = workspaces.getByRole('button', {
			name: path.basename(workspace.root),
			exact: true
		});
		const welcome = recent.getByRole('button', { name: /Welcome/ });

		// Each time, while the workspaces are read again, a read held here: the first, then again
		for (const step of ['first', 'again'] as const) {
			if (step === 'again') {
				await windowTab(page, 'Welcome').click();
				await expect(editor(page)).toContainText('a plain file in a folder you own');
			}
			const release = await holdCalls(page, 'workspace_glimpse');
			expect(await shownOnFirstFrames(page, () => chip.click())).toEqual({
				heading: true,
				frame: true,
				cards: true
			});
			await expect(card).toBeVisible();
			if (step === 'first') {
				// Nothing known of the page yet: its place waits for the read
				await expect(welcome).toHaveCount(0);
			} else {
				// What Home showed last, until the read answers
				await expect(welcome).toBeVisible();
			}
			release();
			await expect(welcome).toBeVisible();
		}
	});

	test("should go back to the tabs as they were from a tab, the open workspace's card and ⌘T, with the sidebar's toggle shared", async ({
		page,
		workspace
	}) => {
		const other = await createWorkspace('basic');
		try {
			// Another workspace opened before on this device, listed after the open one all the same
			await other.opened();
			await page.addInitScript((folder) => {
				localStorage.setItem(
					'kioku:recent-workspaces',
					JSON.stringify({ $schema: 'recent-workspaces@1', value: [folder] })
				);
			}, other.root);
			await workspace.open(page);
			await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click();
			await page.keyboard.press('Meta+t');
			await sidebar(page).getByRole('treeitem', { name: 'Welcome' }).click();
			await windowTab(page, 'Garden plan').click();
			const asTheyWere = async (): Promise<void> => {
				await expect(windowTab(page, 'Garden plan')).toHaveAttribute('aria-selected', 'true');
				await expect(windowTab(page, 'Welcome')).toHaveAttribute('aria-selected', 'false');
				await expect(editor(page)).toContainText('Tomatoes along the fence.');
			};
			const { chip, workspaces } = home(page);

			// The open workspace's card comes first, marked Open
			await chip.click();
			const card = workspaces.getByRole('button', { name: /^kioku-e2e-/ }).first();
			await expect(card).toHaveAccessibleName(path.basename(workspace.root));
			await expect(card).toHaveAttribute('aria-current', 'page');
			await expect(card).toContainText('Open');
			await card.click();
			await asTheyWere();

			// The current tab in the strip goes back, and ⌘[, Escape and the off ← → leave Home where it is
			await chip.click();
			await expect(page.getByRole('button', { name: 'Back', exact: true })).toBeDisabled();
			await expect(page.getByRole('button', { name: 'Forward', exact: true })).toBeDisabled();
			await page.keyboard.press('Meta+BracketLeft');
			await page.keyboard.press('Escape');
			await expect(workspaces).toBeVisible();
			await windowTab(page, 'Garden plan').click();
			await asTheyWere();

			// ⌘T opens an empty tab of the workspace, from Home too
			await chip.click();
			await page.keyboard.press('Meta+t');
			await expect(windowTabs(page)).toHaveCount(3);
			await expect(windowTabs(page).last()).toHaveAttribute('aria-selected', 'true');

			// One sidebar toggle for every screen: hidden on a page, hidden on Home, and shown again from Home
			await page.keyboard.press('Meta+Backslash');
			await expect(sidebar(page)).toBeHidden();
			await chip.click();
			await expect(sidebar(page)).toBeHidden();
			await page.keyboard.press('Meta+Backslash');
			await expect(sidebar(page).getByRole('button', { name: 'Take the tour' })).toBeVisible();
			await expect(workspaces).toBeVisible();
		} finally {
			await other.remove();
		}
	});

	test('should keep the sidebar toggle, the house, the tabs and Kioku settings in place across Home, a page and Kioku settings', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click();
		await expect(editor(page)).toContainText('Tomatoes along the fence.');
		await page.keyboard.press('Meta+Comma');
		await windowTab(page, 'Garden plan').click();
		await expect(editor(page)).toContainText('Tomatoes along the fence.');
		const parts = {
			toggle: page.getByRole('button', { name: 'Hide sidebar' }),
			back: page.getByRole('button', { name: 'Back', exact: true }),
			house: home(page).chip,
			tabs: home(page).tabs,
			first: windowTab(page, 'Garden plan'),
			settings: settingsTab(page)
		};
		const boxes = async (): Promise<Record<string, unknown>> => {
			const found: Record<string, unknown> = {};
			for (const [key, part] of Object.entries(parts)) {
				const { x, y, height } = await box(part);
				found[key] = { x: Math.round(x), y: Math.round(y), height: Math.round(height) };
			}
			return found;
		};
		const onPage = await boxes();
		await settingsTab(page).click();
		await expect(page.getByRole('main', { name: 'Settings: General' })).toBeVisible();
		await expect.poll(boxes).toEqual(onPage);
		await windowTab(page, 'Garden plan').click();
		await expect.poll(boxes).toEqual(onPage);

		// The house switches to Home with Kioku settings left open beside it, so nothing moves
		await home(page).chip.click();
		await expect(home(page).workspaces).toBeVisible();
		await expect(settingsTab(page)).toHaveAttribute('aria-selected', 'false');
		await expect.poll(boxes).toEqual(onPage);
	});

	test('should open another workspace and a page of it from Home, and remove one from the list', async ({
		page,
		workspace
	}) => {
		const other = await createWorkspace('basic');
		try {
			// Opened before on this device, with a page visited there
			await other.opened();
			await page.addInitScript((folder) => {
				localStorage.setItem(
					'kioku:recent-workspaces',
					JSON.stringify({ $schema: 'recent-workspaces@1', value: [folder] })
				);
				localStorage.setItem(
					'kioku:recent-pages',
					JSON.stringify({
						$schema: 'recent-pages@1',
						value: [{ workspace: folder, path: 'garden-plan.md', at: Date.now() - 60_000 }]
					})
				);
			}, other.root);
			await workspace.open(page);
			const { chip, workspaces, recent } = home(page);
			await chip.click();

			// Read from its files without opening it: its name, a page of it in small, and its pages in Recent, named by
			// their workspace
			const otherName = path.basename(other.root);
			const otherCard = workspaces.getByRole('button', { name: otherName, exact: true });
			await expect(otherCard).toContainText('Garden plan');
			await expect(otherCard).not.toHaveAttribute('aria-current', 'page');
			const page2 = recent
				.getByRole('button', { name: 'Garden plan' })
				.filter({ hasText: otherName });
			await expect(page2).toBeVisible();

			// A page of it opens the workspace on that page
			await page2.click();
			await expect(sidebar(page)).toBeVisible();
			await expect(editor(page)).toContainText('Tomatoes along the fence.');
			await expect(
				sidebar(page).locator('footer').getByRole('button', { name: otherName })
			).toBeVisible();

			// Remove from list forgets the first workspace here, and leaves its files
			await chip.click();
			const firstName = path.basename(workspace.root);
			const firstCard = workspaces.getByRole('button', { name: firstName, exact: true });
			const firstPages = recent.getByRole('button').filter({ hasText: firstName });
			await expect(firstPages).not.toHaveCount(0);
			await firstCard.click({ button: 'right' });
			await page.getByRole('menuitem', { name: 'Remove from list' }).click();
			await expect(firstCard).toHaveCount(0);
			// Its pages leave Recent with it
			await expect(firstPages).toHaveCount(0);
			await expect(page2).toBeVisible();
			expect(await workspace.exists('welcome.md')).toBe(true);
			// The open one can't be removed, since it would come back at once
			await workspaces
				.getByRole('button', { name: otherName, exact: true })
				.click({ button: 'right' });
			await expect(page.getByRole('menuitem', { name: 'Remove from list' })).toBeDisabled();
		} finally {
			// The window lets go of the workspace first, as it reads its changes and versions while open
			await page.close();
			await other.remove();
		}
	});

	test('should take the tour without asking where, and come back to the same one', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		const { chip, workspaces } = home(page);
		const takeTour = page
			.getByRole('group', { name: 'Start a workspace' })
			.getByRole('button', { name: 'Take the tour' });
		const title = page.getByRole('textbox', { name: 'Page title' });
		const footer = sidebar(page).locator('footer');

		// No panel asks for a folder: the tour opens at once in Kioku's own, on its welcome page
		await chip.click();
		await takeTour.click();
		await expect(title).toHaveText('Welcome to Kioku');
		await expect(footer.getByRole('button', { name: 'Kioku Tour' })).toBeVisible();
		await editor(page).getByText('Every page here', { exact: false }).click();
		await page.keyboard.press('Meta+ArrowDown');
		await page.keyboard.type(' Taken once.');

		// Taken again, it is the same workspace as it was left, listed once on Home
		await home(page).chip.click();
		await expect(workspaces.getByRole('button', { name: 'Kioku Tour', exact: true })).toHaveCount(
			1
		);
		await workspaces
			.getByRole('button', { name: path.basename(workspace.root), exact: true })
			.click();
		await expect(footer.getByRole('button', { name: path.basename(workspace.root) })).toBeVisible();
		await home(page).chip.click();
		await takeTour.click();
		await expect(title).toHaveText('Welcome to Kioku');
		await expect(editor(page)).toContainText('Taken once.');
		await home(page).chip.click();
		await expect(workspaces.getByRole('button', { name: 'Kioku Tour', exact: true })).toHaveCount(
			1
		);
	});

	test('should show Home without a workspace open, after Close workspace, with Kioku settings as its only tab', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		// Rare, so the workspace menu leaves it to ⌘K and the File menu
		await sidebar(page).locator('footer').getByRole('button').first().click();
		await expect(page.getByRole('menuitem', { name: 'Trash' })).toBeVisible();
		await expect(page.getByRole('menuitem', { name: 'Close workspace' })).toHaveCount(0);
		await page.keyboard.press('Escape');
		const toggle = await box(page.getByRole('button', { name: 'Hide sidebar' }));
		const house = await box(home(page).chip);
		await closeWorkspace(page);

		// The same top bar with the house current and an empty strip, and nothing to go back to
		const { chip, workspaces } = home(page);
		await expect(sidebar(page).getByRole('button', { name: 'New workspace…' })).toBeVisible();
		await expect(chip).toHaveAttribute('aria-current', 'page');
		await expect(windowTabs(page)).toHaveCount(0);
		await expect(page.getByRole('button', { name: 'New tab' })).toHaveCount(0);
		await expect(page.getByRole('button', { name: /^Back to / })).toHaveCount(0);
		expect(await box(page.getByRole('button', { name: 'Hide sidebar' }))).toEqual(toggle);
		expect(await box(chip)).toEqual(house);

		// Kioku settings opened there is the bar's only tab, right after the house, and closing it shows Home
		await page.keyboard.press('Meta+Comma');
		await expect(page.getByRole('main', { name: 'Settings: General' })).toBeVisible();
		await expect(windowTabs(page)).toHaveCount(0);
		await expect(settingsTab(page)).toHaveAttribute('aria-selected', 'true');
		expect(await box(chip)).toEqual(house);
		await page.keyboard.press('Meta+w');
		await expect(settingsTab(page)).toHaveCount(0);
		await expect(chip).toHaveAttribute('aria-current', 'page');

		const card = workspaces.getByRole('button', {
			name: path.basename(workspace.root),
			exact: true
		});
		await card.click();
		await expect(windowTabs(page)).toHaveCount(1);
		await expect(chip).not.toHaveAttribute('aria-current');
	});
});

/**
 * What of Home shows by the second frame after `act`, a press on the house: its heading, its frame, the sidebar with the
 * ways to start, and the cards of its workspaces
 */
async function shownOnFirstFrames(
	page: Page,
	act: () => Promise<void>
): Promise<{ heading: boolean; frame: boolean; cards: boolean }> {
	const seen = await page.evaluateHandle(() => {
		const state = {
			frames: 0,
			shown: null as null | { heading: boolean; frame: boolean; cards: boolean }
		};
		const isShown = (element: Element | null | undefined): boolean =>
			element?.checkVisibility({ visibilityProperty: true }) === true;
		const tick = (): void => {
			state.frames += 1;
			if (state.frames < 2) {
				requestAnimationFrame(tick);
				return;
			}
			state.shown = {
				heading: isShown(
					[...document.querySelectorAll('h1')].find((h) => h.textContent === 'Home')
				),
				frame: isShown(document.querySelector('[role="group"][aria-label="Start a workspace"]')),
				cards: isShown(document.querySelector('section[aria-label="Workspaces"]'))
			};
		};
		window.addEventListener('pointerup', () => requestAnimationFrame(tick), {
			capture: true,
			once: true
		});
		return state;
	});
	await act();
	await expect.poll(() => seen.evaluate((state) => state.shown)).not.toBeNull();
	return (
		(await seen.evaluate((state) => state.shown)) ?? { heading: false, frame: false, cards: false }
	);
}
