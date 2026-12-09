import {
	budget,
	changeRow,
	changesList,
	clickOnHover,
	editor,
	expect,
	expectPage,
	showChanges,
	shownPane,
	sidebar,
	sidebarTab,
	test,
	toggle,
	windowTabs
} from '../test';

const PEPPERS = '---\ntitle: Garden plan\n---\nTomatoes along the fence.\n\nPeppers by the shed.\n';

// The test plays an agent through the real `kioku mcp`
test.describe('agent edits', () => {
	test('should show an agent edit at once, credited to the agent, and discard it @smoke', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click();
		await expect(editor(page)).toContainText('Tomatoes along the fence.');

		const answer = await workspace.agent().edit('garden-plan.md', PEPPERS, 'Add the peppers');
		expect(answer).toContain('Written.');
		expect(await workspace.read('garden-plan.md')).toBe(PEPPERS);
		// The open page shows it and stays editable
		await expect(editor(page)).toContainText('Peppers by the shed.');
		await expect(editor(page)).toHaveAttribute('contenteditable', 'true');
		await expect(page.getByRole('button', { name: /^Edited .+ by Claude Code/ })).toBeVisible();

		await showChanges(page);
		const row = changeRow(page, 'Garden plan');
		// Away from the row, whose hover shows its actions in place of who changed it
		await page.mouse.move(800, 600);
		await expect(row.getByRole('img', { name: 'Claude Code' })).toBeVisible();
		await expect(row.getByLabel('Edited')).toBeVisible();
		await clickOnHover(row, row.getByRole('button', { name: 'Discard changes' }));

		await expectPage(workspace, 'garden-plan.md', {
			title: 'Garden plan',
			body: 'Tomatoes along the fence.\n'
		});
		await expect(row).toBeHidden();
		// Versions is a tab of its own, so the page shows again from Home
		await sidebarTab(page, 'Pages').click();
		// The page's text shows, without the agent's line
		await expect(editor(page)).toContainText('Tomatoes along the fence.');
		await expect(editor(page)).not.toContainText('Peppers');
		// Undo in the toast brings it back
		await page.getByRole('button', { name: 'Undo' }).click();
		await expect.poll(() => workspace.read('garden-plan.md')).toBe(PEPPERS);
	});

	test("should name you and the agent on a change you both made, and keep your typing when discarding the agent's", async ({
		page,
		workspace
	}) => {
		await workspace.write(
			'garden-plan.md',
			'---\ntitle: Garden plan\n---\nTomatoes along the fence.\n\nPeas by the gate.\n\nWater on Sundays.\n'
		);
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click();
		// Typed before the agent writes, so the file is then just as the agent wrote it
		await editor(page).getByText('Tomatoes along the fence.').click();
		await page.keyboard.press('End');
		await page.keyboard.type(' Beans.');
		await expect.poll(() => workspace.read('garden-plan.md')).toContain('Beans.');
		const typed = await workspace.read('garden-plan.md');
		await workspace
			.agent()
			.edit('garden-plan.md', typed.replace('Sundays.', 'Sundays and Wednesdays.'), 'Dry summer');
		await expect(editor(page)).toContainText('Wednesdays');

		await showChanges(page);
		const row = changeRow(page, 'Garden plan');
		await page.mouse.move(800, 600);
		await expect(row.getByRole('img', { name: 'Claude Code' })).toBeVisible();
		await row.getByRole('button', { name: 'Garden plan', exact: true }).click();
		const main = shownPane(page);
		await expect(main.locator('header')).toContainText('Claude Code and you edited Garden plan');
		// Discard says it takes only the agent's change, and its toast that your edits stay
		await main.getByRole('button', { name: "Discard Claude Code's change" }).click();
		await expect(page.getByText('Your own edits stay.')).toBeVisible();

		const yours =
			'---\ntitle: Garden plan\n---\nTomatoes along the fence. Beans.\n\nPeas by the gate.\n\nWater on Sundays.\n';
		await expect.poll(() => workspace.read('garden-plan.md')).toBe(yours);
		// Still your change, no longer the agent's, and the review stays on it
		await expect(main.locator('header')).toContainText('You edited Garden plan');
		await expect(row.getByRole('img', { name: 'Claude Code' })).toBeHidden();
		await expect(row.getByLabel('Edited')).toBeVisible();
		await sidebarTab(page, 'Pages').click();
		await expect(editor(page)).not.toContainText('Wednesdays');
		await expect(editor(page)).toContainText('Beans.');
	});

	test('should open an agent edit as the page, with who made it in the header', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await workspace.agent().edit('garden-plan.md', PEPPERS, 'Add the peppers you mentioned');
		await sidebar(page).getByRole('treeitem', { name: 'Welcome' }).click();
		await showChanges(page);
		await changesList(page).getByRole('button', { name: 'Garden plan', exact: true }).click();

		// In a review tab of its own, after the page it was opened from
		await expect(page.getByRole('tab', { name: 'Changes: Garden plan' })).toBeVisible();
		await expect(windowTabs(page)).toHaveCount(2);
		const main = shownPane(page);
		await expect(main.locator('header')).toContainText('Claude Code edited Garden plan');
		await expect(main.getByRole('heading', { name: 'Garden plan', level: 1 })).toBeVisible();
		await expect(main.getByRole('group', { name: 'Change' })).toContainText('Peppers by the shed.');
		await main.getByLabel('Changed by Claude Code').hover();
		await expect(page.getByText('Add the peppers you mentioned')).toBeVisible();

		await main.getByRole('button', { name: 'Discard changes' }).click();
		await expectPage(workspace, 'garden-plan.md', {
			title: 'Garden plan',
			body: 'Tomatoes along the fence.\n'
		});
		// Discarding leaves Versions on its empty state for the next change, and ⌘W goes back to the page it came from
		await expect(page.getByRole('tab', { name: 'Changes: Garden plan' })).toBeHidden();
		await expect(page.getByRole('tab', { name: 'Versions', exact: true }).first()).toBeVisible();
		await page.keyboard.press('Meta+w');
		await expect(editor(page)).toContainText('one jar of marmalade');
	});

	test('should discard one of several changes in the review', async ({ page, workspace }) => {
		await workspace.open(page);
		const text =
			'---\ntitle: Welcome\n---\nEverything here is a plain file in a folder you own.\n\n- Pages save as you type, instantly\n- Versions are commits\n\nThe pantry still has one jar.\n';
		await workspace.agent().edit('welcome.md', text, 'Polish the welcome page');
		await showChanges(page);
		await changesList(page).getByRole('button', { name: 'Welcome', exact: true }).click();

		const changes = page.getByRole('main').getByRole('group', { name: 'Change' });
		await expect(changes).toHaveCount(2);
		await expect(changes.first().locator('ins')).toHaveText(', instantly');
		await expect(changes.nth(1).locator('del')).toContainText('of marmalade');
		await clickOnHover(changes.first(), changes.first().getByRole('button', { name: 'Discard' }));

		await expect.poll(() => workspace.read('welcome.md')).not.toContain('instantly');
		expect(await workspace.read('welcome.md')).toContain('one jar.\n');
		await expect(changes).toHaveCount(1);
	});

	test('should show the line diff in Markdown with old and new line numbers', async ({
		page,
		workspace
	}) => {
		await workspace.write(
			'garden-plan.md',
			'---\ntitle: Garden plan\n---\nTomatoes along the fence.\n\nPeas by the gate.\n'
		);
		workspace.commit();
		await workspace.open(page);
		await workspace
			.agent()
			.edit(
				'garden-plan.md',
				'---\ntitle: Garden plan\n---\nTomatoes by the wall.\nBasil beside them.\n\nPeas by the gate.\n',
				'Sunnier'
			);
		await showChanges(page);
		await changesList(page).getByRole('button', { name: 'Garden plan', exact: true }).click();
		const main = page.getByRole('main');
		// Page or Markdown sits in the header, where a page in Markdown mode has it
		await main
			.locator('header')
			.getByRole('tablist', { name: 'Show as' })
			.getByRole('tab', { name: 'Markdown', exact: true })
			.click();

		// The line diff draws inside its own shadow root
		const line = (type: string) =>
			main.locator(`diffs-container [data-line][data-line-type="${type}"]`).first();
		await expect(line('change-deletion')).toContainText('Tomatoes along the fence.');
		await expect(line('change-addition')).toContainText('Tomatoes by the wall.');
		// One column, two numbers: old then new, like GitHub's
		const gutter = (type: string) =>
			main.locator(`diffs-container [data-gutter] [data-column-number][data-line-type="${type}"]`);
		// The text starts after the frontmatter's three lines
		await expect(gutter('change-deletion').first()).toHaveAttribute('data-old-number', '4');
		await expect(gutter('change-addition').nth(1)).toHaveAttribute('data-column-number', '5');
		const context = gutter('context').last();
		await expect(context).toHaveAttribute('data-column-number', '7');
		await expect(context).toHaveAttribute('data-old-number', '6');

		// Unchanged lines read in the page's text color, on the card, without a wash
		const unchanged = main.locator('diffs-container [data-line][data-line-type="context"]').last();
		const looks = await unchanged.evaluate((element) => {
			const host =
				element.getRootNode() instanceof ShadowRoot
					? (element.getRootNode() as ShadowRoot).host
					: null;
			const token = element.querySelector('span') ?? element;
			return {
				color: getComputedStyle(token).color,
				text: getComputedStyle(document.body).color,
				background: getComputedStyle(element).backgroundColor,
				card: host == null ? null : getComputedStyle(host).backgroundColor
			};
		});
		expect(looks.color).toBe(looks.text);
		expect(looks.background).toBe(looks.card);
		await main.getByRole('tab', { name: 'Page', exact: true }).click();
		await expect(main.locator('diffs-container')).toHaveCount(0);
	});

	test('should say what changed views do, with their YAML one click away', async ({
		page,
		workspace
	}) => {
		const view = (lines: string): string =>
			`\`\`\`kioku-view\ndatabase: Reading list\n${lines}\n\`\`\`\n`;
		await workspace.write('Books.md', `Shelf:\n\n${view('view: All books')}\nThe end.\n`);
		workspace.commit();
		await workspace.open(page);
		const schema = await workspace.read('reading-list/database.yaml');
		const agent = workspace.agent();
		await agent.edit(
			'reading-list/database.yaml',
			`${schema}  - name: Inbox\n    filter:\n      - property: Status\n        is_empty: true\n`,
			'Add the Inbox view'
		);
		await agent.edit(
			'Books.md',
			`Shelf:\n\n${view('view: Finished\ntype: gallery\nsort:\n  - property: Rating\n    order: descending')}\nThe end. Read more.\n`,
			'Match the Notion page'
		);

		await showChanges(page);
		await changesList(page).getByRole('button', { name: 'Books', exact: true }).click();
		const main = page.getByRole('main');
		const viewChange = main.getByRole('group', { name: 'Change' }).first();
		await expect(viewChange.getByText('Reading list › All books', { exact: true })).toBeVisible();
		await expect(
			viewChange.getByText('Reading list › Finished · Gallery · sorted by Rating, highest first')
		).toBeVisible();
		await expect(viewChange.getByText('type: gallery')).toBeHidden();
		await viewChange.getByRole('button', { name: 'Show YAML' }).click();
		await expect(viewChange.getByText('type: gallery')).toBeVisible();

		await changesList(page)
			.getByRole('button', { name: 'Reading list properties and views', exact: true })
			.click();
		await expect(main.getByText('View “Inbox” added')).toBeVisible();
		await expect(main.getByText('Table · Status is empty')).toBeVisible();
	});

	test("should point links at a page an agent renamed, as the agent's change", async ({
		page,
		workspace
	}) => {
		// A link by the page's file name, which the rename would break
		await workspace.write(
			'welcome.md',
			'---\ntitle: Welcome\n---\nPlans live in [[garden-plan]].\n'
		);
		workspace.commit();
		await workspace.open(page);

		// A new file name, its title staying
		await workspace.agent().call('rename_page', {
			path: 'garden-plan.md',
			to: 'garden-notes.md',
			reason: 'A clearer name'
		});
		expect(await workspace.read('welcome.md')).toContain('[[garden-notes]]');
		await expect(sidebar(page).getByRole('treeitem', { name: 'Garden plan' })).toBeVisible();

		// The page that links to it is the agent's change too, not one made outside Kioku
		await showChanges(page);
		await expect(
			changeRow(page, 'Welcome').getByRole('img', { name: 'Claude Code' })
		).toBeVisible();
		// The same title on both sides, so the row names the files
		await expect(
			changeRow(page, 'garden-plan renamed to garden-notes').getByRole('img', {
				name: 'Claude Code'
			})
		).toBeVisible();
		await expect(changesList(page).getByRole('img', { name: 'Changed outside Kioku' })).toHaveCount(
			0
		);
	});
});

// The editor takes an agent's write into the open page in place, block by block
test.describe('agent edits while you type', () => {
	const GARDEN =
		'---\ntitle: Garden plan\n---\nTomatoes along the fence.\n\nPeas by the gate.\n\nWater on Sundays.\n';

	test(
		'should show an agent’s edit of another block at once, keeping your caret, typing and undo @smoke',
		{
			tag: '@budget'
		},
		async ({ page, workspace }) => {
			await workspace.write('garden-plan.md', GARDEN);
			workspace.commit();
			await workspace.open(page);
			await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click();
			await editor(page).getByText('Tomatoes along the fence.').click();
			await page.keyboard.press('End');
			// The tint lasts a moment, which a loaded run can miss, so the window notes each block it lands on
			await editor(page).evaluate((element) => {
				const tinted = new Set<string>();
				Object.assign(window, { tinted });
				new MutationObserver(() => {
					for (const block of element.querySelectorAll('.kk-arrived')) {
						tinted.add(block.textContent ?? '');
					}
				}).observe(element, {
					subtree: true,
					childList: true,
					attributes: true,
					attributeFilter: ['class']
				});
			});

			const typing = page.keyboard.type(' Beans and squash.', { delay: 30 });
			await workspace
				.agent()
				.replace(
					'garden-plan.md',
					'Water on Sundays.',
					'Water on Sundays and Wednesdays.',
					'Dry summer'
				);
			await expect(editor(page)).toContainText('Wednesdays', budget(500));
			// The agent's block is tinted for a moment where it stands, and only that block
			await expect
				.poll(() => page.evaluate(() => [...((window as { tinted?: Set<string> }).tinted ?? [])]))
				.toEqual(['Water on Sundays and Wednesdays.']);
			await typing;
			await page.keyboard.type(' Done.');
			await expect(editor(page).locator('.kk-arrived')).toHaveCount(0);

			const both =
				'---\ntitle: Garden plan\n---\nTomatoes along the fence. Beans and squash. Done.\n\nPeas by the gate.\n\nWater on Sundays and Wednesdays.\n';
			await expect(editor(page)).toContainText('Tomatoes along the fence. Beans and squash. Done.');
			await expect.poll(() => workspace.read('garden-plan.md')).toBe(both);
			// ⌘Z takes back your typing, never the agent's edit
			for (
				let i = 0;
				i < 5 && (await editor(page).textContent())?.includes('Beans') === true;
				i++
			) {
				await page.keyboard.press('Meta+z');
				await expect(editor(page)).toContainText('Wednesdays');
			}
			await expect(editor(page)).not.toContainText('Beans');
			await expect
				.poll(() => workspace.read('garden-plan.md'))
				.toBe(
					'---\ntitle: Garden plan\n---\nTomatoes along the fence.\n\nPeas by the gate.\n\nWater on Sundays and Wednesdays.\n'
				);
		}
	);

	test('should keep your typing and say so when an agent edits the block you type in', async ({
		page,
		workspace
	}) => {
		await workspace.write('garden-plan.md', GARDEN);
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click();
		// The typing reaches the file only after the agent wrote, as when the agent is quicker than the save
		let release = (): void => undefined;
		const held = new Promise<void>((resolve) => {
			release = resolve;
		});
		await page.route('**/invoke/save_page', async (route) => {
			await held;
			await route.continue();
		});
		await editor(page).getByText('Peas by the gate.').click();
		await page.keyboard.press('End');
		await page.keyboard.type(' And beans.');

		await workspace
			.agent()
			.replace('garden-plan.md', 'Peas by the gate.', 'Peas by the gate, in rows.', 'Rows');
		release();

		await expect(page.getByText(/^Your typing replaced part of/)).toBeVisible();
		const yours =
			'---\ntitle: Garden plan\n---\nTomatoes along the fence.\n\nPeas by the gate. And beans.\n\nWater on Sundays.\n';
		await expect.poll(() => workspace.read('garden-plan.md')).toBe(yours);
		await expect(editor(page)).toContainText('Peas by the gate. And beans.');
		await expect(editor(page)).not.toContainText('in rows');
		// The caret stayed in the typing
		await page.keyboard.type(' Done.');
		await expect.poll(() => workspace.read('garden-plan.md')).toContain('And beans. Done.');
	});

	test('should keep a toggle open when an agent adds blocks above it or writes into it', async ({
		page,
		workspace
	}) => {
		await workspace.write(
			'garden-plan.md',
			`---\ntitle: Garden plan\n---\nIntro\n\n${toggle('Plans', 'Inside the toggle')}\n`
		);
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click();
		await editor(page).getByRole('button', { name: 'Open toggle' }).click();
		await expect(editor(page).getByText('Inside the toggle')).toBeVisible();
		const agent = workspace.agent();

		await agent.replace(
			'garden-plan.md',
			'Intro',
			'Intro\n\nAdded by the agent.\n\n## Notes',
			'Notes'
		);
		await expect(editor(page)).toContainText('Added by the agent.');
		await expect(editor(page).getByText('Inside the toggle')).toBeVisible();

		await agent.replace(
			'garden-plan.md',
			'Inside the toggle',
			'Inside the toggle\n\nAnother line inside',
			'More'
		);
		await expect(editor(page).getByText('Another line inside')).toBeVisible();

		// Also when the blocks come while the page is closed
		await sidebar(page).getByRole('treeitem', { name: 'Welcome' }).click();
		await agent.replace('garden-plan.md', 'Intro', 'Top line\n\nIntro', 'Top');
		await sidebar(page).getByRole('treeitem', { name: 'Garden plan' }).click();
		await expect(editor(page)).toContainText('Top line');
		await expect(editor(page).getByText('Another line inside')).toBeVisible();
	});
});
