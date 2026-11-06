import { expect, test, type Page } from '@playwright/test';
import { benchPart, seedBench } from './fixtures/bench';

async function openList(page: Page): Promise<void> {
	await page.getByTestId('parts-list-tab').click();
	await expect(page.getByTestId('parts-table')).toBeFocused();
}

/** The list in name order, with no group heads between rows, so the arrows are easy to count */
async function ungrouped(page: Page): Promise<void> {
	await page.getByTestId('group-button').click();
	await page.getByRole('option', { name: 'None' }).click();
	await page.getByTestId('parts-table').focus();
}

function row(page: Page, partId: string) {
	return page.locator(`[data-testid="part-row"][data-part-id="${partId}"]`);
}

async function partOf(page: Page, partId: string) {
	return page.evaluate((id) => window.__yadori.document().parts[id], partId);
}

test.describe('parts list keyboard', () => {
	test.beforeEach(async ({ page }) => {
		await seedBench(page);
		await openList(page);
		await ungrouped(page);
	});

	test('should edit status, quantity and price with the keyboard alone, and undo', async ({ page }) => {
		// Prepare: Cable 70, then Cable gland, in name order
		await page.keyboard.press('ArrowDown');
		await page.keyboard.press('ArrowDown');
		await expect(row(page, 'gland').locator('[data-testid="active-cell"]')).toBeVisible();

		// Act: Tab to status and press a number, Tab to quantity and type, Tab to price and type
		await page.keyboard.press('Tab');
		await page.keyboard.press('2');
		await page.keyboard.press('Tab');
		await page.keyboard.type('9');
		await expect(page.getByTestId('cell-editor')).toHaveValue('9');
		await page.keyboard.press('Tab');
		await page.keyboard.type('3,75');
		await page.keyboard.press('Enter');

		// Assert
		const gland = await partOf(page, 'gland');
		expect(gland?.purchase.status).toBe('ordered');
		expect(gland?.extraQuantity).toBe(9);
		expect(gland?.definition.price).toMatchObject({ amount: 3.75, currency: 'EUR' });
		await expect(row(page, 'gland').getByTestId('cell-total')).toHaveText('€ 33.75');

		// Enter moved down a row, as in a spreadsheet
		await expect(row(page, 'converter').locator('[data-testid="active-cell"]')).toBeVisible();

		// Each edit is one Undo step
		await page.keyboard.press('Meta+z');
		expect((await partOf(page, 'gland'))?.definition.price?.amount).toBe(2.4);
		await page.keyboard.press('Meta+z');
		expect((await partOf(page, 'gland'))?.extraQuantity).toBe(6);
		await page.keyboard.press('Meta+Shift+z');
		expect((await partOf(page, 'gland'))?.extraQuantity).toBe(9);
	});

	test('should cancel an edit with Escape and keep the grid working', async ({ page }) => {
		await page.keyboard.press('ArrowDown');
		await page.keyboard.press('Tab');
		await page.keyboard.press('Tab');
		await page.keyboard.type('55');
		await page.keyboard.press('Escape');
		await expect(page.getByTestId('cell-editor')).toHaveCount(0);
		await expect(page.getByTestId('parts-table')).toBeFocused();
		expect((await partOf(page, 'cable-70'))?.extraQuantity).toBe(0);
	});

	test('should keep a cell open with a hint for what it cannot read', async ({ page }) => {
		await page.keyboard.press('ArrowDown');
		await page.keyboard.press('Tab');
		await page.keyboard.press('Tab');
		await page.keyboard.type('x');
		await page.keyboard.press('Enter');
		await expect(page.getByTestId('cell-editor')).toBeVisible();
		await expect(page.getByTestId('cell-editor')).toHaveAttribute('aria-invalid', 'true');
		await expect(page.getByTestId('table-hint')).toContainText('number');
	});

	test('should open a status menu with Space, pick with arrows, and return to the grid', async ({ page }) => {
		await page.keyboard.press('ArrowDown');
		await page.keyboard.press('Tab');
		await page.keyboard.press('Space');
		await expect(page.getByTestId('status-menu')).toBeVisible();
		await page.keyboard.press('ArrowDown');
		await page.keyboard.press('ArrowDown');
		await page.keyboard.press('Enter');
		await expect(page.getByTestId('status-menu')).toHaveCount(0);
		await expect(page.getByTestId('parts-table')).toBeFocused();
		expect((await partOf(page, 'cable-70'))?.purchase.status).toBe('bought');
	});

	test('should select with Shift and set a status for all in one Undo step', async ({ page }) => {
		await page.keyboard.press('ArrowDown');
		await page.keyboard.press('Shift+ArrowDown');
		await page.keyboard.press('Shift+ArrowDown');
		await expect(page.locator('[data-testid="part-row"][aria-selected="true"]')).toHaveCount(3);
		await expect(page.getByTestId('table-hint')).toContainText('3 selected');

		await page.keyboard.press('Alt+3');
		for (const id of ['cable-70', 'gland', 'converter']) {
			expect((await partOf(page, id))?.purchase.status).toBe('bought');
		}
		await page.keyboard.press('Meta+z');
		for (const id of ['cable-70', 'gland', 'converter']) {
			expect((await partOf(page, id))?.purchase.status).toBe('needed');
		}
		await page.keyboard.press('Escape');
		await expect(page.locator('[data-testid="part-row"][aria-selected="true"]')).toHaveCount(0);
	});

	test('should select with Cmd and Shift clicks without opening a peek', async ({ page }) => {
		await row(page, 'fuse-holder').getByTestId('cell-placed').click({ modifiers: ['Meta'] });
		await row(page, 'pump').getByTestId('cell-placed').click({ modifiers: ['Meta'] });
		await expect(page.locator('[data-testid="part-row"][aria-selected="true"]')).toHaveCount(2);
		await expect(page.getByTestId('right-slot')).toHaveAttribute('aria-hidden', 'true');
	});
});

test.describe('parts list peek', () => {
	test.beforeEach(async ({ page }) => {
		await seedBench(page);
		await openList(page);
	});

	test('should open with Enter, follow the cursor, stay usable and close with Escape', async ({ page }) => {
		await page.keyboard.press('ArrowDown');
		await page.keyboard.press('ArrowDown');
		await page.keyboard.press('Enter');
		const peek = page.getByTestId('peek');
		await expect(peek.getByRole('heading', { name: 'Cable 70 mm², red' })).toBeVisible();

		await page.keyboard.press('ArrowDown');
		await page.keyboard.press('ArrowDown');
		await expect(peek.getByRole('heading', { name: 'Hose 13 mm' })).toBeVisible();
		await expect(page.getByTestId('parts-table')).toBeFocused();

		await page.keyboard.press('Escape');
		await expect(page.getByTestId('right-slot')).toHaveAttribute('aria-hidden', 'true');
	});

	test('should open from a click, with drawing, photo, sources, chart and where it is used', async ({ page }) => {
		await row(page, 'battery').getByTestId('cell-name').click();
		const peek = page.getByTestId('peek');
		await expect(peek.getByRole('heading', { name: 'Storage block 200' })).toBeVisible();
		await expect(peek.getByTestId('part-figures').locator('img')).toHaveCount(2);
		await expect(peek.getByTestId('part-facts')).toContainText('320 × 210 × 220 mm');
		await expect(peek.getByTestId('part-facts')).toContainText('Bench datasheet 2026');
		await expect(peek.getByTestId('part-facts')).toContainText('unknown');
		await expect(peek.getByTestId('price-chart')).toBeVisible();
		await expect(peek.getByTestId('where-used')).toContainText('2 placed');
		await expect(peek.getByRole('link', { name: 'Datasheet', exact: true })).toHaveAttribute('href', 'https://example.com/datasheet');
	});

	test('should leave out price history when there is none, and let a price be recorded', async ({ page }) => {
		await row(page, 'gland').getByTestId('cell-name').click();
		const peek = page.getByTestId('peek');
		await expect(peek.getByRole('heading', { name: 'Cable gland' })).toBeVisible();
		await expect(peek.getByTestId('price-history')).toHaveCount(0);

		await peek.getByTestId('add-price-amount').fill('2,10');
		await peek.getByRole('button', { name: 'Record' }).click();
		await expect(peek.getByTestId('price-history')).toContainText('€ 2.10');
		const gland = await partOf(page, 'gland');
		expect(gland?.definition.priceHistory).toHaveLength(1);
		// A part with a price keeps it. The history only records what was seen.
		expect(gland?.definition.price?.amount).toBe(2.4);
	});

	test('should make the first recorded price the part price when it had none', async ({ page }) => {
		await row(page, 'tank').getByTestId('cell-name').click();
		const peek = page.getByTestId('peek');
		await peek.getByTestId('add-price-amount').fill('80');
		await peek.getByRole('button', { name: 'Record' }).click();
		// Beside the peek the table has no room for the Each column, so it shows in the peek and in the row's total
		await expect(peek.getByTestId('peek-each')).toContainText('80');
		await expect(row(page, 'tank').getByTestId('cell-total')).toHaveText('€ 80.00');
	});

	test('should edit from the peek, the same as from the table', async ({ page }) => {
		await row(page, 'gland').getByTestId('cell-name').click();
		const peek = page.getByTestId('peek');
		await peek.getByTestId('peek-quantity').click();
		await peek.getByTestId('peek-quantity-input').fill('8');
		await peek.getByTestId('peek-quantity-input').press('Enter');
		await expect(row(page, 'gland').getByTestId('cell-quantity')).toHaveText('8');
		await peek.getByTestId('status-control').click();
		await page.getByRole('option', { name: 'Bought' }).click();
		await expect(row(page, 'gland').getByTestId('cell-status')).toHaveText('Bought');
	});
});

test.describe('parts list group, filter and sort', () => {
	test.beforeEach(async ({ page }) => {
		await seedBench(page);
		await openList(page);
	});

	test('should group by status and category with subtotals, each currency apart', async ({ page }) => {
		await expect(page.getByTestId('group-water').getByTestId('group-subtotal')).toHaveText('€ 182.00 + $ 47.80, 1 with no price');

		await page.getByTestId('group-button').click();
		await page.getByRole('option', { name: 'Status' }).click();
		await expect(page.getByTestId('group-ordered').getByTestId('group-subtotal')).toHaveText('€ 1,289.00');
		await expect(page.getByTestId('group-ordered')).toContainText('1');
		await expect(row(page, 'inverter')).toBeVisible();

		await page.getByTestId('group-button').click();
		await page.getByRole('option', { name: 'Canvas' }).click();
		await expect(page.getByTestId('group-')).toContainText('Not on a canvas');
	});

	test('should fold and open a group, and keep it through an edit', async ({ page }) => {
		await page.getByRole('button', { name: 'Fold Insulation' }).click();
		await expect(row(page, 'mat')).toHaveCount(0);
		await page.evaluate(() => window.__yadori.run('part.setPurchaseStatus', { id: 'battery', status: 'needed' }));
		await expect(row(page, 'mat')).toHaveCount(0);
		await page.getByRole('button', { name: 'Open Insulation' }).click();
		await expect(row(page, 'mat')).toBeVisible();
	});

	test('should filter by typing and by status, with removable chips and an honest empty result', async ({ page }) => {
		await page.keyboard.press('/');
		const form = page.getByTestId('filter-form');
		await form.getByRole('textbox').fill('valve');
		await expect(row(page, 'valve')).toBeVisible();
		await expect(row(page, 'pump')).toHaveCount(0);
		await form.getByRole('textbox').press('Enter');
		await expect(page.getByTestId('filter-chips')).toContainText('valve');

		await page.getByTestId('filter-button').click();
		await page.getByTestId('filter-form').getByRole('textbox').fill('nothing like this');
		await page.getByTestId('filter-form').getByRole('textbox').press('Enter');
		await expect(page.getByText('Nothing matches this filter.')).toBeVisible();
		await page.getByRole('button', { name: 'Clear it' }).click();
		await expect(row(page, 'pump')).toBeVisible();
		await expect(page.getByTestId('filter-chips')).toHaveCount(0);
	});

	test('should show the lines with no price from the budget', async ({ page }) => {
		await expect(page.getByTestId('budget')).toContainText('known so far');
		await page.getByTestId('budget-missing').click();
		await expect(page.locator('[data-testid="part-row"]')).toHaveCount(2);
		await expect(row(page, 'tank')).toBeVisible();
		await expect(row(page, 'panel')).toBeVisible();
	});

	test('should sort from a column head, with unknown last both ways', async ({ page }) => {
		await page.getByTestId('group-button').click();
		await page.getByRole('option', { name: 'None' }).click();
		const names = () => page.locator('[data-testid="part-row"]').first().getAttribute('data-part-id');
		await page.getByTestId('column-each').click();
		await expect.poll(names).toBe('gland');
		await page.getByTestId('column-each').click();
		await expect.poll(names).toBe('inverter');
	});

	test('should remember the group across view changes', async ({ page }) => {
		await page.getByTestId('group-button').click();
		await page.getByRole('option', { name: 'Status' }).click();
		await page.getByRole('tab').nth(1).click();
		await page.getByTestId('parts-list-tab').click();
		await expect(page.getByTestId('group-needed')).toBeVisible();
	});
});

test.describe('parts list adding and budget', () => {
	test('should add by typing, keeping focus for the next one, and undo', async ({ page }) => {
		await seedBench(page);
		await openList(page);
		await page.keyboard.press('+');
		const field = page.getByTestId('add-part');
		await expect(field).toBeFocused();
		await field.fill('Grommet');
		await field.press('Enter');
		await expect(field).toHaveValue('');
		await expect(field).toBeFocused();
		await expect(row(page, 'grommet')).toBeVisible();
		await expect(row(page, 'grommet').getByTestId('cell-placed')).toHaveText('List only');
		await expect(row(page, 'grommet').getByTestId('cell-each')).toHaveText('Add price');
		await expect(row(page, 'grommet').getByTestId('cell-total')).toHaveText('?');
		await expect(page.getByTestId('budget-missing')).toContainText('3');

		await page.evaluate(() => {
			window.__yadori.undo();
		});
		await expect(row(page, 'grommet')).toHaveCount(0);
	});

	test('should add under a group from its head, taking its category', async ({ page }) => {
		await seedBench(page);
		await openList(page);
		await page.getByTestId('group-insulation').hover();
		await page.getByTestId('group-insulation').getByTestId('group-add').click();
		const field = page.getByTestId('add-part');
		await expect(field).toBeFocused();
		await field.fill('Foam strip');
		await field.press('Enter');
		await expect(row(page, 'foam-strip')).toBeVisible();
		expect((await partOf(page, 'foam-strip'))?.definition.category).toBe('insulation');
		await field.press('Escape');
		await expect(page.getByTestId('parts-table')).toBeFocused();
	});

	test('should offer matches from the Catalog while typing', async ({ page }) => {
		await seedBench(page);
		await openList(page);
		await page.evaluate(() => {
			window.__yadori.run('part.remove', { id: 'monitor' });
		});
		await page.keyboard.press('+');
		await page.getByTestId('add-part').fill('monitor');
		await expect(page.getByTestId('add-matches')).toContainText('Monitor unit');
		await page.getByTestId('add-part').press('ArrowDown');
		await page.getByTestId('add-part').press('Enter');
		await expect(row(page, 'monitor')).toBeVisible();
		expect((await partOf(page, 'monitor'))?.origin?.packId).toBe('bench');
	});

	test('should say a total is complete only when every line has a price', async ({ page }) => {
		await seedBench(page);
		await openList(page);
		await expect(page.getByTestId('budget')).toContainText('known so far');
		await page.evaluate(() => {
			const hook = window.__yadori;
			const price = { amount: 1, currency: 'EUR', date: null, link: null };
			hook.runAll([
				{ name: 'part.edit', input: { id: 'panel', price } },
				{ name: 'part.edit', input: { id: 'tank', price } },
				{ name: 'part.setPricePaid', input: { id: 'mat', pricePaid: { amount: 1, currency: 'EUR' } } },
				{ name: 'run.setMaterial', input: { id: 'r5', materialId: 'cable-70' } }
			]);
		});
		await expect(page.getByTestId('budget')).toContainText('total');
		await expect(page.getByTestId('budget')).not.toContainText('known so far');
	});

	test('should show the roll plan from materials, one bar per roll, and go to a run', async ({ page }) => {
		await seedBench(page);
		await openList(page);
		const plan = page.getByTestId('roll-plan');
		await plan.scrollIntoViewIfNeeded();
		await expect(plan.getByTestId('roll-plan-row')).toHaveCount(2);
		await expect(plan.getByTestId('roll-plan-row').first()).toContainText('Cable 70 mm², red');
		// Three runs that each fill most of a roll take three rolls, as no run is made from leftovers
		await expect(plan.getByTestId('roll-plan-row').first().getByTestId('roll-bar')).toHaveCount(3);
		await expect(plan).toContainText('1 connection has no material yet');
		await plan.getByTestId('roll-plan-row').nth(1).getByRole('button').first().click();
		await expect.poll(() => page.evaluate(() => window.__yadoriCanvas.$selection.value)).toEqual([{ kind: 'run', id: 'r4' }]);
	});

	test('should be honest when the list is empty, with the name field ready', async ({ page }) => {
		await page.goto('/');
		await page.waitForFunction(() => window.__yadori != null);
		// A project being started has no tabs yet, and the key is there from the first second
		await page.keyboard.press('Meta+1');
		await expect(page.getByText('Nothing on the list yet.')).toBeVisible();
		await expect(page.getByTestId('add-part')).toBeFocused();
		await page.getByTestId('add-part').fill('First line');
		await page.getByTestId('add-part').press('Enter');
		await expect(row(page, 'first-line')).toBeVisible();
		// The table replaced the empty state, and the next name can go straight in
		await expect(page.getByTestId('add-part')).toBeFocused();
	});

	test('should hand a dragged row to the shell, and treat a short press as a click', async ({ page }) => {
		await seedBench(page);
		await openList(page);
		const box = await row(page, 'monitor').boundingBox();
		if (box == null) {
			throw new Error('No row');
		}
		await page.mouse.move(box.x + 200, box.y + 16);
		await page.mouse.down();
		await page.mouse.move(box.x + 220, box.y + 40, { steps: 3 });
		await expect(page.getByTestId('drag-ghost')).toContainText('Monitor unit');
		await page.keyboard.press('Escape');
		await page.mouse.up();
		await expect(page.getByTestId('drag-ghost')).toHaveCount(0);
		await expect(page.getByTestId('right-slot')).toHaveAttribute('aria-hidden', 'true');
	});
});

test('should stay instant with 500 rows', async ({ page }) => {
	await seedBench(page);
	await page.evaluate((partText) => {
		const hook = window.__yadori;
		const part = JSON.parse(partText) as ReturnType<typeof benchPart>;
		const commands = Array.from({ length: 500 }, (_, index) => {
			const id = `line-${String(index).padStart(3, '0')}`;
			return { name: 'part.add', input: { id, definition: { ...part, id, name: `Line ${String(index).padStart(3, '0')}`, category: `shelf-${String(index % 12)}` }, extraQuantity: 1 } };
		});
		const [isOk] = hook.runAll(commands);
		if (!isOk) {
			throw new Error('Could not add the lines');
		}
	}, JSON.stringify(benchPart('line', 'Line', { price: { amount: 3.5, currency: 'EUR', date: null, link: null } })));
	await openList(page);

	// Only what's near the view is in the page
	expect(await page.locator('[data-testid="part-row"]').count()).toBeLessThan(60);

	// Arrow keys answer within a frame or two, with paint
	const movement = await page.evaluate(async () => {
		const grid = document.querySelector<HTMLElement>('[data-testid="parts-table"]');
		if (grid == null) {
			throw new Error('No grid');
		}
		const key = (name: string): void => {
			grid.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true }));
		};
		const times: number[] = [];
		for (let index = 0; index < 60; index += 1) {
			const start = performance.now();
			key('ArrowDown');
			await new Promise(requestAnimationFrame);
			times.push(performance.now() - start);
		}
		return times.sort((a, b) => a - b)[Math.floor(times.length * 0.95)];
	});
	expect(movement).toBeLessThan(50);

	// A typed edit lands, analysis and all, without a wait a person could notice
	const edit = await page.evaluate(() => {
		const start = performance.now();
		window.__yadori.run('part.setExtraQuantity', { id: 'line-100', extraQuantity: 4 });
		return performance.now() - start;
	});
	expect(edit).toBeLessThan(100);

	// Jumping to the end scrolls and fills straight away
	await page.keyboard.press('Meta+ArrowDown');
	await expect(page.getByTestId('add-row')).toBeVisible();
	console.log(`500 rows: arrow p95 ${String(movement)} ms, edit with analysis ${String(edit)} ms`);
});
