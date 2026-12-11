import type { Page } from '@playwright/test';
import { box, editor, expect, openRow, sidebar, test } from '../test';

/** Opens today's daily in the playground from search, on Saturday, November 28, 2026, which its repeating template made */
async function openToday(page: Page): Promise<void> {
	await page.keyboard.press('Meta+k');
	const palette = page.getByRole('dialog', { name: 'Search' });
	await palette.getByRole('textbox', { name: 'Search pages or type a command' }).fill('Today');
	await palette
		.getByRole('group', { name: 'Pages' })
		.getByRole('option', { name: /^Today Daily/ })
		.click();
	await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveText('Today');
}

const TODAY = 'Daily/today.md';

test.describe('dates', () => {
	test.beforeEach(async ({ page }) => {
		// Time runs on from there, since the editor reports typing after a pause measured with Date.now()
		await page.clock.setSystemTime(new Date('2026-11-28T10:00:00'));
	});

	test('should pick a day, read a typed one, include a time and clear it', async ({
		page,
		playground
	}) => {
		await playground.open(page);
		await openToday(page);
		const date = page.locator('[data-property="Date"]');
		const field = page.getByRole('textbox', { name: 'Date', exact: true });

		// Picking a day writes it and closes the picker
		await date.click();
		await expect(field).toHaveValue('Nov 28, 2026');
		await page.getByRole('gridcell', { name: 'Dec 2, 2026', exact: true }).click();
		await expect(field).toBeHidden();
		await expect.poll(() => playground.read(TODAY)).toMatch(/\nDate: 2026-12-02\n/);

		// Typed text reads as a day, also when Escape closes the picker, as Notion keeps it
		await date.click();
		await field.fill('3 Dec');
		await field.press('Escape');
		await expect(field).toBeHidden();
		await expect.poll(() => playground.read(TODAY)).toMatch(/\nDate: 2026-12-03\n/);
		// Numbers read month first, as the window writes a day
		await date.click();
		await field.fill('12/5/2026');
		await field.press('Enter');
		await expect.poll(() => playground.read(TODAY)).toMatch(/\nDate: 2026-12-05\n/);
		await date.click();
		await field.fill('next fri');
		await field.press('Enter');
		await expect.poll(() => playground.read(TODAY)).toMatch(/\nDate: 2026-12-04\n/);

		// Include time starts at 09:00, and the time field reads typed times
		await date.click();
		await page.getByRole('switch', { name: 'Include time' }).click();
		await expect.poll(() => playground.read(TODAY)).toMatch(/\nDate: 2026-12-04T09:00\n/);
		const time = page.getByRole('textbox', { name: 'Time', exact: true });
		await time.fill('2:30pm');
		await time.press('Enter');
		await expect.poll(() => playground.read(TODAY)).toMatch(/\nDate: 2026-12-04T14:30\n/);
		await page.keyboard.press('Escape');
		await expect(date).toContainText('Dec 4, 2026 14:30');

		await date.click();
		await page.getByRole('button', { name: 'Clear', exact: true }).click();
		await expect.poll(() => playground.read(TODAY)).not.toContain('Date:');
	});

	test('should keep a typed day when a press elsewhere or on its value closes the picker', async ({
		page,
		playground
	}) => {
		await playground.open(page);
		await openToday(page);
		const date = page.locator('[data-property="Date"]');
		const field = page.getByRole('textbox', { name: 'Date', exact: true });
		const typed = async (day: string): Promise<void> => {
			await date.click();
			await expect(field).toBeFocused();
			await page.keyboard.type(day);
		};

		await typed('11 Dec');
		// Beside the page's text
		const text = await box(editor(page));
		await page.mouse.click(text.x + text.width - 4, text.y + 4);
		await expect(field).toBeHidden();
		await expect.poll(() => playground.read(TODAY)).toMatch(/\nDate: 2026-12-11\n/);

		await typed('12 Dec');
		await date.click();
		await expect(field).toBeHidden();
		await expect.poll(() => playground.read(TODAY)).toMatch(/\nDate: 2026-12-12\n/);
	});

	test("should set a weekly review's week as a range", async ({ page, playground }) => {
		await playground.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Weekly reviews', exact: true }).click();
		const row = page.getByRole('row').filter({ hasText: '2026-W45' });
		await row.locator('[data-property="Date"]').click();
		await expect(page.getByRole('textbox', { name: 'Start date' })).toHaveValue('Nov 2, 2026');
		await expect(page.getByRole('textbox', { name: 'End date' })).toHaveValue('Nov 8, 2026');
		await expect(page.getByRole('switch', { name: 'End date' })).toBeChecked();

		// With End date on, the first pick is the start and the next the end, the range to the hovered day tinted
		await page.getByRole('gridcell', { name: 'Nov 9, 2026', exact: true }).click();
		await page.getByRole('gridcell', { name: 'Nov 13, 2026', exact: true }).hover();
		await expect(page.getByRole('gridcell', { name: 'Nov 11, 2026', exact: true })).toHaveAttribute(
			'data-in-band'
		);
		await expect(
			page.getByRole('gridcell', { name: 'Nov 14, 2026', exact: true })
		).not.toHaveAttribute('data-in-band');
		await page.getByRole('gridcell', { name: 'Nov 15, 2026', exact: true }).click();
		await expect
			.poll(() => playground.read('weekly-reviews/2026-w45.md'))
			.toMatch(
				/^---\ntitle: 2026-W45\nDate: \{ start: 2026-11-09, end: 2026-11-15 \}\nFocus: Sleep earlier\n/
			);
		await expect(page.getByRole('gridcell', { name: 'Nov 12, 2026', exact: true })).toHaveAttribute(
			'data-in-band'
		);
		await page.keyboard.press('Escape');
		await expect(row).toContainText('Nov 9 → Nov 15, 2026');
	});

	test('should mention today and pages with @, and change a mention in the picker', async ({
		page,
		playground
	}) => {
		await playground.open(page);
		// The repeating Daily template's @{{date}} became the day of the page it made
		await expect
			.poll(() => playground.read(TODAY).catch(() => ''))
			.toContain('Started @2026-11-28.');
		await openToday(page);
		const started = editor(page).getByRole('button', { name: 'Date Today' });
		await expect(started).toBeVisible();

		await editor(page).getByText('Started').click();
		await page.keyboard.press('End');
		await page.keyboard.type(' Call Sam @tod');
		const menu = page.getByRole('listbox', { name: 'Mention' });
		// A page named Today is offered after the day
		await expect(menu.getByRole('option', { name: 'Today' }).first()).toHaveAttribute(
			'aria-selected',
			'true'
		);
		await page.keyboard.press('Enter');
		await page.keyboard.type('about @race');
		await expect(menu.getByRole('option', { name: 'Race plan' })).toBeVisible();
		await page.keyboard.press('Enter');
		await expect(menu).toBeHidden();
		await expect
			.poll(() => playground.read(TODAY))
			.toContain('Started @2026-11-28. Call Sam @2026-11-28 about [[projects/race-plan]] \n');

		// A typed date is offered too, and an @ in an email opens nothing
		await page.keyboard.type('or @dec 9');
		await expect(menu.getByRole('option', { name: 'Dec 9, 2026' })).toBeVisible();
		await page.keyboard.press('Enter');
		await page.keyboard.type('mail sam@example.com');
		await expect(menu).toBeHidden();
		await expect
			.poll(() => playground.read(TODAY))
			.toContain('[[projects/race-plan]] or @2026-12-09 mail sam');

		// Clicking a mention opens the picker on its day
		await editor(page).getByRole('button', { name: 'Date Dec 9, 2026' }).click();
		await expect(page.getByRole('textbox', { name: 'Date', exact: true })).toHaveValue(
			'Dec 9, 2026'
		);
		await page.getByRole('gridcell', { name: 'Dec 10, 2026', exact: true }).click();
		await expect(editor(page).getByRole('button', { name: 'Date Dec 10, 2026' })).toBeVisible();
		await expect.poll(() => playground.read(TODAY)).toContain('or @2026-12-10 mail');
	});

	test('should open a mention’s picker at the chip and put the caret right after it on close', async ({
		page,
		playground
	}) => {
		await playground.open(page);
		await expect
			.poll(() => playground.read(TODAY).catch(() => ''))
			.toContain('Started @2026-11-28.');
		await openToday(page);
		const chip = editor(page).getByRole('button', { name: 'Date Today' });
		const field = page.getByRole('textbox', { name: 'Date', exact: true });

		// Escape closes it with the caret after the chip, not at the top of the page
		await chip.click();
		await expect(field).toBeFocused();
		// Beside the chip's line, above or below it, starting at its left edge
		await expect
			.poll(async () => {
				const [chipBox, pickerBox] = [
					await box(chip),
					await box(page.locator('[data-slot="popover"]'))
				];
				const gap = Math.min(
					Math.abs(pickerBox.y - (chipBox.y + chipBox.height)),
					Math.abs(chipBox.y - (pickerBox.y + pickerBox.height))
				);
				return [gap < 12, Math.abs(pickerBox.x - chipBox.x) < 12];
			})
			.toEqual([true, true]);
		await page.keyboard.press('Escape');
		await expect(field).toBeHidden();
		await page.keyboard.type(' and on');
		await expect.poll(() => playground.read(TODAY)).toContain('Started @2026-11-28 and on.');
		await expect.poll(() => playground.read(TODAY)).toContain('## Plan\n');

		// Enter in its field as well
		await chip.click();
		await field.fill('dec 2');
		await field.press('Enter');
		await expect(field).toBeHidden();
		await page.keyboard.type(',');
		await expect.poll(() => playground.read(TODAY)).toContain('Started @2026-12-02, and on.');
	});

	test('should keep one space after a mention when the next word starts with one', async ({
		page,
		playground
	}) => {
		await playground.open(page);
		await expect
			.poll(() => playground.read(TODAY).catch(() => ''))
			.toContain('Started @2026-11-28.');
		await openToday(page);
		await editor(page).getByText('Started').click();
		await page.keyboard.press('End');
		await page.keyboard.type(' Dinner @tod');
		await page.keyboard.press('Enter');
		await page.keyboard.type(' at 7, see @race');
		await page.keyboard.press('Enter');
		await page.keyboard.type('later');
		await expect
			.poll(() => playground.read(TODAY))
			.toContain(
				'Started @2026-11-28. Dinner @2026-11-28 at 7, see [[projects/race-plan]] later\n'
			);
	});

	test('should show a mention in a daily as written', async ({ page, playground }) => {
		await playground.open(page);
		await page.keyboard.press('Meta+k');
		const palette = page.getByRole('dialog', { name: 'Search' });
		await palette.getByRole('textbox', { name: 'Search pages or type a command' }).fill('bank');
		await palette.getByRole('option', { name: /2026-11-05/ }).click();
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveText('2026-11-05');
		await expect(editor(page).getByRole('button', { name: 'Date Nov 5, 2026' })).toBeVisible();
	});

	test('should show a date property in the Date format set in its picker, as Notion does', async ({
		page,
		workspace
	}) => {
		const schema = await workspace.read('reading-list/database.yaml');
		await workspace.write(
			'reading-list/database.yaml',
			schema.replace(
				'  - name: Rating\n    type: number\n',
				'  - name: Rating\n    type: number\n  - name: Finished\n    type: date\n'
			)
		);
		const row = await workspace.read('reading-list/piranesi.md');
		await workspace.write(
			'reading-list/piranesi.md',
			row.replace('Rating: 5\n', 'Rating: 5\nFinished: 2026-11-28\n')
		);
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		await openRow(page, 'Piranesi');
		const finished = page
			.getByRole('complementary', { name: 'Side peek' })
			.locator('[data-property="Finished"]');
		await expect(finished).toContainText('Nov 28, 2026');

		await finished.click();
		// Notion's Date format ›, its formats beside the picker
		await page.getByRole('button', { name: 'Date format' }).click();
		await page.getByRole('button', { name: 'Relative', exact: true }).click();
		await expect
			.poll(() => workspace.read('reading-list/database.yaml'))
			.toContain('  - name: Finished\n    type: date\n    format: relative\n');
		await page.keyboard.press('Escape');
		await expect(finished).toContainText('Today');
	});

	test('should close the Date format submenu once the pointer rests on another row, and keep it while the pointer heads there, as Notion’s', async ({
		page,
		playground
	}) => {
		await playground.open(page);
		await openToday(page);
		await page.locator('[data-property="Date"]').click();
		const formatRow = page.getByRole('button', { name: 'Date format' });
		const formats = page.getByRole('dialog', { name: 'Date format' });
		// Include time, a row with a switch rather than a button, right under Date format
		const timeRow = page
			.locator('label')
			.filter({ has: page.getByRole('switch', { name: 'Include time' }) });

		// With the real pointer in steps: straight down from Date format onto Include time closes the submenu
		const start = await box(formatRow);
		const from = { x: start.x + start.width / 2, y: start.y + start.height / 2 };
		await page.mouse.move(from.x - 24, from.y);
		await page.mouse.move(from.x, from.y, { steps: 4 });
		await expect(formats).toBeVisible();
		const below = await box(timeRow);
		await page.mouse.move(from.x, below.y + below.height / 2, { steps: 8 });
		await expect(formats).toBeHidden();

		// A diagonal from Date format into the submenu, crossing Include time on the way, keeps it, and its option
		// takes the click
		await page.mouse.move(from.x, from.y, { steps: 4 });
		await expect(formats).toBeVisible();
		const into = await box(formats);
		expect(into.x).toBeGreaterThan(from.x);
		const via = { x: below.x + below.width * 0.75, y: below.y + below.height / 2 };
		const x = into.x + 16;
		const to = { x, y: from.y + ((via.y - from.y) / (via.x - from.x)) * (x - from.x) };
		expect(to.y).toBeLessThan(into.y + into.height);
		await page.mouse.move(to.x, to.y, { steps: 16 });
		await expect(formats).toBeVisible();
		await formats.getByRole('button', { name: 'Relative', exact: true }).click();
		await expect
			.poll(() => playground.read('daily/database.yaml'))
			.toContain('  - name: Date\n    type: date\n    format: relative\n');
	});
});
