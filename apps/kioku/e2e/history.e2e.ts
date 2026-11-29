import type { Page } from '@playwright/test';
import {
	changesList,
	expect,
	showChanges,
	sidebar,
	sidebarTab,
	test,
	windowTabs,
	type TWorkspace
} from './test';

/** Two versions of Garden plan and one of Welcome after the fixture's first, then Garden plan's history open */
async function openHistory(page: Page, workspace: TWorkspace): Promise<void> {
	await workspace.write('Garden plan.md', 'Tomatoes by the wall.\n');
	workspace.commit('Move the tomatoes');
	await workspace.write('Welcome.md', 'Hello.\n');
	workspace.commit('Greet');
	await workspace.open(page);
	await sidebar(page).getByRole('button', { name: 'Garden plan' }).click();
	await page.getByRole('button', { name: /^Edited / }).click();
}

function graph(page: Page) {
	return sidebar(page).getByRole('list', { name: 'Version graph' });
}

/** A section's fold button in Changes' sidebar */
function sectionToggle(page: Page, name: 'Changes' | 'Versions') {
	return sidebar(page).getByRole('button', { name, exact: true });
}

test.describe('page history', () => {
	test("should show only this page's history from Edited", async ({ page, workspace }) => {
		await openHistory(page, workspace);

		// Versions scoped to the page, named once above its own change
		const scope = sidebar(page).getByRole('group', { name: 'History' });
		await expect(scope).toContainText('Garden plan');
		await expect(sidebarTab(page, 'Versions')).toHaveAttribute('aria-selected', 'true');
		await expect(graph(page).getByRole('listitem')).toHaveCount(2);
		await expect(graph(page).getByRole('button', { name: /Move the tomatoes/ })).toBeVisible();
		await expect(graph(page).getByRole('button', { name: /Create workspace/ })).toBeVisible();
		await expect(graph(page).getByText('Greet')).toBeHidden();
		// The edit the top bar named opens: the page as that version left it, its change marked
		await expect(page.getByRole('tab', { name: 'History: Garden plan' })).toBeVisible();
		const main = page.getByRole('main');
		await expect(main.getByRole('heading', { name: 'Garden plan', level: 1 })).toBeVisible();
		const change = main.getByRole('group', { name: 'Change' }).first();
		await expect(change.locator('ins').first()).toHaveText('by');
		await expect(change.locator('del').first()).toHaveText('along');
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
		await page.getByRole('button', { name: /^Edited / }).click();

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
		await workspace.write('Garden plan.md', 'Tomatoes by the wall.\n');
		workspace.commit('Move the tomatoes');
		await workspace.open(page);
		await sidebar(page).getByRole('button', { name: 'Garden plan' }).click();
		await page.getByRole('button', { name: 'Page actions' }).click();
		await page.getByRole('menuitem', { name: 'Version history' }).click();

		await expect(sidebar(page).getByRole('group', { name: 'History' })).toBeVisible();
		await expect(graph(page).getByRole('button', { name: /Move the tomatoes/ })).toBeVisible();
		await expect(page.getByRole('tab', { name: 'History: Garden plan' })).toBeVisible();
	});

	test('should show the page at a version, against the one before or against now', async ({
		page,
		workspace
	}) => {
		await openHistory(page, workspace);
		await graph(page)
			.getByRole('button', { name: /Create workspace/ })
			.click();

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
		await openHistory(page, workspace);
		await graph(page)
			.getByRole('button', { name: /Create workspace/ })
			.click();
		await page.getByRole('main').getByRole('button', { name: 'Restore', exact: true }).click();

		await expect.poll(() => workspace.read('Garden plan.md')).toBe(original);
		// Not a version yet: it shows as your change
		expect(workspace.versions()).toEqual(['Greet', 'Move the tomatoes', 'Create workspace']);
		await expect(page.getByRole('tab', { name: 'Changes: Garden plan' })).toBeVisible();
		// Still the page's history, where its own change is named by what happened
		await expect(
			changesList(page).getByRole('button', { name: 'Edited', exact: true })
		).toBeVisible();
		await page.keyboard.press('Meta+s');
		await expect.poll(() => workspace.versions()[0]).toBe('Edited Garden plan');
	});
});

test.describe('changes sidebar', () => {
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

	test('should keep the sections folded and Versions as tall as left', async ({
		page,
		workspace
	}) => {
		for (const name of ['One', 'Two', 'Three', 'Four', 'Five', 'Six']) {
			await workspace.write(`${name}.md`, `${name}\n`);
		}
		await workspace.open(page);
		await showChanges(page);
		await expect(changesList(page).getByRole('treeitem')).toHaveCount(6);
		const rail = sidebar(page).getByRole('separator', { name: 'Resize Versions' });
		const versions = sidebar(page).getByRole('region', { name: 'Versions', exact: true });
		// Versions fits its rows once they load, which moves the rail
		await expect(graph(page).getByRole('button', { name: /Create workspace/ })).toBeVisible();
		const fitted = Number(await rail.getAttribute('aria-valuenow'));

		// Dragged up past the top third, then down to near the bottom: any height, not a share of the space
		const box = await rail.boundingBox();
		const sidebarBox = await sidebar(page).boundingBox();
		expect(box).not.toBeNull();
		expect(sidebarBox).not.toBeNull();
		if (box == null || sidebarBox == null) {
			return;
		}
		const x = box.x + box.width / 2;
		await page.mouse.move(x, box.y + box.height / 2);
		await page.mouse.down();
		await page.mouse.move(x, sidebarBox.y + sidebarBox.height * 0.25, { steps: 8 });
		await page.mouse.up();
		const tall = Number(await rail.getAttribute('aria-valuenow'));
		expect(tall).toBeGreaterThan(sidebarBox.height * 0.6);
		const tallBox = await rail.boundingBox();
		await page.mouse.move(x, (tallBox?.y ?? 0) + 6);
		await page.mouse.down();
		await page.mouse.move(x, sidebarBox.y + sidebarBox.height - 40, { steps: 8 });
		await page.mouse.up();
		const short = Number(await rail.getAttribute('aria-valuenow'));
		expect(short).toBeLessThanOrEqual(Math.max(fitted, 60));
		const versionsBox = await versions.boundingBox();
		expect(Math.round(versionsBox?.height ?? 0)).toBe(short);

		await sectionToggle(page, 'Versions').click();
		await expect(sectionToggle(page, 'Versions')).toHaveAttribute('aria-expanded', 'false');
		await expect(graph(page)).toBeHidden();
		await expect(rail).toBeHidden();

		await workspace.open(page);
		await showChanges(page);
		await expect(sectionToggle(page, 'Versions')).toHaveAttribute('aria-expanded', 'false');
		await expect(graph(page)).toBeHidden();
		await sectionToggle(page, 'Versions').click();
		await expect(graph(page)).toBeVisible();
		await expect(rail).toHaveAttribute('aria-valuenow', String(short));
		await sectionToggle(page, 'Changes').click();
		await expect(sectionToggle(page, 'Changes')).toHaveAttribute('aria-expanded', 'false');
		await workspace.open(page);
		await showChanges(page);
		await expect(sectionToggle(page, 'Changes')).toHaveAttribute('aria-expanded', 'false');
		await expect(graph(page)).toBeVisible();
	});
});
