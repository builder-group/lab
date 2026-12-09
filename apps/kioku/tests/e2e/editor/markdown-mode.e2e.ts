import type { Locator, Page } from '@playwright/test';
import {
	box,
	changesList,
	editor,
	expect,
	expectPage,
	openPage,
	pointAt,
	settled,
	showChanges,
	shownPane,
	sidebar,
	test
} from '../test';

/** The open page's file as Markdown text */
function markdownText(page: Page): Locator {
	return page.getByRole('textbox', { name: 'Markdown text' });
}

/** A line of the Markdown text, by what it holds */
function textLine(page: Page, text: string): Locator {
	return page.locator('[data-markdown-text] .cm-line', { hasText: text });
}

function panel(page: Page): Locator {
	return page.getByRole('complementary', { name: 'Page panel' });
}

test.describe('markdown mode', () => {
	test('should edit the whole file as text, frontmatter included, and show the edit in the page @smoke', async ({
		page,
		workspace
	}) => {
		await workspace.write(
			'garden-plan.md',
			'---\ntitle: Garden plan\nstatus: draft\n---\nTomatoes along the fence.\n'
		);
		workspace.commit('Plan the garden');
		// Wide enough for the panel to dock beside the page, so a click in the text leaves it open
		await page.setViewportSize({ width: 1600, height: 900 });
		await openPage(page, workspace, 'Garden plan');
		await page.keyboard.press('Meta+Shift+i');
		const properties = panel(page).getByRole('list', { name: 'Properties' });
		await expect(properties.getByRole('listitem', { name: 'status' })).toContainText('draft');

		await page.keyboard.press('Meta+Shift+Backslash');
		await expect(markdownText(page)).toContainText('status: draft');
		await expect(markdownText(page)).toContainText('Tomatoes along the fence.');
		// No Page or Markdown switch in the page's bar: the ⋯ and ⇧⌘\ go in and out, as Notion's page has no tabs
		const modes = page.getByRole('tablist', { name: 'Show as' });
		await expect(modes).toHaveCount(0);
		// The file in place of the page, as a code editor across the content area's whole width, its line numbers at the
		// left edge; the title, the file's name, is the tab's and the breadcrumb's
		await expect(page.getByRole('heading', { name: 'Garden plan', level: 1 })).toHaveCount(0);
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveCount(0);
		const area = await box(shownPane(page).locator('[data-page-scroll]'));
		const source = await box(page.getByRole('region', { name: 'Markdown' }));
		expect(Math.abs(source.x - area.x)).toBeLessThanOrEqual(1);
		expect(source.width).toBeGreaterThan(area.width - 20);

		await textLine(page, 'status: draft').click();
		await page.keyboard.press('End');
		await page.keyboard.press('Shift+Alt+ArrowLeft');
		await page.keyboard.type('done');
		await textLine(page, 'Tomatoes along the fence.').click();
		await page.keyboard.press('End');
		await page.keyboard.type(' And basil.');
		await expectPage(workspace, 'garden-plan.md', {
			title: 'Garden plan',
			properties: { status: 'done' },
			body: 'Tomatoes along the fence. And basil.\n'
		});
		// The panel's properties follow the text
		await expect(properties.getByRole('listitem', { name: 'status' })).toContainText('done');

		await page.getByRole('button', { name: 'Page actions' }).click();
		await page.getByRole('menuitem', { name: 'Edit as page' }).click();
		await expect(markdownText(page)).toHaveCount(0);
		await expect(modes).toHaveCount(0);
		await expect(editor(page)).toContainText('Tomatoes along the fence. And basil.');
		await expect(editor(page)).toHaveAttribute('contenteditable', 'true');
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveText('Garden plan');
		await expect(properties.getByRole('listitem', { name: 'status' })).toContainText('done');
	});

	test('should leave the file byte for byte as it was, and keep Markdown the page has no form for', async ({
		page,
		workspace
	}) => {
		// Spacing and line endings as another editor left them
		const text =
			'---\r\ntitle: Garden plan\r\nStatus:   Draft\r\n---\r\n\n\nTomatoes along the fence.\n\n* Peas\n';
		await workspace.write('garden-plan.md', text);
		workspace.commit('Plan the garden');
		await openPage(page, workspace, 'Garden plan');

		await page.keyboard.press('Meta+Shift+Backslash');
		await expect(markdownText(page)).toContainText('Status:   Draft');
		await page.keyboard.press('Meta+Shift+Backslash');
		await expect(editor(page)).toBeVisible();
		// Leaving the mode writes what was typed, so its write would have been answered by now
		await settled(page);
		expect(await workspace.read('garden-plan.md')).toBe(text);

		// A line the page's editor has no form for, typed as text, stays as typed after an edit in the page
		await page.keyboard.press('Meta+Shift+Backslash');
		await textLine(page, 'Peas').click();
		await page.keyboard.press('End');
		// As typed, without the Markdown keys continuing the list
		await page.keyboard.insertText('\n\n<!-- Ask about the seeds -->');
		await expect
			.poll(() => workspace.read('garden-plan.md'))
			.toBe(`${text}\n<!-- Ask about the seeds -->\n`);
		await page.keyboard.press('Meta+Shift+Backslash');
		await editor(page).getByText('Tomatoes along the fence.').click();
		await page.keyboard.press('End');
		await page.keyboard.type(' Beans.');
		await expect.poll(() => workspace.read('garden-plan.md')).toContain('fence. Beans.');
		const saved = await workspace.read('garden-plan.md');
		expect(saved).toContain('\n<!-- Ask about the seeds -->\n');
		expect(saved.startsWith('---\r\ntitle: Garden plan\r\nStatus:   Draft\r\n---\r\n')).toBe(true);
	});

	test("should merge an agent's write into the text, keeping the caret", async ({
		page,
		workspace
	}) => {
		await workspace.write(
			'garden-plan.md',
			'---\ntitle: Garden plan\n---\nTomatoes along the fence.\n\nPeas by the gate.\n\nWater on Sundays.\n'
		);
		workspace.commit();
		await openPage(page, workspace, 'Garden plan');
		await page.keyboard.press('Meta+Shift+Backslash');

		await textLine(page, 'Tomatoes along the fence.').click();
		await page.keyboard.press('End');
		await page.keyboard.type(' Beans.');
		// Whether or not the typing is written yet, the two merge
		await workspace
			.agent()
			.replace(
				'garden-plan.md',
				'Water on Sundays.',
				'Water on Sundays and Wednesdays.',
				'Dry summer'
			);
		await expect(markdownText(page)).toContainText('Water on Sundays and Wednesdays.');
		await page.keyboard.type(' Corn.');
		await expect
			.poll(() => workspace.read('garden-plan.md'))
			.toBe(
				'---\ntitle: Garden plan\n---\nTomatoes along the fence. Beans. Corn.\n\nPeas by the gate.\n\nWater on Sundays and Wednesdays.\n'
			);
	});

	test('should switch from the page menu and ⇧⌘\\ for the page in front, keep it when the tab goes back to the page and leave ⌘\\ to the sidebar', async ({
		page,
		workspace
	}) => {
		await openPage(page, workspace, 'Garden plan');
		await page.getByRole('button', { name: 'Page actions' }).click();
		await page.getByRole('menuitem', { name: 'Edit as Markdown' }).click();
		await expect(markdownText(page)).toContainText('Tomatoes along the fence.');
		// The ⋯ names the way back while the file shows
		await page.getByRole('button', { name: 'Page actions' }).click();
		await expect(page.getByRole('menuitem', { name: 'Edit as page' })).toBeVisible();
		await expect(page.getByRole('menuitem', { name: 'Edit as Markdown' })).toHaveCount(0);
		await page.keyboard.press('Escape');

		// Another page opens as its page, as VS Code's preview is its own editor's
		await sidebar(page).getByRole('treeitem', { name: 'Welcome', exact: true }).click();
		await expect(editor(page)).toContainText('Pages save as you type');
		await expect(markdownText(page)).toHaveCount(0);
		await page.keyboard.press('Meta+Shift+Backslash');
		await expect(markdownText(page)).toContainText('Pages save as you type');
		await page.keyboard.press('Meta+Shift+Backslash');
		await expect(markdownText(page)).toHaveCount(0);

		// Back in the same tab, the page shows as it was left
		await page.keyboard.press('Meta+BracketLeft');
		await expect(markdownText(page)).toContainText('Tomatoes along the fence.');

		await page.keyboard.press('Meta+Backslash');
		await expect(sidebar(page)).toBeHidden();
		await expect(markdownText(page)).toBeVisible();
		await page.keyboard.press('Meta+Backslash');

		await page.getByRole('button', { name: 'Page actions' }).click();
		await page.getByRole('menuitem', { name: 'Edit as page' }).click();
		await expect(editor(page)).toContainText('Tomatoes along the fence.');
		await expect(markdownText(page)).toHaveCount(0);
	});

	test("should put the caret in the line the page's caret was in", async ({ page, workspace }) => {
		await workspace.write(
			'Errands.md',
			'---\nicon: 🧺\n---\n\n## Today\n\n- [ ] Buy milk\n- [ ] Call Sam about the van\n- [ ] Post the letter\n'
		);
		workspace.commit('Errands');
		await openPage(page, workspace, 'Errands');
		await editor(page).getByText('Call Sam about the van').click();
		await page.keyboard.press('End');

		await page.keyboard.press('Meta+Shift+Backslash');
		await expect(markdownText(page)).toBeFocused();
		await page.keyboard.type(' today');
		await expect
			.poll(() => workspace.read('Errands.md'))
			.toContain('- [ ] Call Sam about the van today\n');
	});

	test('should take an outside change into the text, which stays editable', async ({
		page,
		workspace
	}) => {
		await openPage(page, workspace, 'Garden plan');
		await page.keyboard.press('Meta+Shift+Backslash');
		await expect(markdownText(page)).toHaveAttribute('contenteditable', 'true');

		await workspace.write(
			'garden-plan.md',
			'---\ntitle: Garden plan\n---\nTomatoes along the fence.\n\nAnother app added peppers.\n'
		);
		await expect(markdownText(page)).toContainText('Another app added peppers.');
		await expect(markdownText(page)).toHaveAttribute('contenteditable', 'true');
		await expect(page.getByRole('toolbar', { name: 'Changed outside Kioku' })).toHaveCount(0);

		// Leaving shows the page, with the change in it
		await page.keyboard.press('Meta+Shift+Backslash');
		await expect(editor(page)).toContainText('Another app added peppers.');
	});

	test('should switch a review between Page and Markdown with ⇧⌘\\, as a page tab, and name the key on the other tab', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await workspace
			.agent()
			.edit(
				'garden-plan.md',
				'---\ntitle: Garden plan\n---\nTomatoes by the wall.\n\nPeas by the gate.\n',
				'Sunnier'
			);
		await showChanges(page);
		await changesList(page).getByRole('button', { name: 'Garden plan', exact: true }).click();
		const modes = page.getByRole('main').getByRole('tablist', { name: 'Show as' });
		const tab = (name: string) => modes.getByRole('tab', { name, exact: true });
		// Kept per device, so the review opens on whichever it was left on
		const isMarkdown = (await tab('Markdown').getAttribute('aria-selected')) === 'true';
		const [from, to] = isMarkdown ? ['Markdown', 'Page'] : ['Page', 'Markdown'];

		await page.keyboard.press('Meta+Shift+Backslash');
		await expect(tab(to)).toHaveAttribute('aria-selected', 'true');
		await page.keyboard.press('Meta+Shift+Backslash');
		await expect(tab(from)).toHaveAttribute('aria-selected', 'true');
		await page.keyboard.press('Meta+Shift+Backslash');
		await expect(tab('Page')).toHaveAttribute('aria-selected', String(to === 'Page'));

		// The tab that isn't current says what it shows and the key
		await pointAt(tab(from));
		const tooltip = page.locator('[data-slot="tooltip"]');
		await expect(tooltip).toContainText(from === 'Page' ? 'Show as page' : 'Show as Markdown');
		await expect(tooltip.locator('kbd')).toHaveText('⇧⌘\\');
	});
});
