import {
	box,
	clickOnHover,
	editor,
	expect,
	expectPage,
	openRow,
	openTitledPage,
	settled,
	sidebar,
	test,
	titled,
	toggle
} from '../test';

test.describe('page content', () => {
	test('should color a block from the block menu and keep its color on Turn into', async ({
		page,
		workspace
	}) => {
		await openTitledPage(page, workspace, 'Content', 'Plain line\n\nOther line\n');
		await clickOnHover(
			editor(page).getByText('Plain line'),
			page.getByRole('button', { name: 'Drag to move, click for block actions' })
		);
		await clickOnHover(
			page.getByRole('option', { name: 'Color' }),
			page.getByRole('listbox', { name: 'Color' }).getByRole('option', { name: 'Blue background' })
		);
		await expect
			.poll(() => workspace.read('content.md'))
			.toBe(titled('Content', 'Plain line {background=blue}\n\nOther line\n'));
		await expect(editor(page).locator('[data-background="blue"]')).toHaveText('Plain line');

		// Turn into keeps the color, and the menu's search finds colors
		await page.keyboard.press('Escape');
		await clickOnHover(
			editor(page).getByText('Plain line'),
			page.getByRole('button', { name: 'Drag to move, click for block actions' })
		);
		await page.keyboard.type('heading 2');
		await page.keyboard.press('Enter');
		await expect
			.poll(() => workspace.read('content.md'))
			.toBe(titled('Content', '## Plain line {background=blue}\n\nOther line\n'));
		await clickOnHover(
			editor(page).getByText('Other line'),
			page.getByRole('button', { name: 'Drag to move, click for block actions' })
		);
		await page.keyboard.type('red text');
		await page.keyboard.press('Enter');
		await expect
			.poll(() => workspace.read('content.md'))
			.toBe(titled('Content', '## Plain line {background=blue}\n\nOther line {color=red}\n'));
	});

	test('should draw a callout gray without a color, as Notion’s, and with a border once Default', async ({
		page,
		workspace
	}) => {
		await openTitledPage(page, workspace, 'Content', '> [!note]\n> Water at dawn\n');
		const callout = editor(page).locator('.kioku-callout');
		const fill = (): Promise<string> =>
			callout.evaluate((element) => getComputedStyle(element).backgroundColor);
		const gray = await fill();
		expect(gray).not.toBe('rgba(0, 0, 0, 0)');

		// Its color menu shows it gray, and Default background leaves it a border without a fill
		const pick = async (name: string): Promise<void> => {
			await clickOnHover(
				editor(page).getByText('Water at dawn'),
				page.getByRole('button', { name: 'Drag to move, click for block actions' })
			);
			await clickOnHover(
				page.getByRole('option', { name: 'Color' }),
				page.getByRole('listbox', { name: 'Color' }).getByRole('option', { name })
			);
		};
		await pick('Default background');
		await expect
			.poll(() => workspace.read('content.md'))
			.toBe(titled('Content', '> [!note] {background=default}\n> Water at dawn\n'));
		await expect.poll(fill).toBe('rgba(0, 0, 0, 0)');

		// Gray is its own color again, written as none
		await page.keyboard.press('Escape');
		await pick('Gray background');
		await expect
			.poll(() => workspace.read('content.md'))
			.toBe(titled('Content', '> [!note]\n> Water at dawn\n'));
		await expect.poll(fill).toBe(gray);
	});

	test('should paint colored blocks of every kind across one width, with room between their colors @visual', async ({
		page,
		workspace
	}) => {
		await openTitledPage(
			page,
			workspace,
			'Content',
			[
				'Plain text',
				'',
				'> A quote on yellow {background=yellow}',
				'',
				':::toggle A toggle on blue {background=blue}',
				':::',
				'',
				':::toggle A toggle on green {background=green}',
				':::',
				'',
				'- An item on pink {background=pink}',
				'',
				'Text on gray {background=gray}',
				'',
				'> [!note] A callout',
				''
			].join('\n')
		);
		await expect(editor(page).locator('.kk-block[data-background]')).toHaveCount(5);
		// Each colored block's color, its `::before`, and a callout's box, in page order
		const colors = (): Promise<
			{ kind: string; left: number; right: number; top: number; bottom: number }[]
		> =>
			editor(page)
				.locator('.kk-block[data-background], .kioku-callout')
				.evaluateAll((blocks) =>
					blocks.map((block) => {
						const rect = block.getBoundingClientRect();
						const kind = (block as HTMLElement).dataset['kind'] ?? '';
						if (block.classList.contains('kioku-callout')) {
							return {
								kind,
								left: rect.left,
								right: rect.right,
								top: rect.top,
								bottom: rect.bottom
							};
						}
						const color = getComputedStyle(block, '::before');
						return {
							kind,
							left: rect.left + Number.parseFloat(color.left),
							right: rect.right - Number.parseFloat(color.right),
							top: rect.top + Number.parseFloat(color.top),
							bottom: rect.bottom - Number.parseFloat(color.bottom)
						};
					})
				);
		const [quote, blue, green, item, text, callout] = await colors();
		if (
			quote == null ||
			blue == null ||
			green == null ||
			item == null ||
			text == null ||
			callout == null
		) {
			throw new Error('Five colored blocks and a callout');
		}
		// Every color, the callout's box too, spans one width, where Notion's quote is 2px narrower than its toggle
		for (const color of [blue, green, item, text, callout]) {
			expect(color.left).toBe(quote.left);
			expect(color.right).toBe(quote.right);
		}
		// Notion's 2px between colored toggles, and the room between other kinds' contents
		expect(green.top - blue.bottom).toBe(2);
		expect(item.top - green.bottom).toBe(2);
		expect(blue.top - quote.bottom).toBeGreaterThan(2);
		expect(text.top - item.bottom).toBeGreaterThan(2);
		// A toggle's color is its line and 2px above and below, Notion's 28 at its 16px body, and the quote's bar is the
		// color's left edge, as tall
		const line = await editor(page).evaluate((root) =>
			Number.parseFloat(getComputedStyle(root).lineHeight)
		);
		expect(blue.bottom - blue.top).toBeCloseTo(line + 4, 1);
		const bar = await editor(page)
			.locator('.kk-quote > .kk-content')
			.evaluate((content) => {
				const rect = content.getBoundingClientRect();
				return {
					left: rect.left,
					height: rect.height,
					width: getComputedStyle(content).borderLeftWidth
				};
			});
		expect(bar).toEqual({ left: quote.left, height: quote.bottom - quote.top, width: '3px' });

		// A block moves nowhere when it takes a color: its text stays where the plain line's is
		const plain = await box(editor(page).getByText('Plain text'));
		const gray = await box(editor(page).getByText('Text on gray'));
		expect(gray.x).toBe(plain.x);
	});

	test('should paint open colored toggles as tall, the last in a column too', async ({
		page,
		workspace
	}) => {
		const beds = (color: string): string =>
			`:::toggle Beds {background=${color}}\n\n- Peas\n- Beans\n\n:::\n`;
		await openTitledPage(
			page,
			workspace,
			'Content',
			`${beds('red')}\n${beds('blue')}\n${beds('gray')}\nAfter the beds\n`
		);
		for (let opened = 0; opened < 3; opened += 1) {
			await editor(page).getByRole('button', { name: 'Open toggle' }).first().click();
		}
		const heights = await editor(page)
			.locator('.kk-block[data-background]')
			.evaluateAll((blocks) => blocks.map((block) => getComputedStyle(block, '::before').height));
		expect(heights).toHaveLength(3);
		expect(new Set(heights).size).toBe(1);
	});

	test('should end a colored block as far under a colored one last in it as right of it, as Notion does', async ({
		page,
		workspace
	}) => {
		await openTitledPage(
			page,
			workspace,
			'Content',
			'- [ ] A to-do {background=blue}\n\n  A line {background=red}\n\n- [ ] Another {background=gray}\n\n  > [!tip] A callout\n'
		);
		// How far each color's right and bottom edges lie outside what is nested last in it
		const rooms = (): Promise<{ right: number; bottom: number }[]> =>
			editor(page)
				.locator('[data-kind="todo"]')
				.evaluateAll((blocks) =>
					blocks.map((block) => {
						const edges = (element: Element): { right: number; bottom: number } => {
							const { right, bottom } = element.getBoundingClientRect();
							const color = getComputedStyle(element, '::before');
							const room = color.content === 'none' ? 0 : Number.parseFloat(color.bottom);
							return { right, bottom: bottom - room };
						};
						const outer = edges(block);
						const inner = edges(block.querySelector('.kk-group > .kk-block:last-child') as Element);
						return {
							right: Math.round(outer.right - inner.right),
							bottom: Math.round(outer.bottom - inner.bottom)
						};
					})
				);
		await expect.poll(rooms).toEqual([
			{ right: 8, bottom: 8 },
			{ right: 8, bottom: 8 }
		]);
	});

	test('should keep what is nested in a colored block clear of its color’s right edge, as Notion does', async ({
		page,
		workspace
	}) => {
		const view = '```kioku.view@1\ndatabase: reading-list\n```';
		const row = `|${' A column wider than a word |'.repeat(8)}`;
		const wide = `${row}\n|${' --- |'.repeat(8)}\n${row}`;
		await workspace.write(
			'wide.svg',
			'<svg xmlns="http://www.w3.org/2000/svg" width="2000" height="400"><rect width="2000" height="400"/></svg>'
		);
		const indented = (text: string, prefix: string): string =>
			text.replace(/^(?=.)/gm, prefix).replace(/^$/gm, prefix.trimEnd());
		const nested = ['A nested line', '![](wide.svg)', view, wide].join('\n\n');
		await openTitledPage(
			page,
			workspace,
			'Content',
			[
				`::::::toggle A toggle {background=blue}\n${nested}`,
				':::::toggle A nested toggle {background=red}\nA line in both\n:::::',
				':::::columns\n::::column\nOne\n::::\n\n::::column\nTwo\n::::\n:::::',
				':::::synced ^parts\nA synced line\n:::::\n::::::',
				`:::toggle A heading {heading=2 background=green}\n${nested}\n:::`,
				`- An item {background=pink}\n\n${indented(nested, '  ')}`,
				`- [ ] A to-do {background=orange}\n\n${indented(nested, '  ')}`,
				`> A quote {background=yellow}\n>\n${indented(nested, '> ')}`
			].join('\n\n')
		);
		const colored = editor(page).locator('.kk-block[data-background]');
		await expect(colored).toHaveCount(6);
		const closed = editor(page).getByRole('button', { name: 'Open toggle' });
		for (const left of [2, 1, 0]) {
			await closed.first().click();
			await expect(closed).toHaveCount(left);
		}
		await expect(editor(page).locator('[data-slot="table-scroll"]')).toHaveCount(5);
		await expect(editor(page).locator('img')).toHaveCount(5);

		// How far each colored block's nested blocks end from its color's right edge, the furthest right of what shows in
		// them, where a table scrolls sideways inside itself
		const rooms = (): Promise<number[]> =>
			colored.evaluateAll((blocks) =>
				blocks.map((block) => {
					const group = block.querySelector(':scope > .kk-content > .kk-group');
					const isClipped = (element: Element): boolean => {
						for (
							let up = element.parentElement;
							up != null && up !== group;
							up = up.parentElement
						) {
							if (getComputedStyle(up).overflowX !== 'visible') {
								return true;
							}
						}
						return false;
					};
					const rights = [...(group?.querySelectorAll('*') ?? [])]
						.filter((element) => !isClipped(element))
						.map((element) => element.getBoundingClientRect())
						.filter((rect) => rect.width > 0)
						.map((rect) => rect.right);
					return Math.round(block.getBoundingClientRect().right - Math.max(...rights));
				})
			);
		await expect.poll(rooms).toEqual([8, 8, 8, 8, 8, 8]);
	});

	test('should format and color selected text from the selection toolbar', async ({
		page,
		workspace
	}) => {
		await openTitledPage(page, workspace, 'Content', 'Water the tomatoes early.\n');
		const toolbar = page.getByRole('toolbar', { name: 'Format text' });
		await editor(page)
			.getByText('Water the tomatoes')
			.dblclick({ position: { x: 90, y: 10 } });
		await expect(toolbar).toBeVisible();
		await expect(toolbar.getByRole('button', { name: 'Turn into' })).toHaveText('Text');
		// Above the selected line where there is room, as Notion's and Pages' are, so the text being read stays in view
		const line = await box(editor(page).getByText('Water the tomatoes'));
		await expect
			.poll(async () => (await box(toolbar)).y + (await box(toolbar)).height)
			.toBeLessThan(line.y);

		await toolbar.getByRole('button', { name: 'Color' }).click();
		await page
			.getByRole('listbox', { name: 'Color' })
			.getByRole('option', { name: 'Red text' })
			.click();
		await expect
			.poll(() => workspace.read('content.md'))
			.toBe(titled('Content', 'Water the [tomatoes]{color=red} early.\n'));
		await expect(editor(page).locator('span[data-color="red"]')).toHaveText('tomatoes');

		// Its tooltips open above it, off the selected text
		const bold = toolbar.getByRole('button', { name: 'Bold' });
		await bold.hover();
		const tip = page.locator('[data-slot="tooltip"]', { hasText: 'Bold' });
		await expect(tip).toBeVisible();
		const [tipBox, boldBox] = [await tip.boundingBox(), await bold.boundingBox()];
		expect((tipBox?.y ?? 0) + (tipBox?.height ?? 0)).toBeLessThanOrEqual(boldBox?.y ?? 0);

		// The selection stays, so bold applies to the same word; a background replaces the text color
		// eslint-disable-next-line e2e/hover-then-click -- the toolbar's buttons show without a hover, hovered for the tooltip
		await bold.click();
		await toolbar.getByRole('button', { name: 'Color' }).click();
		await page
			.getByRole('listbox', { name: 'Color' })
			.getByRole('option', { name: 'Yellow background' })
			.click();
		await expect
			.poll(() => workspace.read('content.md'))
			.toBe(titled('Content', 'Water the [**tomatoes**]{background=yellow} early.\n'));

		// Clicking elsewhere hides it
		await editor(page).getByText('early.').click();
		await expect(toolbar).toBeHidden();
	});

	test('should change a callout’s emoji from the emoji picker', async ({ page, workspace }) => {
		await openTitledPage(
			page,
			workspace,
			'Content',
			'> [!note] Water early\n> Before the sun is up.\n'
		);
		const callout = editor(page).locator('.kioku-callout');
		await expect(callout.getByRole('button', { name: 'Change callout icon' })).toHaveText('💡');
		await callout.getByRole('button', { name: 'Change callout icon' }).click();
		await page.getByRole('searchbox', { name: 'Filter emoji' }).fill('seedling');
		await page.locator('button', { hasText: '🌱' }).first().click();
		await expect
			.poll(() => workspace.read('content.md'))
			.toBe(titled('Content', '> [!note] Water early {icon=🌱}\n> Before the sun is up.\n'));
		await expect(callout.getByRole('button', { name: 'Change callout icon' })).toHaveText('🌱');
	});

	test('should match Notion: Remove in a callout’s emoji picker leaves it without one, and Edit icon adds one back', async ({
		page,
		workspace
	}) => {
		await openTitledPage(page, workspace, 'Content', '> [!note] Water early\n');
		const callout = editor(page).locator('.kioku-callout');
		const icon = callout.getByRole('button', { name: 'Change callout icon' });
		await icon.click();
		// The page icon's header: a tab row, Emoji, with Remove beside it at the header's end, then the filter row
		await expect(page.getByRole('tablist').getByRole('tab', { name: 'Emoji' })).toBeVisible();
		await page.getByRole('button', { name: 'Remove' }).click();
		await expect
			.poll(() => workspace.read('content.md'))
			.toBe(titled('Content', '> [!note] Water early {icon=none}\n'));
		await expect(icon).toHaveText('');
		// The text takes the emoji's place, as Notion's moves left by the emoji's width
		expect((await icon.boundingBox())?.width).toBe(0);
		await clickOnHover(
			editor(page).getByText('Water early'),
			page.getByRole('button', { name: 'Drag to move, click for block actions' })
		);
		await page.getByRole('option', { name: 'Edit icon' }).click();
		await expect(page.getByRole('button', { name: 'Remove' })).toHaveCount(0);
		await page.getByRole('searchbox', { name: 'Filter emoji' }).fill('seedling');
		await page.locator('button', { hasText: '🌱' }).first().click();
		await expect
			.poll(() => workspace.read('content.md'))
			.toBe(titled('Content', '> [!note] Water early {icon=🌱}\n'));
		await expect(icon).toHaveText('🌱');
	});

	test('should open a link row from anywhere on it with one click, without selecting it', async ({
		page,
		workspace
	}) => {
		await openTitledPage(
			page,
			workspace,
			'Content',
			'Intro\n\n[[Garden plan]]\n\nSee [[Welcome]] inline.\n'
		);
		const row = editor(page).locator('.kioku-link-row');
		await expect(row).toHaveCount(1);
		await expect(row).toContainText('Garden plan');
		// The whole row highlights on hover
		const background = (): Promise<string> =>
			row.evaluate((element) => getComputedStyle(element).backgroundColor);
		const resting = await background();
		await row.hover();
		await expect.poll(background).not.toBe(resting);
		// Far right of the row, away from the link's text
		const box = await row.boundingBox();
		if (box == null) {
			throw new Error('No link row');
		}
		await page.mouse.click(box.x + box.width - 20, box.y + box.height / 2);
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveText('Garden plan');
	});

	test('should separate a row page’s properties from its text with a rule', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		await openRow(page, 'Piranesi');
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveText('Piranesi');
		const add = page
			.getByRole('complementary', { name: 'Side peek' })
			.getByRole('button', { name: 'Add a property' });
		await expect(add).toBeVisible();
		// About 16px from Add a property to the rule, and from the rule to the page's text
		await expect
			.poll(async () => {
				const ruleBox = await box(page.locator('.kioku-properties > [role="separator"]'));
				const [addBox, textBox] = [await box(add), await box(editor(page))];
				const above = Math.round(ruleBox.y - (addBox.y + addBox.height));
				const below = Math.round(textBox.y - ruleBox.y);
				return [above >= 14, below >= 14 && below <= 24];
			})
			.toEqual([true, true]);

		// Add a property names it, then picks its type, written to database.yaml
		await add.click();
		await page.getByRole('textbox', { name: 'New property name' }).fill('Shelf');
		await page.getByRole('button', { name: 'Text' }).click();
		await expect.poll(() => workspace.read('reading-list/database.yaml')).toContain('Shelf');
	});
});

test.describe('text formatting', () => {
	test('should underline with ⌘U and the toolbar as <u>, as Obsidian writes it, and clear formatting with Undo', async ({
		page,
		workspace
	}) => {
		await openTitledPage(page, workspace, 'Content', 'Water the tomatoes early.\n');
		const toolbar = page.getByRole('toolbar', { name: 'Format text' });
		await editor(page)
			.getByText('Water the tomatoes')
			.dblclick({ position: { x: 90, y: 10 } });
		await expect(toolbar).toBeVisible();

		// Matches Notion: ⌘U underlines, and the toolbar's U shows it
		await page.keyboard.press('Meta+u');
		await expect
			.poll(() => workspace.read('content.md'))
			.toBe(titled('Content', 'Water the <u>tomatoes</u> early.\n'));
		await expect(editor(page).locator('u')).toHaveText('tomatoes');
		await expect(toolbar.getByRole('button', { name: 'Underline' })).toHaveAttribute(
			'aria-pressed',
			'true'
		);
		await toolbar.getByRole('button', { name: 'Bold' }).click();
		await expect
			.poll(() => workspace.read('content.md'))
			.toBe(titled('Content', 'Water the **<u>tomatoes</u>** early.\n'));

		// Notion's Tx takes every mark off, and Undo gives them back
		await toolbar.getByRole('button', { name: 'Clear formatting' }).click();
		await expect
			.poll(() => workspace.read('content.md'))
			.toBe(titled('Content', 'Water the tomatoes early.\n'));
		await page.keyboard.press('Meta+z');
		await expect
			.poll(() => workspace.read('content.md'))
			.toBe(titled('Content', 'Water the **<u>tomatoes</u>** early.\n'));
	});

	test('should offer the color picked last first, and give it with ⇧⌘H to selected text and blocks', async ({
		page,
		workspace
	}) => {
		await openTitledPage(
			page,
			workspace,
			'Content',
			'Water the tomatoes early.\n\nFeed the roses.\n'
		);
		const toolbar = page.getByRole('toolbar', { name: 'Format text' });
		await editor(page)
			.getByText('Water the tomatoes')
			.dblclick({ position: { x: 90, y: 10 } });
		await toolbar.getByRole('button', { name: 'Color' }).click();
		const colors = page.getByRole('listbox', { name: 'Color' });
		// Nothing picked yet on this Mac, so nothing is offered as last used
		await expect(colors.getByRole('option', { name: /^Last used/ })).toHaveCount(0);
		await colors.getByRole('option', { name: 'Green background' }).click();
		await expect
			.poll(() => workspace.read('content.md'))
			.toBe(
				titled('Content', 'Water the [tomatoes]{background=green} early.\n\nFeed the roses.\n')
			);

		// Matches Notion: ⇧⌘H gives it to other selected text
		await editor(page)
			.getByText('Water the')
			.dblclick({ position: { x: 10, y: 10 } });
		await expect(toolbar).toBeVisible();
		await page.keyboard.press('Meta+Shift+h');
		await expect
			.poll(() => workspace.read('content.md'))
			.toBe(
				titled(
					'Content',
					'[Water]{background=green} the [tomatoes]{background=green} early.\n\nFeed the roses.\n'
				)
			);
		await toolbar.getByRole('button', { name: 'Color' }).click();
		await expect(colors.getByRole('option', { name: 'Last used: Green background' })).toBeVisible();
		await page.keyboard.press('Escape');

		// And to selected blocks, where the block menu's Color offers it first too
		await editor(page).getByText('Feed the roses.').click();
		await page.keyboard.press('Escape');
		await expect(editor(page).locator('.kioku-block-selected')).toHaveText('Feed the roses.');
		await page.keyboard.press('Meta+Shift+h');
		await expect
			.poll(() => workspace.read('content.md'))
			.toBe(
				titled(
					'Content',
					'[Water]{background=green} the [tomatoes]{background=green} early.\n\nFeed the roses. {background=green}\n'
				)
			);
		await page.keyboard.press('Meta+/');
		await page.getByRole('option', { name: 'Color' }).hover();
		await expect(
			page
				.getByRole('listbox', { name: 'Color' })
				.getByRole('option', { name: 'Last used: Green background' })
		).toBeVisible();
	});

	test('should keep the toolbar off the selected text, above it over the top bar, and under its last line where the window has no room', async ({
		page,
		workspace
	}) => {
		const long = 'Plant the seedlings out once the nights stay warm '.repeat(6).trim();
		const filler = Array.from({ length: 30 }, (_, i) => `Line ${String(i + 1)}`).join('\n\n');
		await openTitledPage(page, workspace, 'Content', `Intro\n\n${long}\n\n${filler}\n`);
		const paragraph = editor(page).locator('.kk-block', { hasText: 'Plant the seedlings' });
		const text = paragraph.locator('.kk-line');
		// At the top of the page's scroll, its content area has no room above it and the window has
		await paragraph.evaluate((element) => element.scrollIntoView({ block: 'start' }));
		const toolbar = page.getByRole('toolbar', { name: 'Format text' });
		const place = async (): Promise<string> => {
			const bar = await box(toolbar);
			const lines = await box(text);
			const isBelow = bar.y >= lines.y + lines.height - 1;
			return bar.y + bar.height <= lines.y + 1 ? 'above' : isBelow ? 'below' : 'over';
		};
		await text.dblclick({ position: { x: 10, y: 10 } });
		await expect(toolbar).toBeVisible();
		await expect.poll(place).toBe('above');

		// With the whole paragraph selected and its first line near the window's top, below its last line
		await page.mouse.wheel(0, 60);
		await settled(page);
		const { height } = await box(text);
		await text.click({ clickCount: 3, position: { x: 10, y: height - 10 } });
		await expect.poll(place).toBe('below');
	});

	test('should turn a toggle into a page holding its blocks, leaving a link, with Undo @smoke', async ({
		page,
		workspace
	}) => {
		await openTitledPage(
			page,
			workspace,
			'Content',
			`${toggle('Seeds', 'Tomatoes and basil.')}\n\nAfter\n`
		);
		await clickOnHover(
			editor(page).getByText('Seeds'),
			page.getByRole('button', { name: 'Drag to move, click for block actions' })
		);
		await page.getByRole('option', { name: 'Turn into' }).hover();
		// Matches Notion: Page follows the headings
		const targets = page.getByRole('listbox', { name: 'Turn into' }).getByRole('option');
		await expect(targets.nth(4)).toHaveAccessibleName('Page');
		await clickOnHover(
			page.getByRole('option', { name: 'Turn into' }),
			targets.filter({ hasText: /^Page$/ })
		);

		// The page goes last in this page's order, as any page made in the window does
		await expectPage(workspace, 'content.md', {
			title: 'Content',
			properties: { order: ['seeds'] },
			body: '[[content/seeds]]\n\nAfter\n'
		});
		await expect
			.poll(() => workspace.read('content/seeds.md'))
			.toMatch(/^---\ntitle: Seeds\n---\nTomatoes and basil\./);
		await expect(editor(page).getByText('Seeds')).toBeVisible();

		await page.getByRole('button', { name: 'Undo' }).click();
		await expect
			.poll(() => workspace.read('content.md'))
			.toContain(`\n${toggle('Seeds', 'Tomatoes and basil.')}\n\nAfter\n`);
		await expect.poll(() => workspace.exists('content/seeds.md')).toBe(false);
	});

	test('should take a turn into a page back with ⌘Z, deleting the page, and do it again with ⌘⇧Z, as one step', async ({
		page,
		workspace
	}) => {
		await openTitledPage(
			page,
			workspace,
			'Content',
			`${toggle('Seeds', 'Tomatoes and basil.')}\n\nAfter\n`
		);
		await clickOnHover(
			editor(page).getByText('Seeds'),
			page.getByRole('button', { name: 'Drag to move, click for block actions' })
		);
		await clickOnHover(
			page.getByRole('option', { name: 'Turn into' }),
			page
				.getByRole('listbox', { name: 'Turn into' })
				.getByRole('option')
				.filter({ hasText: /^Page$/ })
		);
		await expect.poll(() => workspace.exists('content/seeds.md')).toBe(true);
		await expect(editor(page).getByRole('link', { name: 'Seeds' })).toBeVisible();

		await page.keyboard.press('Meta+z');
		await expect
			.poll(() => workspace.read('content.md'))
			.toContain(`${toggle('Seeds', 'Tomatoes and basil.')}\n\nAfter\n`);
		await expect.poll(() => workspace.exists('content/seeds.md')).toBe(false);
		await page.keyboard.press('Meta+Shift+z');
		await expect.poll(() => workspace.exists('content/seeds.md')).toBe(true);
		await expect.poll(() => workspace.read('content.md')).toContain('[[content/seeds]]');
	});

	test('should take blocks moved to another page back from both pages with ⌘Z, and move them again with ⌘⇧Z, as one step', async ({
		page,
		workspace
	}) => {
		const garden = await workspace.read('garden-plan.md');
		const moved = `${garden.trimEnd()}\n\nTwo\n`;
		await openTitledPage(page, workspace, 'Content', 'One\n\nTwo\n\nThree\n');
		await clickOnHover(
			editor(page).getByText('Two'),
			page.getByRole('button', { name: 'Drag to move, click for block actions' })
		);
		await page.getByRole('option', { name: 'Move to…' }).click();
		await page.keyboard.type('gard');
		await page.getByRole('option', { name: 'Garden plan' }).click();
		await expect.poll(() => workspace.read('content.md')).toBe(titled('Content', 'One\n\nThree\n'));
		await expect.poll(() => workspace.read('garden-plan.md')).toBe(moved);
		// ⌘Z once the page shows the move
		await expect(editor(page).getByText('Two', { exact: true })).toHaveCount(0);

		await page.keyboard.press('Meta+z');
		await expect
			.poll(() => workspace.read('content.md'))
			.toBe(titled('Content', 'One\n\nTwo\n\nThree\n'));
		await expect.poll(() => workspace.read('garden-plan.md')).toBe(garden);
		await page.keyboard.press('Meta+Shift+z');
		await expect.poll(() => workspace.read('content.md')).toBe(titled('Content', 'One\n\nThree\n'));
		await expect.poll(() => workspace.read('garden-plan.md')).toBe(moved);
	});
});
