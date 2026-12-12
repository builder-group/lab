import type { Page } from '@playwright/test';
import {
	box,
	clickOnHover,
	dragRow,
	expect,
	linkedView,
	openDatabase,
	recordAfterRelease,
	recordFewest,
	rowHandle,
	rowTitles,
	settled,
	sidebar,
	tableRow,
	test,
	titled,
	type TWorkspace
} from '../test';

/** Adds `view` to the Projects database, saved as a version, and opens it */
async function withView(
	page: Page,
	playground: TWorkspace,
	name: string,
	view: string
): Promise<void> {
	const schema = await playground.read('projects/database.yaml');
	await playground.write('projects/database.yaml', `${schema.trimEnd()}\n${view}`);
	playground.commit(`Add ${name}`);
	await playground.open(page);
	await openDatabase(page, 'Projects');
	await page.getByRole('button', { name, exact: true }).click();
}

const ALL = `  - name: All
    columns: [Stage, Hours]
`;

const BY_TITLE = [
	'Balcony garden',
	'Budget spreadsheet',
	'Chapter outline',
	'Gym routine v2',
	'Newsletter',
	'Race plan'
];

const BY_HOURS = `  - name: By hours
    sort:
      - property: Hours
        direction: descending
    columns: [Stage, Hours]
`;

// Where a view shows, and how a test's name says it
const PLACES = [
	['page', 'on the database’s page'],
	['inline database', 'in an inline database in a page'],
	['linked view', 'in a linked view']
] as const;

/**
 * Shows the Projects database sorted by Hours, most first, in `place`: on its page, as an inline database in another
 * page, or as a linked view there. Answers the file the view is kept in.
 */
async function showSorted(
	page: Page,
	playground: TWorkspace,
	place: 'page' | 'inline database' | 'linked view'
): Promise<string> {
	if (place === 'linked view') {
		const keys = ['sort:', '  - property: Hours', '    direction: descending'];
		const block = linkedView('By hours', 'projects', ...keys, 'columns: [Stage, Hours]');
		await playground.write('shelf.md', titled('Shelf', `Intro\n\n${block}`));
	} else {
		const schema = await playground.read('projects/database.yaml');
		await playground.write(
			'projects/database.yaml',
			schema.replace('views:\n', `views:\n${BY_HOURS}`)
		);
		const block = '```kioku.view@1\ndatabase: projects\n```\n';
		await playground.write('shelf.md', titled('Shelf', `Intro\n\n${block}`));
	}
	playground.commit('Show the projects by hours');
	await playground.open(page);
	if (place === 'page') {
		await openDatabase(page, 'Projects');
		return 'projects/database.yaml';
	}
	await sidebar(page).getByRole('treeitem', { name: 'Shelf' }).click();
	return place === 'linked view' ? 'shelf.md' : 'projects/database.yaml';
}

test.describe('row drag', () => {
	test('should drag a row by its handle into the view’s order, with the selected rows together, as Notion does', async ({
		page,
		playground
	}) => {
		await withView(page, playground, 'All', ALL);
		await expect.poll(() => rowTitles(page)).toEqual(BY_TITLE);

		// The drop line shows where the row lands, and the drop keeps the order in the view, the row showing there from
		// the release on
		const frames = await recordAfterRelease(tableRow(page, 'Race plan'));
		await dragRow(page, 'Race plan', 'Budget spreadsheet');
		await expect
			.poll(() => rowTitles(page))
			.toEqual([
				'Balcony garden',
				'Race plan',
				'Budget spreadsheet',
				'Chapter outline',
				'Gym routine v2',
				'Newsletter'
			]);
		await expect(page.locator('[data-drop-line]')).toBeHidden();
		await expect
			.poll(() => playground.read('projects/database.yaml'))
			.toMatch(/order:\n\s+- balcony-garden\n\s+- race-plan\n\s+- budget-spreadsheet/);
		await settled(page);
		const top = (await box(tableRow(page, 'Race plan'))).y;
		expect(new Set((await frames()).map((at) => at.y))).toEqual(new Set([top]));

		// The dropped row stays selected, until Escape. Ticked rows go together, in their order, wherever the one dragged is among them
		await page.keyboard.press('Escape');
		for (const title of ['Chapter outline', 'Newsletter']) {
			await clickOnHover(
				tableRow(page, title).locator('[data-row-title]'),
				page.getByRole('checkbox', { name: `Select ${title}` })
			);
		}
		await dragRow(page, 'Newsletter', 'Balcony garden');
		await expect
			.poll(() => rowTitles(page))
			.toEqual([
				'Chapter outline',
				'Newsletter',
				'Balcony garden',
				'Race plan',
				'Budget spreadsheet',
				'Gym routine v2'
			]);
		await expect(page.getByRole('row', { selected: true })).toHaveCount(2);
	});

	test('should draw the drop line across the whole table, Name too, and select the rows carried from the grab on, as Notion does', async ({
		page,
		playground
	}) => {
		await withView(page, playground, 'All', ALL);
		const selected = page.getByRole('row', { selected: true });
		const handle = await rowHandle(page, 'Race plan');
		const from = await box(handle);
		const to = await box(tableRow(page, 'Budget spreadsheet'));
		await page.mouse.move(from.x + 8, from.y + 8);
		await page.mouse.down();
		await page.mouse.move(from.x + 20, from.y, { steps: 3 });
		await expect(selected).toHaveCount(1);
		await expect(selected).toContainText('Race plan');
		await page.mouse.move(from.x + 60, to.y + 4, { steps: 5 });

		const line = page.locator('[data-drop-line]');
		await expect(line).toBeVisible();
		const drawn = await box(line);
		const name = await box(tableRow(page, 'Budget spreadsheet').locator('td').first());
		expect(Math.round(drawn.x)).toBe(Math.round(name.x));
		// Over Name's cell, which stays in place by lying over the others
		const isOnTop = await line.evaluate((element, x) => {
			const { top, height } = element.getBoundingClientRect();
			(element as HTMLElement).style.pointerEvents = 'auto';
			const isLine = document.elementFromPoint(x, top + height / 2) === element;
			(element as HTMLElement).style.pointerEvents = '';
			return isLine;
		}, name.x + 4);
		expect(isOnTop).toBe(true);

		await page.mouse.up();
		await expect.poll(() => rowTitles(page)).toContain('Race plan');
		await expect.poll(async () => (await rowTitles(page))[1]).toBe('Race plan');
		await expect(tableRow(page, 'Race plan')).toHaveAttribute('aria-selected', 'true');
		// The keys act on it: Escape lets it go
		await page.keyboard.press('Escape');
		await expect(selected).toHaveCount(0);
	});

	test('should open the row’s menu from a click on its handle, selecting the row, as Notion does', async ({
		page,
		playground
	}) => {
		await withView(page, playground, 'All', ALL);
		await (await rowHandle(page, 'Newsletter')).click();
		const menu = page.getByRole('menu');
		await expect(menu.getByRole('menuitem')).toHaveText([
			'Open',
			'Open as full page',
			'Open in new tab',
			'Add to Favorites',
			'Edit icon',
			'Copy link',
			'Duplicate',
			'Move to…',
			'Move to Trash'
		]);
		await expect(tableRow(page, 'Newsletter')).toHaveAttribute('aria-selected', 'true');
		await page.keyboard.press('Escape');
		await expect(menu).toBeHidden();
		// Nothing was moved by the click
		expect(await rowTitles(page)).toEqual(BY_TITLE);
	});

	// A view is one concept wherever it shows: the same drop asks the same question on the database's page, in an
	// inline database in another page and in a linked view, and the rows never blank as it opens or as they land
	for (const [place, where] of PLACES) {
		test(`should ask to remove the sort on a drop, keeping the sorted rows with the drop as the order, as Notion does, ${where}`, async ({
			page,
			playground
		}) => {
			const kept = await showSorted(page, playground, place);
			const sorted = [
				'Chapter outline',
				'Gym routine v2',
				'Newsletter',
				'Race plan',
				'Budget spreadsheet',
				'Balcony garden'
			];
			await expect.poll(() => rowTitles(page)).toEqual(sorted);
			const fewest = await recordFewest(page, 'tr[data-row-path]');

			// Don't remove leaves the rows and the sort
			await dragRow(page, 'Balcony garden', 'Gym routine v2');
			const question = page.getByRole('dialog', { name: 'Would you like to remove sorting?' });
			await question.getByRole('button', { name: "Don't remove" }).click();
			await expect(question).toBeHidden();
			expect(await rowTitles(page)).toEqual(sorted);

			// Remove takes the sort away and keeps the rows as they showed, with the drop
			await dragRow(page, 'Balcony garden', 'Gym routine v2');
			await expect(question.getByRole('button', { name: 'Remove', exact: true })).toBeFocused();
			await question.getByRole('button', { name: 'Remove', exact: true }).click();
			const dropped = [
				'Chapter outline',
				'Balcony garden',
				'Gym routine v2',
				'Newsletter',
				'Race plan',
				'Budget spreadsheet'
			];
			await expect.poll(() => rowTitles(page)).toEqual(dropped);
			await expect
				.poll(() => playground.read(kept))
				.toMatch(/order:\n\s+- chapter-outline\n\s+- balcony-garden\n\s+- gym-routine-v2/);
			expect(await playground.read(kept)).not.toContain('direction: descending');
			await settled(page);
			expect(await fewest()).toBe(sorted.length);
		});
	}

	test('should give a row dragged into another group the group’s value, as a board’s card gets its column’s', async ({
		page,
		playground
	}) => {
		await withView(
			page,
			playground,
			'By stage',
			`  - name: By stage
    group_by:
      property: Stage
    columns: [Hours]
`
		);
		await expect(tableRow(page, 'Balcony garden')).toBeVisible();
		// From the release on it shows in Shipped, its own group gone as the table hides an empty one
		const frames = await recordAfterRelease(tableRow(page, 'Balcony garden'));
		await dragRow(page, 'Balcony garden', 'Race plan');
		await expect
			.poll(() => playground.read('projects/balcony-garden.md'))
			.toContain('Stage: Shipped');
		// It lands between Budget spreadsheet and Race plan, in Shipped's order
		await expect
			.poll(() => rowTitles(page))
			.toEqual([
				'Chapter outline',
				'Gym routine v2',
				'Newsletter',
				'Budget spreadsheet',
				'Balcony garden',
				'Race plan'
			]);
		await expect
			.poll(() => playground.read('projects/database.yaml'))
			.toMatch(/order:\n\s+- budget-spreadsheet\n\s+- balcony-garden\n\s+- race-plan/);
		await settled(page);
		const top = (await box(tableRow(page, 'Balcony garden'))).y;
		expect(new Set((await frames()).map((at) => at.y))).toEqual(new Set([top]));

		// The value and the order undo as one step
		await page.keyboard.press('Meta+z');
		await expect.poll(() => playground.read('projects/balcony-garden.md')).toContain('Stage: Idea');
		await expect.poll(() => playground.read('projects/database.yaml')).not.toContain('order:');
	});
});
