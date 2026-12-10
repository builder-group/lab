import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { Locator, Page } from '@playwright/test';
import {
	box,
	changeRow,
	changesList,
	expect,
	expectPage,
	historyList,
	pageColumn,
	pointAt,
	showChanges,
	showHistory,
	shownPane,
	sidebar,
	sidebarTab,
	test,
	type TWorkspace
} from '../test';

/** Two versions of Garden plan and one of Welcome after the fixture's first, with Garden plan open */
async function openGardenPlan(page: Page, workspace: TWorkspace): Promise<void> {
	await workspace.write('garden-plan.md', '---\ntitle: Garden plan\n---\nTomatoes by the wall.\n');
	workspace.commit('Move the tomatoes');
	await workspace.write('welcome.md', '---\ntitle: Welcome\n---\nHello.\n');
	workspace.commit('Greet');
	await workspace.open(page);
	await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click();
}

/** A version's row in History, by its message */
function versionRow(history: Locator, message: string | RegExp): Locator {
	return history.getByRole('button', {
		name: typeof message === 'string' ? new RegExp(`^${message}`) : message
	});
}

/** Opens a version in place and the change of one of its files */
async function openVersionFile(history: Locator, message: string, file: string): Promise<void> {
	await versionRow(history, message).click();
	await history
		.getByRole('group', { name: `Files in ${message}` })
		.getByRole('button', { name: new RegExp(`^${file}`) })
		.click();
}

test.describe('page history', () => {
	test("should open a page's version from History, with its change marked", async ({
		page,
		workspace
	}) => {
		await openGardenPlan(page, workspace);
		await openVersionFile(await showHistory(page), 'Move the tomatoes', 'Garden plan');

		// The page as that version left it, its change marked
		await expect(page.getByRole('tab', { name: 'History: Garden plan' })).toBeVisible();
		const main = page.getByRole('main');
		await expect(main.getByRole('heading', { name: 'Garden plan', level: 1 })).toBeVisible();
		const change = main.getByRole('group', { name: 'Change' }).first();
		await expect(change.locator('ins').first()).toHaveText('by');
		await expect(change.locator('del').first()).toHaveText('along');
		// A version shows in the Versions tab, and the sidebar follows the tab to Versions
		await expect(sidebarTab(page, 'Versions')).toHaveAttribute('aria-selected', 'true');
	});

	test('should show a one-line change between its unchanged blocks without gaps @visual', async ({
		page,
		workspace
	}) => {
		await workspace.write('Plans.md', '## Plan\n\n- [ ] Three priorities\n\nStarted today.\n');
		workspace.commit('Plan');
		await workspace.write(
			'Plans.md',
			'## Plan\n\n- [ ] Three priorities for Monday\n\nStarted today.\n'
		);
		workspace.commit('Plan Monday');
		await workspace.open(page);
		await openVersionFile(await showHistory(page), 'Plan Monday', 'Plans');

		const main = page.getByRole('main');
		const change = main.getByRole('group', { name: 'Change' }).first();
		await expect(change.locator('ins').first()).toHaveText('for Monday');
		const heading = await main.getByText('Plan', { exact: true }).boundingBox();
		const changed = await change.boundingBox();
		const after = await main.getByText('Started today.').boundingBox();
		expect(heading).not.toBeNull();
		expect(changed).not.toBeNull();
		expect(after).not.toBeNull();
		if (heading != null && changed != null && after != null) {
			// The parts sit as close as the page's blocks do, each as tall as its text
			expect(changed.y - (heading.y + heading.height)).toBeLessThan(40);
			expect(changed.height).toBeLessThan(60);
			expect(after.y - (changed.y + changed.height)).toBeLessThan(40);
		}
	});

	test("should open the page's history from Version history in its menu", async ({
		page,
		workspace
	}) => {
		await openGardenPlan(page, workspace);
		await page.getByRole('button', { name: 'Page actions' }).click();
		await page.getByRole('menuitem', { name: 'Version history' }).click();

		const history = page
			.getByRole('complementary', { name: 'Page panel' })
			.getByRole('list', { name: 'Page history' });
		await expect(
			history.getByRole('button', { name: /^Edited · Move the tomatoes/ })
		).toHaveAttribute('aria-current', 'true');
		await expect(sidebarTab(page, 'Pages')).toHaveAttribute('aria-selected', 'true');
	});

	test('should show the page at a version with its changes, as it was, or against now', async ({
		page,
		workspace
	}) => {
		await openGardenPlan(page, workspace);
		await openVersionFile(await showHistory(page), 'Move the tomatoes', 'Garden plan');

		// One row says who did what and when, compared with the version before, and Restore on the header's plate
		const main = shownPane(page);
		const header = main.locator('header');
		await expect(header).toContainText('You edited Garden plan');
		await expect(header).toContainText(/Today at \d\d:\d\d/);
		const compared = header.getByRole('button', { name: /Compared with/ });
		await expect(compared).toContainText('Previous version');
		await expect(main.getByRole('group', { name: 'Change' }).locator('ins').first()).toHaveText(
			'by'
		);
		// Labeled, on the plate beside ⋯, where a change's Discard is: one header for a change and a version
		const plate = header.getByRole('group', { name: 'Review' });
		await expect(plate.getByRole('button').first()).toHaveText('Restore');
		await expect(plate.getByRole('button').last()).toHaveAccessibleName('Review actions');

		// Compared with nothing, the page shows as it was, with no marks
		await compared.click();
		await page.getByRole('menuitemradio', { name: /^Nothing/ }).click();
		await expect(main.getByText('Tomatoes by the wall.')).toBeVisible();
		await expect(main.getByRole('group', { name: 'Change' })).toHaveCount(0);

		// Compared with now, the line diff reads from the page today to the version
		await openVersionFile(historyList(page), 'Create workspace', 'Garden plan');
		await compared.click();
		await page.getByRole('menuitemradio', { name: /^Now/ }).click();
		await expect(header.getByRole('button', { name: /Compared with/ })).toContainText('Now');
		await main.getByRole('tab', { name: 'Markdown', exact: true }).click();
		const line = (type: string) =>
			main.locator(`diffs-container [data-line][data-line-type="${type}"]`).first();
		await expect(line('change-deletion')).toContainText('Tomatoes by the wall.');
		await expect(line('change-addition')).toContainText('Tomatoes along the fence.');
		// The tab closes a review; it has no close button of its own
		await expect(header.getByRole('button', { name: /^Close/ })).toHaveCount(0);
	});

	test('should fold unchanged lines into one row that opens wherever it is clicked', async ({
		page,
		workspace
	}) => {
		const lines = Array.from({ length: 30 }, (_, i) => `Line ${i + 1}`);
		await workspace.write('Plans.md', `${lines.join('\n\n')}\n`);
		workspace.commit('Plan');
		lines[14] = 'Line fifteen';
		await workspace.write('Plans.md', `${lines.join('\n\n')}\n`);
		workspace.commit('Plan fifteen');
		await workspace.open(page);
		await openVersionFile(await showHistory(page), 'Plan fifteen', 'Plans');
		const main = page.getByRole('main');
		await main.getByRole('tab', { name: 'Markdown', exact: true }).click();

		const fold = main.locator('diffs-container [data-separator-wrapper]').first();
		await expect(fold).toContainText('unchanged lines');
		const box = await fold.boundingBox();
		expect(box).not.toBeNull();
		if (box != null) {
			// Far from the label and the chevron, the row still opens
			await page.mouse.click(box.x + box.width - 12, box.y + box.height / 2);
		}
		await expect(
			main.locator('diffs-container [data-line]').filter({ hasText: /^Line 1$/ })
		).toBeVisible();
	});

	test('should show a full-width page at full width in its version', async ({
		page,
		workspace
	}) => {
		const long = 'A long line about the garden that runs on and on. '.repeat(12).trim();
		await workspace.write('Wide.md', `---\nfull_width: true\n---\n${long}\n`);
		workspace.commit('Widen');
		await workspace.open(page);
		await openVersionFile(await showHistory(page), 'Widen', 'Wide');

		const main = page.getByRole('main');
		const text = main.getByText(/^A long line about the garden/).first();
		await expect(text).toBeVisible();
		// Full width runs past the column a page of page width sits in
		const column = await pageColumn(page);
		await expect.poll(async () => (await box(text)).width).toBeGreaterThan(column);
	});

	test('should start a deleted page folded, opening on a click', async ({ page, workspace }) => {
		await workspace.write('Old notes.md', 'Nothing to keep.\n');
		workspace.commit('Keep notes');
		await fs.rm(path.join(workspace.root, 'Old notes.md'));
		workspace.commit('Drop notes');
		await workspace.open(page);
		await openVersionFile(await showHistory(page), 'Drop notes', 'Old notes');

		const main = page.getByRole('main');
		await main.getByRole('tab', { name: 'Markdown', exact: true }).click();
		const deleted = main.getByRole('button', { name: /^Deleted/ });
		await expect(deleted).toHaveAttribute('aria-expanded', 'false');
		const line = main
			.locator('diffs-container [data-line]')
			.filter({ hasText: 'Nothing to keep.' });
		await expect(line).toHaveCount(0);
		await deleted.click();
		await expect(line).toBeVisible();
	});

	test('should restore a version as an edit of yours to save @smoke', async ({
		page,
		workspace
	}) => {
		const original = await workspace.read('garden-plan.md');
		await openGardenPlan(page, workspace);
		await openVersionFile(await showHistory(page), 'Create workspace', 'Garden plan');
		await page.getByRole('main').getByRole('button', { name: 'Restore', exact: true }).click();

		await expect.poll(() => workspace.read('garden-plan.md')).toBe(original);
		// Not a version yet: it shows as your change
		expect(workspace.versions()).toEqual(['Greet', 'Move the tomatoes', 'Create workspace']);
		await expect(page.getByRole('tab', { name: 'Changes: Garden plan' })).toBeVisible();
		await showChanges(page);
		await expect(
			changesList(page).getByRole('button', { name: 'Garden plan', exact: true })
		).toBeVisible();
		await page.keyboard.press('Meta+s');
		await expect.poll(() => workspace.versions()[0]).toBe('Edited Garden plan');
	});

	test('should undo a restore from its toast', async ({ page, workspace }) => {
		await openGardenPlan(page, workspace);
		await openVersionFile(await showHistory(page), 'Create workspace', 'Garden plan');
		await page.getByRole('main').getByRole('button', { name: 'Restore', exact: true }).click();
		await expectPage(workspace, 'garden-plan.md', {
			title: 'Garden plan',
			body: 'Tomatoes along the fence.\n'
		});

		await page.getByRole('button', { name: 'Undo' }).click();

		await expectPage(workspace, 'garden-plan.md', {
			title: 'Garden plan',
			body: 'Tomatoes by the wall.\n'
		});
	});

	test('should show a version’s properties as the page shows them, not its frontmatter', async ({
		page,
		workspace
	}) => {
		await workspace.write(
			'reading-list/piranesi.md',
			'---\ntitle: Piranesi\nStatus: Reading\nAuthor: Susanna Clarke\nRating: 5\nStarted: 2026-11-30\n---\n'
		);
		workspace.commit('Start Piranesi');
		await workspace.open(page);

		await openVersionFile(await showHistory(page), 'Start Piranesi', 'Piranesi');

		const main = page.getByRole('main');
		await expect(main.getByText('Status', { exact: true })).toBeVisible();
		await expect(main.getByText('Reading', { exact: true })).toBeVisible();
		await expect(main.getByText('Nov 30, 2026')).toBeVisible();
		await expect(main.getByText('2026-11-30')).toHaveCount(0);
	});
});

test.describe('history', () => {
	test('should show versions under their day, with who made them and their file counts', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await workspace
			.agent()
			.edit(
				'welcome.md',
				'---\ntitle: Welcome\n---\nNo marmalade left.\n',
				'You ate it',
				'Finish the marmalade'
			);
		await showChanges(page);
		await expect(
			changesList(page).getByRole('button', { name: 'Welcome', exact: true })
		).toBeVisible();
		await page.keyboard.press('Meta+s');
		await expect.poll(() => workspace.versions()[0]).toBe('Finish the marmalade');
		const history = await showHistory(page);

		const today = history.getByRole('listitem', { name: /^Today · \d+ versions$/ });
		await expect(today).toBeVisible();
		const agentVersion = versionRow(history, 'Finish the marmalade');
		await expect(agentVersion).toContainText('Claude Code');
		await expect(agentVersion).toContainText('1 page');
		// Each version leads with its author's mark: the agent's logo, your initials
		await expect(agentVersion.getByRole('img', { name: 'Claude Code' })).toHaveAttribute(
			'data-brand',
			'claude'
		);
		const yours = versionRow(history, 'Create workspace');
		await expect(yours.getByRole('img', { name: 'Kioku Test' })).toHaveText('KT');

		// A version opens in place into its pages with their status, each opening its change in it
		await agentVersion.press('ArrowRight');
		await expect(agentVersion).toHaveAttribute('aria-expanded', 'true');
		const files = history.getByRole('group', { name: 'Files in Finish the marmalade' });
		const welcome = files.getByRole('button', { name: /^Welcome/ });
		await expect(welcome.getByLabel('Edited')).toBeVisible();
		await agentVersion.press('ArrowDown');
		await expect(welcome).toBeFocused();
		await page.keyboard.press('Enter');
		await expect(page.getByRole('tab', { name: 'History: Welcome' })).toBeVisible();
		// The header names the agent by its mark and says what it did
		const header = shownPane(page).locator('header');
		await expect(header.getByRole('img', { name: 'Claude Code' })).toBeVisible();
		await expect(header).toContainText('Claude Code edited Welcome');
		await expect(header.getByRole('button', { name: 'Restore', exact: true })).toBeVisible();
		await welcome.press('ArrowLeft');
		await expect(agentVersion).toBeFocused();
		await page.keyboard.press('ArrowLeft');
		await expect(agentVersion).toHaveAttribute('aria-expanded', 'false');
	});

	test('should empty Changes once all is saved with ⌘S, the new version on top of History', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await workspace
			.agent()
			.edit('welcome.md', '---\ntitle: Welcome\n---\nHello again.\n', 'Warmer', 'Greet again');
		await showChanges(page);
		await expect(
			changesList(page).getByRole('button', { name: 'Welcome', exact: true })
		).toBeVisible();
		await page.keyboard.press('Meta+s');

		// Changes keeps only its heading while nothing waits for a version
		await expect(changesList(page).getByRole('treeitem')).toHaveCount(0);
		await expect(page.getByText('Saved a version', { exact: true })).toBeVisible();
		await page.keyboard.press('Meta+s');
		await expect(page.getByText('No changes since the last version')).toBeVisible();
		const today = historyList(page)
			.getByRole('listitem', { name: /^Today/ })
			.first();
		await expect(today.getByRole('button').first()).toHaveText(/^Greet again/);
	});

	test('should hover a version as Changes hovers a file, a fill lighter than the open one', async ({
		page,
		workspace
	}) => {
		await workspace.write('beds.md', '---\ntitle: Beds\n---\nThree raised beds.\n');
		await workspace.open(page);
		const history = await showHistory(page);
		const fill = (row: Locator): Promise<string> =>
			row.evaluate((element) => getComputedStyle(element).backgroundColor);
		// The role resolved as the page draws it, since a fill reads in the browser's own color syntax
		const role = (name: string): Promise<string> =>
			page.evaluate((css) => {
				const probe = document.createElement('div');
				probe.style.backgroundColor = css;
				document.body.append(probe);
				const resolved = getComputedStyle(probe).backgroundColor;
				probe.remove();
				return resolved;
			}, `var(${name})`);
		const hover = await role('--fill-sidebar-hover');

		// One hover for every row of the sidebar, half the open row's fill, never the general hover
		const change = changeRow(page, 'Beds');
		await pointAt(change);
		await expect.poll(() => fill(change)).toBe(hover);
		const version = versionRow(history, 'Create workspace');
		await pointAt(version);
		await expect.poll(() => fill(version)).toBe(hover);
		expect(hover).not.toBe(await role('--fill-hover'));
		expect(hover).not.toBe(await role('--fill-sidebar-selected'));
	});

	test('should load older versions as History scrolls, past the first 200', async ({
		page,
		workspace
	}) => {
		test.slow();
		// 300 versions a day apart, so none fold into a run, made in one go by git fast-import
		const day = 24 * 60 * 60;
		const now = Math.floor(Date.now() / 1000);
		const git = (args: string[], input?: string): string =>
			execFileSync('git', args, { cwd: workspace.root, input, encoding: 'utf8' });
		const head = git(['rev-parse', 'HEAD']).trim();
		const stream = Array.from({ length: 300 }, (_, i) => {
			const message = `Note ${i + 1}`;
			const text = `${i + 1}\n`;
			return [
				'commit refs/heads/main',
				`author Kioku Test <test@kioku.localhost> ${now - (300 - i) * day} +0000`,
				`committer Kioku Test <test@kioku.localhost> ${now} +0000`,
				`data ${message.length}`,
				message,
				...(i === 0 ? [`from ${head}`] : []),
				'M 100644 inline Log.md',
				`data ${text.length}`,
				text
			].join('\n');
		}).join('\n');
		git(['fast-import', '--quiet'], `${stream}\n`);
		git(['reset', '-q', '--hard']);
		await workspace.open(page);
		const history = await showHistory(page);
		await expect(versionRow(history, 'Note 300')).toBeVisible();

		const scroller = history.locator('xpath=..');
		await expect
			.poll(
				async () => {
					await scroller.evaluate((element) => element.scrollTo({ top: element.scrollHeight }));
					return versionRow(history, 'Create workspace').count();
				},
				{ timeout: 20_000 }
			)
			.toBe(1);
		await expect(history.getByRole('button', { name: /^Note \d+/ })).toHaveCount(300);
	});

	test('should count every file of an import and list them all', async ({ page, workspace }) => {
		await fs.mkdir(path.join(workspace.root, 'Import'));
		for (let i = 0; i < 150; i++) {
			await workspace.write(`Import/Page ${i}.md`, `Imported ${i}\n`);
		}
		workspace.commit('Import');
		await workspace.open(page);
		const history = await showHistory(page);

		const version = versionRow(history, 'Import');
		// Counted in pages, the one unit History counts in
		await expect(version).toContainText('150 pages');
		await version.click();
		const files = history.getByRole('group', { name: 'Files in Import' });
		await files.getByRole('button', { name: 'Show 50 more' }).click();
		await expect(files.getByRole('button', { name: /^Page \d+/ })).toHaveCount(150);
	});
});
