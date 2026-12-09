import { box, clickOnHover, editor, expect, openPage, settled, test } from '../test';

test.describe('content blocks', () => {
	test('should wrap a code block’s long lines, as Notion, and scroll them with Wrap code off in Settings', async ({
		page,
		workspace
	}) => {
		await openPage(
			page,
			workspace,
			'Content',
			`\`\`\`ts\nconst a = "${'long '.repeat(60)}";\n\`\`\`\n`
		);
		const block = editor(page).locator('.kioku-code');
		const isWrapped = (): Promise<boolean> =>
			block.locator('pre').evaluate((pre) => pre.scrollWidth <= pre.clientWidth + 1);
		await expect.poll(isWrapped).toBe(true);

		// A preference of this device, for every code block, as the editor's other preferences are
		await page.keyboard.press('Meta+Comma');
		const wrap = page
			.getByRole('main', { name: 'Settings: Preferences' })
			.getByRole('switch', { name: 'Wrap code' });
		await expect(wrap).toBeChecked();
		await wrap.click();
		await page.keyboard.press('Meta+w');
		await expect.poll(isWrapped).toBe(false);
	});

	test('should keep a code block’s text and language, copy it and change its language', async ({
		page,
		workspace
	}) => {
		// Records what the page copies, since WebKit's clipboard can't be read in tests
		await page.addInitScript(() => {
			const copied: string[] = [];
			Object.assign(window, { copied });
			Object.defineProperty(navigator, 'clipboard', {
				value: { writeText: (text: string) => Promise.resolve(void copied.push(text)) }
			});
		});
		// Written by its long name, which the toolbar labels as it labels `ts`
		const original = 'Before\n\n```typescript\nconst a = 1;\nconst b = "two";\n```\n\nAfter\n';
		await openPage(page, workspace, 'Content', original);
		const block = editor(page).locator('.kioku-code');
		await expect(block.locator('code')).toHaveText('const a = 1;\nconst b = "two";');
		// The toolbar names the language as Notion's does
		await expect(block.getByRole('combobox', { name: 'Language' })).toHaveText('TypeScript');
		// Colors arrive from the worker as CSS variables for both themes
		await expect(block.locator('code span[style*="--shiki-dark"]').first()).toBeVisible();

		await block.getByRole('button', { name: 'Copy code' }).click();
		await expect(block.getByRole('button', { name: 'Copied' })).toBeVisible();
		expect(await page.evaluate(() => (window as unknown as { copied: string[] }).copied)).toEqual([
			'const a = 1;\nconst b = "two";'
		]);

		await block.getByText('const b').click();
		await page.keyboard.press('End');
		await page.keyboard.type(' // typed');
		await expect
			.poll(() => workspace.read('Content.md'))
			.toBe(original.replace('"two";', '"two"; // typed'));

		await block.getByRole('combobox', { name: 'Language' }).click();
		await page.getByPlaceholder('Search languages…').fill('Pyth');
		await page.getByRole('option', { name: 'Python' }).click();
		await expect.poll(() => workspace.read('Content.md')).toContain('```python\nconst a = 1;');
	});

	test('should open the language picker on its chosen language, highlighted, whole and about in the list’s middle, on whole rows', async ({
		page,
		workspace
	}) => {
		await openPage(page, workspace, 'Content', 'Before\n\n```python\nprint(1)\n```\n');
		const block = editor(page).locator('.kioku-code');
		await block.getByRole('combobox', { name: 'Language' }).click();
		const list = page.getByRole('listbox');
		const chosen = list.getByRole('option', { name: 'Python' });
		await expect(chosen).toBeVisible();
		// Highlighted, so Enter keeps it and the arrows move on from it, as a native pop-up opens on its item
		await expect(chosen).toHaveAttribute('data-highlighted', '');
		const [shown, row] = [await box(list), await box(chosen)];
		// Whole, and its middle near the list's
		expect(row.y).toBeGreaterThanOrEqual(shown.y);
		expect(row.y + row.height).toBeLessThanOrEqual(shown.y + shown.height);
		expect(Math.abs(row.y + row.height / 2 - (shown.y + shown.height / 2))).toBeLessThan(
			row.height
		);
		// The top row is whole: scrolled by whole rows, measured unscaled, since the popup scales in as it opens, and the
		// field has a line under it once the rows go under it
		const scrolled = await list.evaluate((element) => element.scrollTop);
		const rowHeight = await chosen.evaluate((element) => (element as HTMLElement).offsetHeight);
		expect(scrolled).toBeGreaterThan(0);
		expect(scrolled % rowHeight).toBe(0);
		const header = page.getByPlaceholder('Search languages…').locator('xpath=../..');
		await expect(header).not.toHaveCSS('border-bottom-color', 'rgba(0, 0, 0, 0)');
	});

	test('should color the first code block in light mode as in dark', async ({
		page,
		workspace
	}) => {
		// The first block a page's worker colors, with an arrow function's parameters, which WebKit's first pass
		// over a new grammar left plain in light mode
		await openPage(
			page,
			workspace,
			'Content',
			[
				'The settle races the heartbeat. See [[Garden plan]].',
				'',
				'- The step reads `machine_backing` late',
				'',
				'> [!note]',
				'> Rerun twenty times.',
				'',
				'```ts',
				'const settle = (call: Call, backing: BackingRef) =>',
				'  dispatch(call, backing);',
				'```',
				''
			].join('\n')
		);
		const code = editor(page).locator('.kioku-code code');
		const coloredWords = (): Promise<string[]> =>
			code.evaluate((element) =>
				[...element.querySelectorAll('span')]
					.filter((span) => getComputedStyle(span).color !== getComputedStyle(element).color)
					.map((span) => span.textContent ?? '')
			);
		await expect.poll(coloredWords).toContain('BackingRef');
		const light = await coloredWords();
		expect(light).toEqual(expect.arrayContaining(['const', 'Call', '=>', 'dispatch']));
		await page.emulateMedia({ colorScheme: 'dark' });
		await expect.poll(coloredWords).toEqual(light);
	});

	test('should render inline and block math while prices stay text', async ({
		page,
		workspace
	}) => {
		// A price before an equation on its line is escaped, or the equation's closing `$` would close its `$`
		const original = 'It costs \\$5 and \\$10, where $p = 1 - q$.\n\n$$\nE = mc^2\n$$\n\nAfter\n';
		await openPage(page, workspace, 'Content', original);
		const paragraph = editor(page).locator('.kk-line').first();
		await expect(paragraph).toContainText('It costs $5 and $10, where');
		await expect(paragraph.locator('.kioku-math-inline .katex')).toBeVisible();
		await expect(paragraph.locator('.kioku-math-inline')).toHaveCount(1);
		const block = editor(page).locator('.kioku-source[data-type="math_block"]');
		await expect(block.locator('.katex-display')).toBeVisible();
		await expect(block.locator('pre.kioku-source-code')).toBeHidden();

		// Clicking the equation opens its source in the popover, selected whole as in Notion
		await block.locator('.katex-display').click();
		await expect(block.locator('pre.kioku-source-code')).toBeVisible();
		await page.keyboard.press('ArrowRight');
		await page.keyboard.type(' + 1');
		await expect
			.poll(() => workspace.read('Content.md'))
			.toBe(original.replace('E = mc^2', 'E = mc^2 + 1'));
	});

	test('should render a Mermaid diagram in its card, and its source when it can’t', async ({
		page,
		workspace
	}) => {
		await openPage(
			page,
			workspace,
			'Content',
			'Flow:\n\n```mermaid\ngraph TD\n  A[Start] --> B[Done]\n```\n\n```mermaid\nnot a diagram\n```\n'
		);
		const broken = editor(page).locator('.kioku-source[data-type="mermaid"]').nth(1);
		await expect(broken.locator('.kioku-mermaid-error pre')).toHaveText('not a diagram', {
			timeout: 15_000
		});
		const card = editor(page).locator('.kioku-source[data-type="mermaid"]').first();
		await expect(card.getByText('Mermaid', { exact: true })).toBeAttached();
		await expect(card.locator('.kioku-mermaid-diagram svg')).toBeVisible({ timeout: 15_000 });
		await expect(card.locator('.kioku-mermaid-diagram svg')).toContainText('Start');
		await expect(card.getByRole('button', { name: 'Expand' })).toBeAttached();
	});

	test('should match Notion: switch a Mermaid diagram between Split, Code and Preview, kept in its block', async ({
		page,
		workspace
	}) => {
		const original = 'Flow:\n\n```mermaid\ngraph TD\n  A[Start] --> B[Done]\n```\n';
		await openPage(page, workspace, 'Content', original);
		const card = editor(page).locator('.kioku-source[data-type="mermaid"]');
		const code = card.locator('pre.kioku-source-code');
		const diagram = card.locator('.kioku-mermaid-diagram svg');
		const show = async (choice: string): Promise<void> => {
			await clickOnHover(card, card.getByRole('button', { name: 'Show', exact: true }));
			await page.getByRole('button', { name: choice, exact: true }).click();
			// Away from the diagram, so its code shows by the choice alone
			await editor(page).getByText('Flow:', { exact: true }).click();
		};
		// Split by default, as Notion's: the code with the diagram under it
		await expect(diagram).toBeVisible({ timeout: 15_000 });
		await expect(code).toBeVisible();

		// Each choice is the block's, written in its fence like any edit
		await show('Code');
		await expect
			.poll(() => workspace.read('Content.md'))
			.toBe(original.replace('```mermaid', '```mermaid {show=code}'));
		await expect(code).toBeVisible();
		await expect(diagram).toHaveCount(0);

		// Preview: the diagram alone, its code while the caret is in it
		await show('Preview');
		await expect
			.poll(() => workspace.read('Content.md'))
			.toBe(original.replace('```mermaid', '```mermaid {show=preview}'));
		await expect(diagram).toBeVisible({ timeout: 15_000 });
		await expect(code).toBeHidden();
		await diagram.click();
		await expect(code).toBeVisible();
		await editor(page).getByText('Flow:', { exact: true }).click();
		await expect(code).toBeHidden();

		// Split again writes nothing, the default
		await show('Split');
		await expect.poll(() => workspace.read('Content.md')).toBe(original);
		await expect(code).toBeVisible();
	});

	test('should turn a code block into a Mermaid diagram from its language picker', async ({
		page,
		workspace
	}) => {
		await openPage(page, workspace, 'Content', '```\ngraph LR\n  A --> B\n```\n');
		await editor(page).getByRole('combobox', { name: 'Language' }).click();
		await page.getByPlaceholder('Search languages…').fill('Merm');
		await page.getByRole('option', { name: 'Mermaid' }).click();
		await expect(editor(page).locator('.kioku-mermaid-diagram svg')).toBeVisible({
			timeout: 15_000
		});
		await expect
			.poll(() => workspace.read('Content.md'))
			.toBe('```mermaid\ngraph LR\n  A --> B\n```\n');
	});

	test('should open a page with code, math and diagrams without rewriting it', async ({
		page,
		workspace
	}) => {
		const original =
			'Costs \\$5 and \\$10, or $x$.\n\n```   ts\nlet a\n```\n\n$$\n  x^2\n$$\n\n```mermaid\ngraph TD\n  A-->B\n```\n\n* star\n';
		await openPage(page, workspace, 'Content', original);
		await expect(editor(page).locator('.kioku-math-inline .katex')).toBeVisible();
		await expect(editor(page).locator('.kioku-mermaid-diagram svg')).toBeVisible({
			timeout: 15_000
		});
		await settled(page);
		expect(await workspace.read('Content.md')).toBe(original);
	});
});
