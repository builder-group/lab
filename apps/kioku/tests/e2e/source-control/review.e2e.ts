import {
	changeRow,
	changesList,
	clickOnHover,
	editor,
	expect,
	expectPage,
	historyList,
	showChanges,
	shownPane,
	sidebar,
	sidebarTab,
	test
} from '../test';

const GARDEN =
	'---\ntitle: Garden plan\n---\nTomatoes along the fence.\n\nPeas by the gate.\n\nWater on Sundays.\n';

// The test plays another app by writing the page's file itself, outside Kioku
test.describe('outside changes', () => {
	test('should merge an outside edit into the open page while you keep typing, credited to Outside Kioku @smoke', async ({
		page,
		workspace
	}) => {
		await workspace.write('garden-plan.md', GARDEN);
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click();
		await editor(page).getByText('Tomatoes along the fence.').click();
		await page.keyboard.press('End');

		// Another app writes the file as it had it, before the typing reached the disk
		const typing = page.keyboard.type(' Beans and squash.', { delay: 30 });
		await workspace.write('garden-plan.md', GARDEN.replace('Sundays.', 'Sundays and Wednesdays.'));
		await expect(editor(page)).toContainText('Wednesdays');
		await typing;
		// The page never locks: no bar, and the typing goes on in the same place
		await expect(editor(page)).toHaveAttribute('contenteditable', 'true');
		await page.keyboard.type(' Done.');
		await expect(page.getByRole('toolbar', { name: 'Changed outside Kioku' })).toHaveCount(0);

		const both =
			'---\ntitle: Garden plan\n---\nTomatoes along the fence. Beans and squash. Done.\n\nPeas by the gate.\n\nWater on Sundays and Wednesdays.\n';
		await expect.poll(() => workspace.read('garden-plan.md')).toBe(both);
		await expect(editor(page)).toContainText('Tomatoes along the fence. Beans and squash. Done.');

		// Changes credits the file to Outside Kioku and to you, and nothing waits for a decision
		await showChanges(page);
		const row = changeRow(page, 'Garden plan');
		await page.mouse.move(800, 600);
		await expect(row.getByRole('img', { name: 'Changed outside Kioku' })).toBeVisible();
		await expect(row.getByRole('img', { name: 'Kioku Test' })).toBeVisible();
		await expect(sidebarTab(page, 'Versions').locator('[data-state="review"]')).toHaveCount(0);
		await expect(row.getByRole('button', { name: 'Keep', exact: true })).toHaveCount(0);
	});

	test("should discard an outside edit back to the person's last text, and bring it back with Undo", async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click();
		await editor(page).getByText('Tomatoes along the fence.').click();
		await page.keyboard.press('End');
		await page.keyboard.type(' Beans by the shed.');
		const yourText = {
			title: 'Garden plan',
			body: 'Tomatoes along the fence. Beans by the shed.\n'
		};
		await expectPage(workspace, 'garden-plan.md', yourText);

		const otherText = '---\ntitle: Garden plan\n---\nRewritten by another app.\n';
		await workspace.write('garden-plan.md', otherText);
		await expect(editor(page)).toContainText('Rewritten by another app.');
		await expect(editor(page)).toHaveAttribute('contenteditable', 'true');

		await showChanges(page);
		const row = changeRow(page, 'Garden plan');
		await expect(row.getByRole('img', { name: 'Changed outside Kioku' })).toBeVisible();
		await clickOnHover(row, row.getByRole('button', { name: "Discard Outside Kioku's change" }));

		// Discard takes out only the outside change: the person's typing stays, not the last version
		await expectPage(workspace, 'garden-plan.md', yourText);
		await sidebarTab(page, 'Pages').click();
		await expect(editor(page)).toContainText('Beans by the shed.');

		// Undo puts the outside edit back, credited to Outside Kioku again
		await page.getByRole('button', { name: 'Undo' }).click();
		await expect.poll(() => workspace.read('garden-plan.md')).toBe(otherText);
		await expect(editor(page)).toContainText('Rewritten by another app.');
		await showChanges(page);
		await expect(row.getByRole('img', { name: 'Changed outside Kioku' })).toBeVisible();
	});
});

test.describe('review in the page', () => {
	test('should show a change through the editor, read-only, with its marks and Discard per part', async ({
		page,
		workspace
	}) => {
		const table = '| Bed | Crop |\n| --- | --- |\n| A | Peas |';
		await workspace.write(
			'garden-plan.md',
			`---\ntitle: Garden plan\n---\nTomatoes along the fence.\n\n${table}\n\nWater on Sundays.\n`
		);
		workspace.commit();
		await workspace.open(page);
		await workspace
			.agent()
			.edit(
				'garden-plan.md',
				`---\ntitle: Garden plan\n---\nTomatoes along the sunny fence.\n\n${table}\n\nWater on Sundays.\n\nMulch in May.\n`,
				'Garden notes'
			);
		await showChanges(page);
		await changesList(page).getByRole('button', { name: 'Garden plan', exact: true }).click();

		const main = shownPane(page);
		const changes = main.getByRole('group', { name: 'Change' });
		await expect(changes).toHaveCount(2);
		const changed = changes.first().getByRole('textbox', { name: 'Changed text' });
		await expect(changed).toHaveAttribute('contenteditable', 'false');
		await expect(changed.locator('ins')).toHaveText(/sunny/);
		// Unchanged blocks between the changes render through the editor too, a table as its cells
		await expect(main.locator('.kioku-kernel td', { hasText: 'Peas' })).toBeVisible();

		await clickOnHover(changes.nth(1), changes.nth(1).getByRole('button', { name: 'Discard' }));
		await expect.poll(() => workspace.read('garden-plan.md')).not.toContain('Mulch');
		expect(await workspace.read('garden-plan.md')).toContain('sunny fence');
		await expect(changes).toHaveCount(1);
	});

	test('should draw a red or green background of the page’s own as an outline, since a fill is a change', async ({
		page,
		workspace
	}) => {
		const text = (word: string): string =>
			`---\ntitle: Garden plan\n---\nTomatoes along the [${word} fence]{background=red}, [peas]{background=green} and [kale]{background=blue}.\n\nWater on Sundays. {background=red}\n`;
		await workspace.write('garden-plan.md', text('old'));
		workspace.commit();
		await workspace.open(page);
		await workspace.agent().edit('garden-plan.md', text('sunny'), 'Garden notes');
		await showChanges(page);
		await changesList(page).getByRole('button', { name: 'Garden plan', exact: true }).click();
		const main = shownPane(page);
		const drawn = (color: string): Promise<{ fill: string; outline: string }> =>
			main
				.locator(`span[data-background="${color}"]`)
				.first()
				.evaluate((element) => {
					const { backgroundColor, outlineStyle } = getComputedStyle(element);
					return { fill: backgroundColor, outline: outlineStyle };
				});
		await expect(main.locator('ins')).toHaveText(/sunny/);
		const outlined = { fill: 'rgba(0, 0, 0, 0)', outline: 'dashed' };
		expect(await drawn('red')).toEqual(outlined);
		expect(await drawn('green')).toEqual(outlined);
		expect(await drawn('blue')).not.toEqual(outlined);
	});

	test('should color a changed section’s bar by what happened, as the Changes list colors its letter', async ({
		page,
		workspace
	}) => {
		await workspace.write(
			'garden-plan.md',
			'---\ntitle: Garden plan\n---\nTomatoes along the fence.\n\n- Peas by the gate\n\nWater on Sundays.\n'
		);
		workspace.commit();
		await workspace.open(page);
		await workspace
			.agent()
			.edit(
				'garden-plan.md',
				'---\ntitle: Garden plan\n---\nTomatoes along the sunny fence.\n\nWater on Sundays.\n\n- [ ] Mulch in May\n',
				'Garden notes'
			);
		await workspace.write('beds.md', '---\ntitle: Beds\n---\nThree raised beds.\n');
		await showChanges(page);
		await changesList(page).getByRole('button', { name: 'Garden plan', exact: true }).click();

		// As VS Code's gutter: blue where a section changes, green where it only adds, red where it only removes, never
		// the color of who made it, which its avatar says
		const color = (value: string): Promise<string> =>
			page.evaluate((css) => {
				const probe = document.createElement('span');
				probe.style.color = css;
				document.body.append(probe);
				const resolved = getComputedStyle(probe).color;
				probe.remove();
				return resolved;
			}, value);
		const BARS: Record<string, string> = {
			change: await color('var(--info)'),
			add: await color('var(--success)'),
			del: await color('var(--error)')
		};
		// Which edits make a section only add or only remove is held by diff-rows' unit test
		const bars = (): Promise<[string, string][]> =>
			shownPane(page)
				.locator('[data-change]')
				.evaluateAll((sections) =>
					sections.map((section) => {
						const bar = section.querySelector('[data-change-bar]');
						return [
							section.getAttribute('data-change') ?? '',
							bar == null ? '' : getComputedStyle(bar, '::before').backgroundColor
						];
					})
				);
		await expect(shownPane(page).locator('[data-change="change"]').first()).toBeVisible();
		for (const [mark, shown] of await bars()) {
			expect(shown).toBe(BARS[mark]);
		}
		// A file's letter in Changes says the same in the same colors
		const letter = (name: string, status: string): Promise<string> =>
			changeRow(page, name)
				.getByLabel(status, { exact: true })
				.evaluate((element) => getComputedStyle(element).color);
		expect(await letter('Garden plan', 'Edited')).toBe(await color('var(--info-ink)'));
		expect(await letter('Beds', 'New')).toBe(await color('var(--success-ink)'));
	});

	test('should mark only what changed: one removed block, one new block, and the paragraph between them unmarked', async ({
		page,
		workspace
	}) => {
		// "- Peas by the gate" removed above a paragraph that stays, and a to-do added under it. Lined up on the blank
		// lines, the paragraph read as removed and written again, with a removed marker for each.
		await workspace.write(
			'garden-plan.md',
			'---\ntitle: Garden plan\n---\nTomatoes along the fence.\n\n- Peas by the gate\n\nWater on Sundays.\n'
		);
		workspace.commit();
		await workspace.open(page);
		await workspace
			.agent()
			.edit(
				'garden-plan.md',
				'---\ntitle: Garden plan\n---\nTomatoes along the sunny fence.\n\nWater on Sundays.\n\n- [ ] Mulch in May\n',
				'Garden notes'
			);
		const main = shownPane(page);
		const expectMarks = async (): Promise<void> => {
			const changes = main.getByRole('group', { name: 'Change' });
			await expect(changes).toHaveCount(3);
			await expect(main.getByRole('button', { name: /removed$/ })).toHaveCount(1);
			await expect(main.getByRole('button', { name: /removed$/ })).toHaveText('1 block removed');
			await expect(main.locator('ins')).toHaveText(['sunny', 'Mulch in May']);
			// The paragraph that stays is outside every change
			await expect(main.getByText('Water on Sundays.')).toHaveCount(1);
			await expect(changes.getByText('Water on Sundays.')).toHaveCount(0);
		};

		await showChanges(page);
		await changesList(page).getByRole('button', { name: 'Garden plan', exact: true }).click();
		await expectMarks();

		// A version of the same change reads the same in History
		workspace.commit('Garden notes');
		const history = historyList(page);
		await history.getByRole('button', { name: /^Garden notes/ }).click();
		await history
			.getByRole('group', { name: 'Files in Garden notes' })
			.getByRole('button', { name: /^Garden plan/ })
			.click();
		await expect(page.getByRole('tab', { name: 'History: Garden plan' })).toBeVisible();
		await expectMarks();
	});

	test("should show a page's title from its leading heading once, in its header", async ({
		page,
		workspace
	}) => {
		await workspace.write('plans.md', '# Garden plan\n\nTomatoes along the fence.\n');
		workspace.commit();
		await workspace.open(page);
		await workspace
			.agent()
			.edit('plans.md', '# Garden plan\n\nTomatoes along the sunny fence.\n', 'Sun');
		await showChanges(page);
		await changesList(page).getByRole('button', { name: 'Garden plan', exact: true }).click();

		const main = shownPane(page);
		await expect(main.getByRole('group', { name: 'Change' }).locator('ins')).toHaveText('sunny');
		// The header shows it, and the page's first section doesn't repeat it as a block
		await expect(main.getByRole('heading', { name: 'Garden plan', level: 1 })).toBeVisible();
		await expect(main.getByRole('textbox')).toHaveCount(1);
		await expect(main.getByRole('textbox').getByText('Garden plan', { exact: true })).toHaveCount(
			0
		);
	});

	test('should keep a list’s rhythm around an item added in it, the change’s mark adding no height @visual', async ({
		page,
		workspace
	}) => {
		const list = '- [ ] Sow the peas\n- [ ] Water the beds\n- [ ] Turn the compost\n';
		await workspace.write('garden-plan.md', `---\ntitle: Garden plan\n---\n${list}`);
		workspace.commit();
		await workspace.open(page);
		await workspace
			.agent()
			.edit(
				'garden-plan.md',
				`---\ntitle: Garden plan\n---\n${list.replace('beds\n', 'beds\n- [ ] Mulch in May\n')}`,
				'Mulch'
			);
		await showChanges(page);
		await changesList(page).getByRole('button', { name: 'Garden plan', exact: true }).click();

		const main = shownPane(page);
		await expect(main.locator('ins')).toHaveText('Mulch in May');
		// Each item's line top, read again until the parts have drawn
		const tops = (): Promise<number[]> =>
			main
				.locator('.kk-line')
				.evaluateAll((lines) => lines.map((line) => Math.round(line.getBoundingClientRect().top)));
		await expect
			.poll(async () => {
				const [peas = 0, beds = 0, mulch = 0, compost = 0] = await tops();
				const step = beds - peas;
				return [mulch - beds, compost - mulch].map((gap) => Math.abs(gap - step) <= 1);
			})
			.toEqual([true, true]);
	});

	test('should show a removed nested item as its own struck line under its parent', async ({
		page,
		workspace
	}) => {
		await workspace.write(
			'garden-plan.md',
			'---\ntitle: Garden plan\n---\n- Called the van dealer\n  - Ask about the L2H3 prices\n- Book the test drive\n'
		);
		workspace.commit();
		await workspace.open(page);
		await workspace
			.agent()
			.edit(
				'garden-plan.md',
				'---\ntitle: Garden plan\n---\n- Called the van dealer\n- Book the test drive\n',
				'Tidy the list'
			);
		await showChanges(page);
		await changesList(page).getByRole('button', { name: 'Garden plan', exact: true }).click();

		const change = page.getByRole('main').getByRole('group', { name: 'Change' });
		const removed = change.locator('del', { hasText: 'Ask about the L2H3 prices' });
		await expect(removed).toHaveCount(1);
		// Its own line, not joined onto the item above it
		await expect(removed).not.toContainText('Called the van dealer');
		await expect(change.locator('del', { hasText: 'Called the van dealer' })).toHaveCount(0);
	});
});
