import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { Locator, Page } from '@playwright/test';
import {
	changesList,
	expect,
	historyList,
	showChanges,
	showHistory,
	sidebar,
	sidebarTab,
	test,
	versionsPart,
	versionsSwitch,
	windowTabs,
	type TWorkspace
} from './test';

/** Two versions of Garden plan and one of Welcome after the fixture's first, with Garden plan open */
async function openGardenPlan(page: Page, workspace: TWorkspace): Promise<void> {
	await workspace.write('Garden plan.md', 'Tomatoes by the wall.\n');
	workspace.commit('Move the tomatoes');
	await workspace.write('Welcome.md', 'Hello.\n');
	workspace.commit('Greet');
	await workspace.open(page);
	await sidebar(page).getByRole('button', { name: 'Garden plan' }).click();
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

/** Opens the newest version in the page panel's History, from "Edited …" in the top bar */
async function openNewestVersion(page: Page): Promise<void> {
	await page.getByRole('button', { name: /^Edited / }).click();
	await page
		.getByRole('complementary', { name: 'Page panel' })
		.getByRole('list', { name: 'Page history' })
		.getByRole('button')
		.first()
		.click();
}

test.describe('page history', () => {
	test("should open the page's newest version from its panel, with its change marked", async ({
		page,
		workspace
	}) => {
		await openGardenPlan(page, workspace);
		await openNewestVersion(page);

		// The page as that version left it, its change marked
		await expect(page.getByRole('tab', { name: 'History: Garden plan' })).toBeVisible();
		const main = page.getByRole('main');
		await expect(main.getByRole('heading', { name: 'Garden plan', level: 1 })).toBeVisible();
		const change = main.getByRole('group', { name: 'Change' }).first();
		await expect(change.locator('ins').first()).toHaveText('by');
		await expect(change.locator('del').first()).toHaveText('along');
		// The sidebar stays where the person was: Versions is always the whole workspace
		await expect(sidebarTab(page, 'Home')).toHaveAttribute('aria-selected', 'true');
	});

	test('should show a one-line change between its unchanged blocks without gaps', async ({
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
		await sidebar(page).getByRole('button', { name: 'Plans' }).click();
		await openNewestVersion(page);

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
		await expect(history.getByRole('button', { name: /^Move the tomatoes/ })).toHaveAttribute(
			'aria-current',
			'true'
		);
		await expect(sidebarTab(page, 'Home')).toHaveAttribute('aria-selected', 'true');
	});

	test('should show the page at a version, against the one before or against now', async ({
		page,
		workspace
	}) => {
		await openGardenPlan(page, workspace);
		await openVersionFile(await showHistory(page), 'Create workspace', 'Garden plan');

		const main = page.getByRole('main');
		await expect(main.getByText('Tomatoes along the fence.')).toBeVisible();
		const compare = main.getByRole('button', { name: 'Compare with now' });
		await compare.click();
		await expect(
			main.getByRole('button', { name: 'Show changes in this version' })
		).toHaveAttribute('aria-pressed', 'true');
		// Against now, the line diff reads from the page today to the version
		await main.getByRole('button', { name: 'Markdown', exact: true }).click();
		const line = (type: string) =>
			main.locator(`diffs-container [data-line][data-line-type="${type}"]`).first();
		await expect(line('change-deletion')).toContainText('Tomatoes by the wall.');
		await expect(line('change-addition')).toContainText('Tomatoes along the fence.');
	});

	test('should restore a version as an edit of yours to save', async ({ page, workspace }) => {
		const original = await workspace.read('Garden plan.md');
		await openGardenPlan(page, workspace);
		await openVersionFile(await showHistory(page), 'Create workspace', 'Garden plan');
		await page.getByRole('main').getByRole('button', { name: 'Restore', exact: true }).click();

		await expect.poll(() => workspace.read('Garden plan.md')).toBe(original);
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
		await expect.poll(() => workspace.read('Garden plan.md')).toBe('Tomatoes along the fence.\n');

		await page.getByRole('button', { name: 'Undo' }).click();

		await expect.poll(() => workspace.read('Garden plan.md')).toBe('Tomatoes by the wall.\n');
	});

	test('should show a version’s properties as the page shows them, not its frontmatter', async ({
		page,
		workspace
	}) => {
		await workspace.write(
			'Reading list/Piranesi.md',
			'---\nStatus: Reading\nAuthor: Susanna Clarke\nRating: 5\nStarted: 2026-11-30\n---\n'
		);
		workspace.commit('Start Piranesi');
		await workspace.open(page);

		await openVersionFile(await showHistory(page), 'Start Piranesi', 'Piranesi');

		const main = page.getByRole('main');
		await expect(main.getByText('Status:')).toBeVisible();
		await expect(main.getByText('Reading', { exact: true })).toBeVisible();
		await expect(main.getByText('30 Nov 2026')).toBeVisible();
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
			.edit('Welcome.md', 'No marmalade left.\n', 'You ate it', 'Finish the marmalade');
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
		await expect(page.getByRole('main').getByRole('button', { name: 'Restore' })).toBeVisible();
		await welcome.press('ArrowLeft');
		await expect(agentVersion).toBeFocused();
		await page.keyboard.press('ArrowLeft');
		await expect(agentVersion).toHaveAttribute('aria-expanded', 'false');
	});

	test('should say all is saved after ⌘S and lead to the new version in History', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await workspace.agent().edit('Welcome.md', 'Hello again.\n', 'Warmer', 'Greet again');
		await showChanges(page);
		await expect(
			changesList(page).getByRole('button', { name: 'Welcome', exact: true })
		).toBeVisible();
		await page.keyboard.press('Meta+s');

		await expect(changesList(page)).toContainText('All saved');
		await expect(changesList(page)).toContainText('Last version just now');
		await versionsSwitch(page, 'History').click();
		const today = historyList(page)
			.getByRole('listitem', { name: /^Today/ })
			.first();
		await expect(today.getByRole('button').first()).toHaveText(/^Greet again/);
	});

	test('should load older versions as History scrolls, past the first 200', async ({
		page,
		workspace
	}) => {
		test.setTimeout(60_000);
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

	test('should count every file of a big import and list them all', async ({ page, workspace }) => {
		await fs.mkdir(path.join(workspace.root, 'Import'));
		for (let i = 0; i < 500; i++) {
			await workspace.write(`Import/Page ${i}.md`, `Imported ${i}\n`);
		}
		workspace.commit('Import');
		await workspace.open(page);
		const history = await showHistory(page);

		const version = versionRow(history, 'Import');
		// Counted in pages, the one unit History counts in
		await expect(version).toContainText('500 pages');
		await version.click();
		const files = history.getByRole('group', { name: 'Files in Import' });
		await files.getByRole('button', { name: 'Show 400 more' }).click();
		await expect(files.getByRole('button', { name: /^Page \d+/ })).toHaveCount(500);
	});
});

test.describe('versions tab', () => {
	test('should open on Changes while there are changes, else on the part last chosen', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await workspace.agent().edit('Welcome.md', 'Hello again.\n', 'Warmer');
		await showChanges(page);
		await expect(
			changesList(page).getByRole('button', { name: 'Welcome', exact: true })
		).toBeVisible();
		await versionsSwitch(page, 'History').click();
		await sidebarTab(page, 'Home').click();
		await sidebarTab(page, 'Versions').click();
		// Changes wait, so it opens there
		await expect(versionsPart(page, 'Changes')).toBeVisible();

		await page.keyboard.press('Meta+s');
		await expect(changesList(page)).toContainText('All saved');
		await sidebarTab(page, 'Home').click();
		await sidebarTab(page, 'Versions').click();
		// Nothing waits, so it opens on History, chosen last, also after a reload
		await expect(versionsPart(page, 'History')).toBeVisible();
		await workspace.open(page);
		await sidebarTab(page, 'Versions').click();
		await expect(versionsPart(page, 'History')).toBeVisible();
		// ⇧⌘G always lands on Changes
		await page.keyboard.press('Meta+Shift+g');
		await expect(versionsPart(page, 'Changes')).toBeVisible();
	});

	test('should close the review tab with Close and ⌘W, keeping the Versions tab', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await workspace.agent().edit('Garden plan.md', 'Tomatoes by the wall.\n', 'Sunnier');
		const reviewTab = page.getByRole('tab', { name: 'Changes: Garden plan' });
		await sidebar(page).getByRole('button', { name: 'Welcome' }).click();
		const openReview = async (): Promise<void> => {
			await showChanges(page);
			await changesList(page).getByRole('button', { name: 'Garden plan', exact: true }).click();
			await expect(reviewTab).toBeVisible();
			await expect(windowTabs(page)).toHaveCount(2);
		};
		const expectBackOnWelcome = async (): Promise<void> => {
			await expect(reviewTab).toBeHidden();
			await expect(windowTabs(page)).toHaveCount(1);
			await expect(page.getByRole('tab', { name: 'Welcome' })).toHaveAttribute(
				'aria-selected',
				'true'
			);
			// The sidebar stays as the person left it, with search on top
			await expect(sidebarTab(page, 'Versions')).toHaveAttribute('aria-selected', 'true');
			await expect(sidebar(page).getByRole('button', { name: 'Search' })).toBeVisible();
		};

		await openReview();
		await page.getByRole('main').getByRole('button', { name: 'Close' }).click();
		await expectBackOnWelcome();

		await openReview();
		await page.keyboard.press('Meta+w');
		await expectBackOnWelcome();
	});
});
