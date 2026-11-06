import { expect, test, type Page } from '@playwright/test';
import { injectExplainedFindings, seedBench } from './fixtures/bench';

const CANVAS_TAB = 3;

async function select(page: Page, refs: { kind: string; id: string }[]): Promise<void> {
	await page.getByRole('tab').nth(CANVAS_TAB).click();
	await page.evaluate((items) => {
		window.__yadoriCanvas.select(items as never);
	}, refs);
}

test.describe('sidebar parts tab', () => {
	test('should sort parts into Not placed, Placed and List only with counts, and a click selects on the canvas', async ({ page }) => {
		await seedBench(page);
		await expect(page.getByTestId('section-not-placed')).toContainText('Monitor unit');
		await expect(page.getByTestId('section-not-placed')).toContainText('0/1');
		await expect(page.getByTestId('section-placed')).toContainText('Storage block 200');
		await expect(page.getByTestId('section-placed')).toContainText('2/2');
		await expect(page.getByTestId('section-list-only')).toContainText('Insulation mat');
		await expect(page.getByTestId('section-list-only')).toContainText('12 m²');

		await page.locator('[data-testid="sidebar-part"][data-part-id="battery"]').click();
		await expect.poll(() => page.evaluate(() => window.__yadoriCanvas.$selection.value.map((ref) => ref.id).sort())).toEqual(['b1', 'b2']);
		await expect(page.getByTestId('selection-panel')).toBeVisible();
	});

	test('should open the peek for a part with nothing to select', async ({ page }) => {
		await seedBench(page);
		await page.locator('[data-testid="sidebar-part"][data-part-id="mat"]').click();
		await expect(page.getByTestId('peek')).toBeVisible();
	});

	test('should offer dragging from a row', async ({ page }) => {
		await seedBench(page);
		const box = await page.locator('[data-testid="sidebar-part"][data-part-id="monitor"]').boundingBox();
		if (box == null) {
			throw new Error('No row');
		}
		await page.mouse.move(box.x + 40, box.y + 10);
		await page.mouse.down();
		await page.mouse.move(box.x + 150, box.y + 30, { steps: 4 });
		await expect(page.getByTestId('drag-ghost')).toContainText('Monitor unit');
		// Over the canvas the ghost becomes the part where it will land, and letting go places it
		await page.mouse.move(box.x + 500, box.y + 200, { steps: 4 });
		await expect(page.getByTestId('drop-ghost')).toBeVisible();
		await page.mouse.up();
		await expect.poll(() => page.evaluate(() => Object.values(window.__yadori.document().placements).filter((placement) => placement.partId === 'monitor').length)).toBe(1);
	});
});

test.describe('catalog tab', () => {
	test.beforeEach(async ({ page }) => {
		await seedBench(page);
		await page.getByRole('tab', { name: 'Catalog' }).click();
	});

	test('should search and show the key spec, including parts that are not electrical', async ({ page }) => {
		await page.getByTestId('catalog-search').fill('insulation mat');
		const rows = page.getByTestId('catalog-part');
		await expect(rows).toHaveCount(1);
		await expect(rows.first()).toContainText('by the m²');
	});

	test('should add to the list only with the add button, and ask for one more the second time', async ({ page }) => {
		await page.evaluate(() => {
			window.__yadori.run('part.remove', { id: 'monitor' });
		});
		await page.getByTestId('catalog-search').fill('monitor');
		const row = page.getByTestId('catalog-part').first();
		await row.hover();
		await row.getByTestId('catalog-add').click();
		const first = await page.evaluate(() => {
			const document = window.__yadori.document();
			return { extra: document.parts['bench/monitor']?.extraQuantity ?? document.parts['monitor']?.extraQuantity, placed: Object.values(document.placements).filter((placement) => placement.partId === 'monitor').length };
		});
		expect(first).toEqual({ extra: 1, placed: 0 });
		await row.getByTestId('catalog-add').click();
		expect(await page.evaluate(() => window.__yadori.document().parts['monitor']?.extraQuantity)).toBe(2);
	});

	test('should add the first result with Enter from the search field', async ({ page }) => {
		await page.evaluate(() => {
			window.__yadori.run('part.remove', { id: 'monitor' });
		});
		await page.getByTestId('catalog-search').fill('monitor');
		await page.getByTestId('catalog-search').press('Enter');
		expect(await page.evaluate(() => window.__yadori.document().parts['monitor'] != null)).toBe(true);
	});

	test('should show how to ask an agent for an empty result, or add a plain box', async ({ page, context }) => {
		await context.grantPermissions(['clipboard-read', 'clipboard-write']);
		await page.getByTestId('catalog-search').fill('Whale Gulper 220');
		await expect(page.getByTestId('catalog-empty')).toContainText('Not in the Catalog yet');
		const prompt = await page.getByTestId('catalog-prompt').textContent();
		expect(prompt).toContain('Whale Gulper 220');
		await page.getByTestId('catalog-empty').getByRole('button', { name: 'Copy', exact: true }).click();
		await expect(page.getByTestId('catalog-empty').getByRole('button', { name: 'Copied' })).toBeVisible();
		expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(prompt);

		await page.getByTestId('catalog-add-by-hand').click();
		expect(await page.evaluate(() => window.__yadori.document().parts['whale-gulper-220']?.definition.name)).toBe('Whale Gulper 220');
	});

	test('should reach the search from anywhere with Cmd+K', async ({ page }) => {
		await page.getByRole('tab', { name: 'Parts', exact: true }).click();
		await page.keyboard.press('Meta+k');
		await page.getByTestId('command-palette-input').fill('search the catalog');
		await page.keyboard.press('Enter');
		await expect(page.getByTestId('catalog-search')).toBeFocused();
	});

	test('should stay light with hundreds of parts', async ({ page }) => {
		await page.evaluate(() => {
			const hook = window.__yadori;
			const pack = hook.catalog().find((one) => one.manifest.id === 'bench');
			if (pack == null) {
				throw new Error('No pack');
			}
			const template = pack.parts[0];
			if (template == null) {
				throw new Error('No part');
			}
			const parts = Array.from({ length: 800 }, (_, index) => ({ ...template, id: `extra-${String(index)}`, name: `Extra part ${String(index)}`, category: `shelf-${String(index % 20)}` }));
			hook.setPacks([{ ...pack, parts }]);
		});
		// Past a size, categories start folded so the list reads as shelves
		await expect(page.getByTestId('catalog-section')).toHaveCount(20);
		await page.getByTestId('catalog-search').fill('extra part 79');
		await expect(page.getByTestId('catalog-part').first()).toBeVisible();
		expect(await page.getByTestId('catalog-part').count()).toBeLessThan(40);
	});
});

test.describe('selection panel', () => {
	test.beforeEach(async ({ page }) => {
		await seedBench(page);
	});

	test('should show a part with drawing, photo, size, facts and ports, in one column with no tabs', async ({ page }) => {
		await select(page, [{ kind: 'placement', id: 'b1' }]);
		const panel = page.getByTestId('selection-panel');
		await expect(panel.getByRole('heading', { name: 'Storage block 200' })).toBeVisible();
		await expect(panel.getByTestId('part-figures').locator('img')).toHaveCount(2);
		await expect(panel.getByTestId('part-facts')).toContainText('320 × 210 × 220 mm');
		await panel.getByTestId('part-ports-toggle').click();
		await expect(panel.getByTestId('part-ports')).toContainText('Bench line');
		await expect(panel.getByRole('tablist')).toHaveCount(0);
	});

	test('should offer typing a size for a part with none, and say it is not to scale until then', async ({ page }) => {
		await select(page, [{ kind: 'placement', id: 't1' }]);
		const panel = page.getByTestId('selection-panel');
		await expect(panel.getByTestId('size-unknown')).toContainText('not to scale');
		await expect(panel.getByRole('button', { name: 'Copy prompt' })).toBeVisible();
		await panel.getByTestId('size-input').fill('400 x 300 x 200');
		await panel.getByTestId('size-input').press('Enter');
		await expect(panel.getByTestId('size-unknown')).toHaveCount(0);
		await expect(panel.getByTestId('part-facts')).toContainText('400 × 300 × 200 mm');
		await page.evaluate(() => {
			window.__yadori.undo();
		});
		await expect(panel.getByTestId('size-unknown')).toBeVisible();
	});

	test('should confirm a drawn length in one click, and go back to it', async ({ page }) => {
		await select(page, [{ kind: 'run', id: 'r1' }]);
		const panel = page.getByTestId('selection-panel');
		await expect(panel.getByTestId('length-row')).toContainText('estimate');
		await panel.getByTestId('confirm-length').click();
		await expect(panel.getByTestId('length-row')).toContainText('confirmed');
		expect(await page.evaluate(() => window.__yadori.document().runs['r1']?.length.status)).toBe('confirmed');
		await panel.getByTestId('unconfirm-length').click();
		await expect(panel.getByTestId('length-row')).toContainText('estimate');
	});

	test('should show the roll a connection is on, and which runs that roll feeds', async ({ page }) => {
		await select(page, [{ kind: 'run', id: 'r1' }]);
		const panel = page.getByTestId('selection-panel');
		await panel.getByTestId('roll-link').click();
		await expect(panel.getByTestId('roll-runs')).toContainText('Storage block 200 to Inverter 3000');
		await expect(panel.getByTestId('roll-left')).toContainText('m');
	});

	test('should show a roll in hand: length left and runs', async ({ page }) => {
		await page.getByRole('tab').nth(CANVAS_TAB).click();
		await page.evaluate(() => {
			window.__yadoriCanvas.$heldMaterial.set('cable-70');
		});
		const panel = page.getByTestId('selection-panel');
		await expect(panel.getByRole('heading', { name: 'Cable 70 mm², red' })).toBeVisible();
		await expect(panel.getByTestId('roll-runs')).toContainText('Inverter 3000');
	});

	test('should tuck conditions away until asked', async ({ page }) => {
		await select(page, [{ kind: 'run', id: 'r1' }]);
		const panel = page.getByTestId('selection-panel');
		await expect(panel.getByTestId('connection-conditions')).toHaveCount(0);
		await panel.getByTestId('conditions-toggle').click();
		await panel.locator('[data-condition=ambient]').click();
		await page.getByTestId('condition-typed').fill('40');
		await page.keyboard.press('Enter');
		expect(await page.evaluate(() => window.__yadori.document().runs['r1']?.conditions?.['ambient']?.value)).toBe(40);
	});

	test('should choose a material from the list, or from the Catalog, which adds it', async ({ page }) => {
		await select(page, [{ kind: 'run', id: 'r5' }]);
		const panel = page.getByTestId('selection-panel');
		await expect(panel.getByRole('heading', { name: 'x' })).toHaveCount(0);
		await panel.getByTestId('material-button').click();
		await page.getByTestId('material-menu').getByRole('option', { name: 'Hose 13 mm' }).click();
		expect(await page.evaluate(() => window.__yadori.document().runs['r5']?.materialId)).toBe('hose-13');
	});

	test('should show a frame, a note, and several things', async ({ page }) => {
		await select(page, [{ kind: 'frame', id: 'wall' }]);
		const panel = page.getByTestId('selection-panel');
		await expect(panel.getByTestId('name-field')).toHaveValue('Power wall');
		await panel.getByTestId('frame-real-size').uncheck();
		expect(await page.evaluate(() => window.__yadori.document().frames['wall']?.isRealSize)).toBe(false);

		await select(page, [{ kind: 'note', id: 'n1' }]);
		await page.getByTestId('note-text').fill('Changed');
		await page.getByTestId('note-text').blur();
		expect(await page.evaluate(() => window.__yadori.document().notes['n1']?.text)).toBe('Changed');

		await select(page, [
			{ kind: 'placement', id: 'b1' },
			{ kind: 'placement', id: 'p1' },
			{ kind: 'run', id: 'r1' }
		]);
		await expect(panel.getByTestId('selection-counts')).toHaveText('2 parts, 1 connection');
		await expect(panel).toContainText('€ 767.00');
	});
});

test.describe('layers of explanation', () => {
	test('should go value, question mark, working, then the Guide with this project\'s numbers', async ({ page }) => {
		await seedBench(page);
		await injectExplainedFindings(page);
		await select(page, [{ kind: 'run', id: 'r5' }]);
		const panel = page.getByTestId('selection-panel');

		// Layer 1: only the value
		await expect(panel.getByTestId('connection-value')).toContainText('6 mm²');
		await expect(panel.getByTestId('working')).toHaveCount(0);

		// Layer 2: one sentence and the deciding number
		await panel.getByTestId('connection-value').getByTestId('question-mark').click();
		const popover = page.getByTestId('explain-popover');
		await expect(popover).toContainText('2.6% against a limit of 3%');
		await expect(popover).toContainText('Voltage drop');

		// Layer 3: inline, with what each test asks for, the formula with numbers, and the source
		await popover.getByRole('button', { name: 'Show working' }).click();
		const working = panel.getByTestId('working');
		await expect(working).toContainText('Voltage drop target decides');
		await expect(working).toContainText('Coordination');
		await expect(working).toContainText('2 · 5.4 · 10 · 0.0175 / 6 = 0.32 V');
		await expect(working).toContainText('L, run, confirmed');
		await expect(working.getByRole('link', { name: 'Bench standard, section 4' })).toBeVisible();

		// Layer 4: the formula name opens the article beside the canvas, with the numbers
		await working.getByTestId('working-guide-link').click();
		const guide = page.getByTestId('guide-panel');
		await expect(guide.getByTestId('guide-breadcrumb')).toContainText('Voltage drop');
		await expect(guide.getByTestId('guide-formula')).toContainText('ΔV');
		await expect(guide.getByTestId('in-your-project')).toContainText('2 · 5.4 · 10 · 0.0175 / 6 = 0.32 V');
		await expect(guide.getByTestId('guide-numbers-note')).toContainText('from your project');
		await expect(guide.getByTestId('guide-article')).toContainText('carries 10 A over 5.4 m');
		await expect(guide.getByTestId('guide-sources').getByRole('link')).toHaveAttribute('href', 'https://example.com/source');
	});

	test('should accept a suggestion with one click, and undo it', async ({ page }) => {
		await seedBench(page);
		await injectExplainedFindings(page);
		await select(page, [{ kind: 'run', id: 'r5' }]);
		await page.getByTestId('accept-suggestion').click();
		expect(await page.evaluate(() => window.__yadori.document().runs['r5']?.materialId)).toBe('cable-70');
		await page.evaluate(() => {
			window.__yadori.undo();
		});
		expect(await page.evaluate(() => window.__yadori.document().runs['r5']?.materialId)).toBeNull();
	});

	test('should show no question mark where there is nothing to explain', async ({ page }) => {
		await seedBench(page);
		await select(page, [{ kind: 'run', id: 'r4' }]);
		const panel = page.getByTestId('selection-panel');
		await expect(panel.getByTestId('length-row')).toContainText('confirmed');
		await expect(panel.getByTestId('length-row').getByTestId('question-mark')).toHaveCount(0);
	});
});

test.describe('checks list', () => {
	test.beforeEach(async ({ page }) => {
		await seedBench(page);
		await injectExplainedFindings(page);
		await page.getByRole('tab').nth(CANVAS_TAB).click();
		await page.getByTestId('checks-button').click();
	});

	test('should match the title bar counts, grouped by severity, and never say OK', async ({ page }) => {
		const panel = page.getByTestId('checks-panel');
		await expect(panel.getByTestId('chip-error')).toContainText('1');
		await expect(panel.getByTestId('chip-warning')).toContainText('1');
		// What's waiting counts by the questions that would settle it, as one answer can settle many checks
		const notVerified = await panel.getByTestId('question').count();
		await expect(panel.getByTestId('chip-not-verified')).toContainText(String(notVerified));
		await expect(page.getByTestId('checks-button')).toContainText(`11${String(notVerified)}`);
		await expect(panel.getByTestId('group-error')).toContainText('Fuse above cable rating');
		await expect(panel).not.toContainText(/\bOK\b/);
		await expect(panel).not.toContainText(/\bsafe\b/i);
	});

	test('should go to the problem on the canvas and open in place', async ({ page }) => {
		const row = page.locator('[data-testid="check-row"][data-instance-key="bench.fuse"]');
		await row.locator('button').first().click();
		await expect.poll(() => page.evaluate(() => window.__yadoriCanvas.$selection.value)).toEqual([
			{ kind: 'placement', id: 'f1' },
			{ kind: 'run', id: 'r5' }
		]);
		const detail = row.getByTestId('check-detail');
		// What to do comes first, and the explanation is one press away
		await expect(detail.getByTestId('apply-fix')).toBeVisible();
		await expect(detail).not.toContainText('could overheat');
		await detail.getByTestId('show-working').click();
		await expect(detail).toContainText('could overheat');
		await expect(detail).toContainText('2.6 %');
		await expect(detail.getByRole('link', { name: 'Bench standard, section 4' })).toBeVisible();
		// The canvas stays visible beside the list, not behind a modal
		await expect(page.getByTestId('canvas')).toBeVisible();
	});

	test('should apply a fix with Undo', async ({ page }) => {
		const row = page.locator('[data-testid="check-row"][data-instance-key="bench.fuse"]');
		await row.locator('button').first().click();
		await row.getByTestId('apply-fix').click();
		expect(await page.evaluate(() => window.__yadori.document().runs['r5']?.materialId)).toBe('cable-70');
		await expect(page.getByTestId('fix-applied')).toContainText('Use cable 70 mm²');
		await page.getByTestId('fix-undo').click();
		expect(await page.evaluate(() => window.__yadori.document().runs['r5']?.materialId)).toBeNull();
		await expect(page.getByTestId('fix-applied')).toHaveCount(0);
	});

	test('should show the working inline', async ({ page }) => {
		const row = page.locator('[data-testid="check-row"][data-instance-key="bench.drop"]');
		await row.locator('button').first().click();
		await row.getByTestId('show-working').click();
		await expect(row.getByTestId('working')).toContainText('L, run, confirmed');
		await row.getByTestId('working-guide-link').click();
		await expect(page.getByTestId('guide-article')).toBeVisible();
	});

	test('should filter by severity with the chips', async ({ page }) => {
		const panel = page.getByTestId('checks-panel');
		await panel.getByTestId('chip-warning').click();
		await expect(panel.getByTestId('group-warning')).toBeVisible();
		await expect(panel.getByTestId('group-error')).toHaveCount(0);
		await panel.getByTestId('chip-warning').click();
		await expect(panel.getByTestId('group-error')).toBeVisible();
	});

	test('should keep a dismissed check visible as dismissed, and restore it', async ({ page }) => {
		// A real finding, as dismissal runs analysis again and the stand-in findings go with it
		const real = await page.evaluate(() => window.__yadori.analysis()?.findings.find((finding) => !finding.instanceKey.startsWith('bench.'))?.instanceKey);
		if (real == null) {
			throw new Error('No finding');
		}
		// It waits on something, so it sits under what it waits on
		const row = page.locator(`[data-testid="check-row"][data-instance-key="${real}"]`);
		await page.getByTestId('question').filter({ has: page.getByRole('button') }).first().getByTestId('question-row').click();
		await page.evaluate((key) => {
			const finding = window.__yadori.analysis()?.findings.find((one) => one.instanceKey === key);
			if (finding != null) {
				window.__yadoriCanvas.focusFinding(finding);
			}
		}, real);
		await row.getByTestId('dismiss').click();
		const panel = page.getByTestId('checks-panel');
		await expect(panel.getByTestId('group-dismissed').getByTestId('dismissed-row')).toHaveCount(1);
		await panel.getByTestId('restore').click();
		await expect(panel.getByTestId('group-dismissed')).toHaveCount(0);
		await expect(panel.getByTestId('group-not-verified')).toBeVisible();
	});

	test('should keep what is not connected yet closed and apart from what is wrong', async ({ page }) => {
		const section = page.getByTestId('not-connected');
		await expect(section).toContainText('2 parts not connected yet');
		await expect(section.getByTestId('not-connected-row')).toHaveCount(0);
		await section.getByRole('button').click();
		await expect(section.getByTestId('not-connected-row')).toHaveCount(2);
		await expect(section).toContainText('Bench pump: Return');
		await expect(section).toContainText('Storage block 200: nothing on it yet');
		// Filtering to what's wrong leaves it out
		await page.getByRole('button', { name: /^Errors/ }).first().click();
		await expect(page.getByTestId('not-connected')).toHaveCount(0);
	});

	test('should end with what is not covered, then say once to have the work checked', async ({ page }) => {
		const foot = page.getByTestId('not-covered');
		await foot.getByTestId('not-covered-toggle').click();
		await expect(foot).toContainText('Gas installation');
		await expect(foot).toContainText('DVGW G 607');
		await expect(foot).toContainText('have a qualified person check the installation');
		await expect(page.getByText('qualified person')).toHaveCount(1);
	});

	test('should open a check from a thing that has it', async ({ page }) => {
		await page.getByLabel('Close').click();
		await select(page, [{ kind: 'run', id: 'r5' }]);
		await page.getByTestId('thing-findings').getByRole('button').first().click();
		await page.getByTestId('checks-panel').getByTestId('check-detail').getByTestId('show-working').click();
		await expect(page.getByTestId('checks-panel').getByTestId('check-detail')).toContainText('could overheat');
	});
});

test.describe('guide', () => {
	test('should read a real pack article with no project behind it', async ({ page }) => {
		await page.goto('/');
		await page.waitForFunction(() => window.__yadori?.catalog().length > 0);
		await page.getByRole('button', { name: 'Guide', exact: true }).click();
		const guide = page.getByTestId('guide-panel');
		await guide.getByTestId('guide-search').fill('leftovers');
		await guide.getByTestId('guide-article-link').first().click();
		await expect(guide.getByRole('heading', { name: 'Roll plan', level: 1 })).toBeVisible();
		await expect(guide.getByTestId('guide-breadcrumb')).toContainText('About the app');
		await expect(guide.getByTestId('guide-formula')).toBeVisible();
	});

	test('should search, show example numbers with no raw placeholder, and link between articles', async ({ page }) => {
		await seedBench(page);
		await page.getByRole('button', { name: 'Guide', exact: true }).click();
		const guide = page.getByTestId('guide-panel');

		await guide.getByTestId('guide-search').fill('carries');
		await expect(guide.getByTestId('guide-article-link')).toHaveCount(1);
		await guide.getByTestId('guide-search').press('Enter');

		const article = guide.getByTestId('guide-article');
		await expect(guide.getByRole('heading', { name: 'Voltage drop', level: 1 })).toBeVisible();
		await expect(guide.getByTestId('guide-breadcrumb')).toContainText('Cables');
		await expect(guide.getByTestId('guide-formula')).toContainText('ΔV');
		await expect(article).toContainText('carries 3 A over 2 m');
		await expect(article).not.toContainText('{{');
		await expect(guide.getByTestId('guide-numbers-note')).toContainText('an example');
		await expect(guide.getByTestId('in-your-project')).toHaveCount(0);

		await guide.getByRole('button', { name: 'what not verified means' }).click();
		await expect(guide.getByRole('heading', { name: 'Not verified', level: 1 })).toBeVisible();
		await guide.getByTestId('guide-breadcrumb').getByRole('button', { name: 'Guide' }).click();
		await expect(guide.getByTestId('guide-search')).toBeVisible();
	});
});

test.describe('simulate and agent panels', () => {
	test('should switch things on and off as a scenario, one Undo step each', async ({ page }) => {
		await seedBench(page);
		await page.getByRole('tab').nth(CANVAS_TAB).click();
		await page.getByRole('button', { name: 'Simulate' }).click();
		const panel = page.getByTestId('simulate-panel');
		await expect(panel.getByTestId('simulate-count')).toHaveText('0 of 8 on');
		await panel.getByTestId('load-switch').first().click();
		await expect(panel.getByTestId('simulate-count')).toHaveText('1 of 8 on');
		await expect(panel.getByTestId('load-switch').first()).toHaveAttribute('aria-checked', 'true');
		await panel.getByTestId('simulate-all-on').click();
		await expect(panel.getByTestId('simulate-count')).toHaveText('8 of 8 on');
		await page.evaluate(() => {
			window.__yadori.undo();
		});
		await expect(panel.getByTestId('simulate-count')).toHaveText('1 of 8 on');
	});

	test('should say plainly when a network has no readings, and show how each device is switched', async ({ page }) => {
		await seedBench(page);
		await page.getByRole('tab').nth(CANVAS_TAB).click();
		await page.getByRole('button', { name: 'Simulate' }).click();
		await injectExplainedFindings(page);
		const panel = page.getByTestId('simulate-panel');

		await expect(panel.getByTestId('network-note')).toHaveCount(1);
		await expect(panel.getByTestId('network-note')).toContainText("didn't settle, so it has no readings");
		await panel.getByTestId('network-note-toggle').click();
		await expect(panel.getByTestId('network-note')).toContainText('Source resistance unknown');

		// A breaker opens, a fuse can't be switched but its state shows, a battery has nothing to say
		await expect(panel.getByTestId('simulate-switches').getByTestId('open-switch')).toHaveCount(1);
		await expect(panel.getByTestId('simulate-switches')).toContainText('Tripped');
		await expect(panel.getByTestId('simulate-devices')).toContainText('Blown');
		await expect(panel.getByRole('switch', { name: /Storage block 200 1/ })).toHaveCount(0);
	});

	test('should open a switch through the scenario', async ({ page }) => {
		await seedBench(page);
		await page.getByRole('tab').nth(CANVAS_TAB).click();
		await page.getByRole('button', { name: 'Simulate' }).click();
		await injectExplainedFindings(page);
		const toggle = page.getByTestId('open-switch').first();
		await expect(toggle).toHaveAttribute('aria-checked', 'true');
		await toggle.click();
		expect(await page.evaluate(() => window.__yadori.document().scenario.open)).toEqual(['f1']);
	});

	test('should say whether an agent is connected and how to connect one', async ({ page }) => {
		await seedBench(page);
		await page.getByRole('button', { name: 'Agent' }).click();
		const panel = page.getByTestId('agent-panel');
		await expect(panel.getByTestId('agent-status')).toHaveText('Not connected');
		await expect(panel).toContainText('mcpServers');
	});
});
