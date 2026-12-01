import type { Locator, Page } from '@playwright/test';
import { editor, expect, sidebar, test, type TWorkspace } from './test';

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

async function openPage(page: Page, workspace: TWorkspace, title: string): Promise<void> {
	await workspace.open(page);
	await sidebar(page).getByRole('treeitem', { name: title, exact: true }).click();
	await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveValue(title);
}

test.describe('markdown mode', () => {
	test('should show headings larger in the text, by level, so the outline reads, and the way back beside Done', async ({
		page,
		workspace
	}) => {
		await workspace.write('Outline.md', '# Big\n\n## Middle\n\n### Small\n\nText\n');
		workspace.commit('Outline');
		await openPage(page, workspace, 'Outline');
		await page.keyboard.press('Meta+Shift+Backslash');
		await expect(markdownText(page)).toContainText('Text');
		const size = (text: string): Promise<number> =>
			textLine(page, text)
				.locator('span', { hasText: text })
				.last()
				.evaluate((span) => parseFloat(getComputedStyle(span).fontSize));
		const big = await size('Big');
		const middle = await size('Middle');
		const small = await size('Small');
		const text = await textLine(page, 'Text').evaluate((line) =>
			parseFloat(getComputedStyle(line).fontSize)
		);
		expect(big).toBeGreaterThan(middle);
		expect(middle).toBeGreaterThan(small);
		expect(small).toBeGreaterThan(text);
		await expect(page.getByRole('button', { name: 'Done', exact: true })).toContainText('⇧⌘\\');
	});

	test('should edit the whole file as text, frontmatter included, and show the edit in the page', async ({
		page,
		workspace
	}) => {
		await workspace.write('Garden plan.md', '---\nstatus: draft\n---\nTomatoes along the fence.\n');
		workspace.commit('Plan the garden');
		await openPage(page, workspace, 'Garden plan');
		await page.keyboard.press('Meta+Shift+i');
		const properties = panel(page).getByRole('list', { name: 'Properties' });
		await expect(properties.getByRole('listitem', { name: 'status' })).toContainText('draft');

		await page.keyboard.press('Meta+Shift+Backslash');
		await expect(markdownText(page)).toContainText('status: draft');
		await expect(markdownText(page)).toContainText('Tomatoes along the fence.');
		// The title is the file's name, not a line of the text, so it isn't edited here
		await expect(page.getByRole('heading', { name: 'Garden plan', level: 1 })).toBeVisible();
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveCount(0);

		await textLine(page, 'status: draft').click();
		await page.keyboard.press('End');
		await page.keyboard.press('Shift+Alt+ArrowLeft');
		await page.keyboard.type('done');
		await textLine(page, 'Tomatoes along the fence.').click();
		await page.keyboard.press('End');
		await page.keyboard.type(' And basil.');
		await expect
			.poll(() => workspace.read('Garden plan.md'))
			.toBe('---\nstatus: done\n---\nTomatoes along the fence. And basil.\n');
		// The panel's properties follow the text
		await expect(properties.getByRole('listitem', { name: 'status' })).toContainText('done');

		await page.getByRole('button', { name: 'Done', exact: true }).click();
		await expect(markdownText(page)).toHaveCount(0);
		await expect(editor(page)).toContainText('Tomatoes along the fence. And basil.');
		await expect(editor(page)).toHaveAttribute('contenteditable', 'true');
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveValue('Garden plan');
		await expect(properties.getByRole('listitem', { name: 'status' })).toContainText('done');
	});

	test('should leave the file byte for byte as it was, and keep Markdown the page has no form for', async ({
		page,
		workspace
	}) => {
		// Spacing and line endings as another editor left them
		const text = '---\r\nStatus:   Draft\r\n---\r\n\n\nTomatoes along the fence.\n\n* Peas\n';
		await workspace.write('Garden plan.md', text);
		workspace.commit('Plan the garden');
		await openPage(page, workspace, 'Garden plan');

		await page.keyboard.press('Meta+Shift+Backslash');
		await expect(markdownText(page)).toContainText('Status:   Draft');
		await page.keyboard.press('Meta+Shift+Backslash');
		await expect(editor(page)).toBeVisible();
		expect(await workspace.read('Garden plan.md')).toBe(text);

		// A line the page's editor has no form for, typed as text, stays as typed after an edit in the page
		await page.keyboard.press('Meta+Shift+Backslash');
		await textLine(page, 'Peas').click();
		await page.keyboard.press('End');
		// As typed, without the Markdown keys continuing the list
		await page.keyboard.insertText('\n\n<!-- Ask about the seeds -->');
		await expect
			.poll(() => workspace.read('Garden plan.md'))
			.toBe(`${text}\n<!-- Ask about the seeds -->\n`);
		await page.getByRole('button', { name: 'Done', exact: true }).click();
		await editor(page).getByText('Tomatoes along the fence.').click();
		await page.keyboard.press('End');
		await page.keyboard.type(' Beans.');
		await expect.poll(() => workspace.read('Garden plan.md')).toContain('fence. Beans.');
		const saved = await workspace.read('Garden plan.md');
		expect(saved).toContain('\n<!-- Ask about the seeds -->\n');
		expect(saved.startsWith('---\r\nStatus:   Draft\r\n---\r\n')).toBe(true);
	});

	test("should merge an agent's write into the text, keeping the caret", async ({
		page,
		workspace
	}) => {
		await workspace.write(
			'Garden plan.md',
			'Tomatoes along the fence.\n\nPeas by the gate.\n\nWater on Sundays.\n'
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
				'Garden plan.md',
				'Water on Sundays.',
				'Water on Sundays and Wednesdays.',
				'Dry summer'
			);
		await expect(markdownText(page)).toContainText('Water on Sundays and Wednesdays.');
		await page.keyboard.type(' Corn.');
		await expect
			.poll(() => workspace.read('Garden plan.md'))
			.toBe(
				'Tomatoes along the fence. Beans. Corn.\n\nPeas by the gate.\n\nWater on Sundays and Wednesdays.\n'
			);
	});

	test('should switch from the page menu and ⇧⌘\\, stay on across a reload and leave ⌘\\ to the sidebar', async ({
		page,
		workspace
	}) => {
		await openPage(page, workspace, 'Garden plan');
		await page.getByRole('button', { name: 'Page actions' }).click();
		await page.getByRole('menuitem', { name: 'Edit as Markdown' }).click();
		await expect(markdownText(page)).toContainText('Tomatoes along the fence.');

		// Kept on this device, for every page tab
		await page.reload();
		await expect(markdownText(page)).toContainText('Tomatoes along the fence.');
		await sidebar(page).getByRole('treeitem', { name: 'Welcome', exact: true }).click();
		await expect(markdownText(page)).toContainText('Pages save as you type');

		await page.keyboard.press('Meta+Backslash');
		await expect(sidebar(page)).toBeHidden();
		await expect(markdownText(page)).toBeVisible();
		await page.keyboard.press('Meta+Backslash');

		await page.getByRole('button', { name: 'Page actions' }).click();
		await page.getByRole('menuitem', { name: 'Edit as page' }).click();
		await expect(editor(page)).toContainText('Pages save as you type');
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

	test('should show the text read-only while an outside change waits for review', async ({
		page,
		workspace
	}) => {
		await openPage(page, workspace, 'Garden plan');
		await page.keyboard.press('Meta+Shift+Backslash');
		await expect(markdownText(page)).toHaveAttribute('contenteditable', 'true');

		await workspace.write(
			'Garden plan.md',
			'Tomatoes along the fence.\n\nAnother app added peppers.\n'
		);
		await expect(page.getByRole('toolbar', { name: 'Changed outside Kioku' })).toBeVisible();
		await expect(markdownText(page)).toContainText('Another app added peppers.');
		await expect(markdownText(page)).toHaveAttribute('contenteditable', 'false');

		// Done still leaves, to the change shown in place
		await page.getByRole('button', { name: 'Done', exact: true }).click();
		await expect(
			page.getByRole('main').getByRole('group', { name: 'Outside change' })
		).toContainText('Another app added peppers.');
	});
});
