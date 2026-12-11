import type { Locator, Page } from '@playwright/test';
import {
	box,
	editor,
	expect,
	openPage,
	settled,
	sidebar,
	test,
	toggle,
	windowTab,
	type TWorkspace
} from '../test';

/*
 * Notion's editor behavior as acceptance tests, one per item of the editor behavior checklist, whose ids are in
 * brackets. They drive the page with the keyboard and mouse and check the file and what shows. The few places that
 * need the editor's DOM, or the file's form of a block, are the helpers at the end.
 */

test.describe('editor feel', () => {
	test.describe('keys', () => {
		test('should ask the system for no autocorrect or automatic capitals in the text and the title, keeping the spelling underline', async ({
			page,
			workspace
		}) => {
			// Matches Notion's desktop app, which leaves "teh" as typed; WebKit in a test has no autocorrect to fire, so
			// the editors' request is checked, and the native checklist checks that WKWebView honors it
			await openPage(page, workspace, 'Blocks', 'Said\n');
			for (const field of [editor(page), page.getByRole('textbox', { name: 'Page title' })]) {
				await expect(field).toHaveAttribute('autocorrect', 'off');
				await expect(field).toHaveAttribute('autocapitalize', 'off');
				await expect(field).toHaveAttribute('spellcheck', 'true');
			}
		});

		test('should curl typed quotes, give the straight one back on ⌘Z, and keep them straight once turned off [K15]', async ({
			page,
			workspace
		}) => {
			await openPage(page, workspace, 'Blocks', 'Said\n');
			await caretAtEnd(page, 'Said');
			await page.keyboard.type(' "so" it');
			await page.keyboard.type("'");
			await page.keyboard.press('Meta+z');
			await page.keyboard.type('s');
			await expect.poll(() => read(workspace)).toBe("Said “so” it's\n");

			// Kioku settings › General › Smart quotes, a setting of this Mac, then back to the page
			await page.keyboard.press('Meta+,');
			await page.getByRole('switch', { name: 'Smart quotes' }).click();
			await page.keyboard.press('Meta+w');
			await sidebar(page).getByRole('treeitem', { name: 'Blocks' }).click();
			await caretAtEnd(page, "Said “so” it's");
			await page.keyboard.type(' "now"');
			await expect.poll(() => read(workspace)).toBe('Said “so” it\'s "now"\n');
		});

		test('should keep a line left empty between two blocks, and take it out with Backspace [K1]', async ({
			page,
			workspace
		}) => {
			await openPage(page, workspace, 'Blocks', 'One\n\nTwo\n');
			const lines = editor(page).locator('.kk-line');
			await caretAtEnd(page, 'One');
			await page.keyboard.press('Enter');
			await expect.poll(() => read(workspace)).toBe('One\n\n\nTwo\n');

			await page.reload();
			await expect(lines).toHaveText(['One', '', 'Two']);
			await lines.nth(1).click();
			await page.keyboard.press('Backspace');
			await expect(lines).toHaveText(['One', 'Two']);
			await expect.poll(() => read(workspace)).toBe('One\n\nTwo\n');
		});

		test('should suggest emoji for `:` and a name, as Notion does, and keep the text on Escape [K16]', async ({
			page,
			workspace
		}) => {
			await openPage(page, workspace, 'Blocks', 'Hi\n');
			await caretAtEnd(page, 'Hi');
			await page.keyboard.type(' :rocke');
			const grid = page.getByRole('listbox', { name: 'Emoji' });
			await expect(grid.getByRole('option', { name: 'Rocket' })).toBeVisible();
			await page.keyboard.press('Enter');
			await expect.poll(() => read(workspace)).toBe('Hi 🚀\n');

			// Escape keeps what was typed, and a time such as 12:30 suggests nothing
			await page.keyboard.type(' at 12:30 :smi');
			await expect(grid).toBeVisible();
			await page.keyboard.press('Escape');
			await expect(grid).toBeHidden();
			await expect.poll(() => read(workspace)).toBe('Hi 🚀 at 12:30 :smi\n');
		});
	});

	test.describe('turn into', () => {
		test('should keep a toggle’s blocks when it turns into a bulleted list [S3]', async ({
			page,
			workspace
		}) => {
			await openPage(page, workspace, 'Blocks', `${toggle('Tog', 'Child')}\n`);
			await editor(page).getByText('Tog').click();
			await page.keyboard.press('Escape');
			await page.keyboard.press('Meta+/');
			await page.keyboard.type('bulleted');
			await page.getByRole('option', { name: 'Bulleted list' }).click();
			await expect.poll(() => read(workspace)).toBe('- Tog\n\n  Child\n');
		});
	});

	test.describe('toggles', () => {
		test('should show every toggle closed when a page opens, empty ones too, an empty one’s triangle muted [T1] [T6]', async ({
			page,
			workspace
		}) => {
			await openPage(
				page,
				workspace,
				'Blocks',
				`${toggle('Full', 'Inside')}\n\n${toggle('Empty')}\n`
			);
			await expect(toggleButton(page, 'Full')).toHaveAttribute('aria-expanded', 'false');
			await expect(toggleButton(page, 'Empty')).toHaveAttribute('aria-expanded', 'false');
			await expect(editor(page).getByText('Inside')).toBeHidden();
			// Faded as Notion's, at half opacity
			await expect(toggleButton(page, 'Empty')).toHaveCSS('opacity', '0.5');
			await expect(toggleButton(page, 'Full')).toHaveCSS('opacity', '1');
		});

		test('should keep a toggle open while the page changes and across pages, without writing it [T2]', async ({
			page,
			workspace
		}) => {
			const text = `${toggle('Tog', 'Inside')}\n\nOne\n\nTwo\n`;
			await openPage(page, workspace, 'Blocks', text);
			await toggleButton(page, 'Tog').click();
			await expect(editor(page).getByText('Inside')).toBeVisible();
			// Moving other blocks redraws the page around the toggle
			await editor(page).getByText('Two').click();
			await page.keyboard.press('Meta+Shift+ArrowUp');
			await expect(editor(page).getByText('Inside')).toBeVisible();
			// The move is written, without the toggle's state
			await expect.poll(() => read(workspace)).toBe(`${toggle('Tog', 'Inside')}\n\nTwo\n\nOne\n`);
			// Another page and back, in the same session
			await sidebar(page).getByRole('treeitem', { name: 'Welcome' }).click();
			await sidebar(page).getByRole('treeitem', { name: 'Blocks' }).click();
			await expect(editor(page).getByText('Inside')).toBeVisible();
			await settled(page);
			expect(await read(workspace)).not.toContain('open');
		});

		test('should open the toggles opened on this device again after a link, going back and a reload [T2]', async ({
			page,
			workspace
		}) => {
			const text = `${toggle('Packing', 'Socks')}\n\n${toggle('Later', 'Tent')}\n\n[[Welcome]]\n`;
			await openPage(page, workspace, 'Blocks', text);
			await toggleButton(page, 'Packing').click();
			await expect(editor(page).getByText('Socks')).toBeVisible();
			// A link and back
			await editor(page).getByRole('link', { name: 'Welcome' }).click();
			await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveText('Welcome');
			await page.keyboard.press('Meta+[');
			await expect(editor(page).getByText('Socks')).toBeVisible();
			await expect(editor(page).getByText('Tent')).toBeHidden();
			// Kept on this device, so a reload opens it again, and nothing goes into the file
			await expect
				.poll(() => page.evaluate(() => localStorage.getItem('kioku:open-toggles') ?? ''))
				.toContain('Packing');
			await page.reload();
			await sidebar(page).getByRole('treeitem', { name: 'Blocks' }).click();
			await expect(editor(page).getByText('Socks')).toBeVisible();
			await expect(toggleButton(page, 'Later')).toHaveAttribute('aria-expanded', 'false');
			expect(await read(workspace)).toBe(text);
		});

		test('should say an open empty toggle is empty and add its first block on a click [T4]', async ({
			page,
			workspace
		}) => {
			await openPage(page, workspace, 'Blocks', `${toggle('Empty')}\n`);
			await toggleButton(page, 'Empty').click();
			const hint = editor(page).getByText('Empty toggle. Click or drop blocks inside.');
			await expect(hint).toBeVisible();
			await hint.click();
			await page.keyboard.type('First');
			await expect.poll(() => read(workspace)).toBe(`${toggle('Empty', 'First')}\n`);
		});
	});

	test.describe('drag and drop', () => {
		test('should show the handles again on a page left with the pointer moving', async ({
			page,
			workspace
		}) => {
			await openPage(page, workspace, 'Blocks', 'Said\n');
			await sidebar(page)
				.getByRole('treeitem', { name: 'Welcome' })
				.click({ modifiers: ['Meta'] });
			const blocks = windowTab(page, 'Blocks');
			await expect(windowTab(page, 'Welcome')).toBeVisible();
			// The pointer's last move and the click on the other tab, before the window draws a frame
			await windowTab(page, 'Welcome').evaluate((tab: HTMLElement) => {
				document.dispatchEvent(new MouseEvent('mousemove', { clientX: 1, clientY: 1 }));
				for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
					tab.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true }));
				}
			});
			await expect(blocks).toHaveAttribute('aria-selected', 'false');

			await blocks.click();
			await editor(page).getByText('Said', { exact: true }).hover();
			await expect(handle(page)).toBeVisible();
		});

		test('should drop a block into an open empty toggle [D3]', async ({ page, workspace }) => {
			await openPage(page, workspace, 'Blocks', `${toggle('Empty')}\n\nMove me\n`);
			await toggleButton(page, 'Empty').click();
			const hint = await box(editor(page).getByText('Empty toggle. Click or drop blocks inside.'));
			await dragBlock(page, 'Move me', { x: hint.x + 20, y: hint.y + hint.height / 2 });
			await expect.poll(() => read(workspace)).toBe(`${toggle('Empty', 'Move me')}\n`);
		});

		test('should drop a block right of a closed toggle’s line into the toggle, as its last block [D4]', async ({
			page,
			workspace
		}) => {
			await openPage(page, workspace, 'Blocks', `${toggle('Tog', 'Inside')}\n\nMove me\n`);
			const line = await box(editor(page).getByText('Tog'));
			await dragBlock(page, 'Move me', { x: line.x + 80, y: line.y + line.height * 0.8 });
			await expect.poll(() => read(workspace)).toBe(`${toggle('Tog', 'Inside', 'Move me')}\n`);
		});

		test('should drop a block right of an open toggle’s line as its first block [D2]', async ({
			page,
			workspace
		}) => {
			await openPage(page, workspace, 'Blocks', `${toggle('Tog', 'Inside')}\n\nMove me\n`);
			await toggleButton(page, 'Tog').click();
			const line = await box(editor(page).getByText('Tog'));
			await dragBlock(page, 'Move me', { x: line.x + 80, y: line.y + line.height * 0.8 });
			await expect.poll(() => read(workspace)).toBe(`${toggle('Tog', 'Move me', 'Inside')}\n`);
		});

		test('should drop a block after a toggle, not into it, when the pointer is left of the toggle’s blocks [D6]', async ({
			page,
			workspace
		}) => {
			await openPage(page, workspace, 'Blocks', `Move me\n\n${toggle('Tog', 'Inside')}\n\nEnd\n`);
			await toggleButton(page, 'Tog').click();
			const title = await box(editor(page).getByText('Tog'));
			const inside = await box(editor(page).getByText('Inside'));
			// Left of the toggle's text, at the bottom of its last block
			await dragBlock(page, 'Move me', { x: title.x - 20, y: inside.y + inside.height * 0.9 });
			await expect
				.poll(() => read(workspace))
				.toBe(`${toggle('Tog', 'Inside')}\n\nMove me\n\nEnd\n`);
		});

		test('should show a dragged line with its date and page link, as it reads [D1]', async ({
			page,
			workspace
		}) => {
			await openPage(
				page,
				workspace,
				'Blocks',
				'Dinner with Sam @2026-11-29 about [[Welcome]]\n\nOther\n'
			);
			const chip = editor(page).getByRole('button', { name: /^Date / });
			await expect(chip).toBeVisible();
			const label = (await chip.textContent()) ?? '';
			await editor(page).getByText('Other', { exact: true }).hover();
			await editor(page).getByText('Dinner with Sam').hover();
			const from = await box(handle(page));
			await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
			await page.mouse.down();
			await page.mouse.move(from.x + 40, from.y + 60, { steps: 5 });
			const ghost = page.locator('body > div[aria-hidden].pointer-events-none');
			await expect(ghost).toHaveText(`Dinner with Sam ${label} about Welcome`);
			await page.mouse.up();
		});

		test('should move a block with its nested blocks by dragging [D5]', async ({
			page,
			workspace
		}) => {
			await openPage(page, workspace, 'Blocks', '- One\n  - Nested\n\nEnd\n');
			const end = await box(editor(page).getByText('End'));
			await dragBlock(page, 'One', { x: end.x + 10, y: end.y + end.height * 0.8 });
			await expect.poll(() => read(workspace)).toBe('End\n\n- One\n  - Nested\n');
		});
	});

	test.describe('block selection', () => {
		test('should select the block with Esc and clear it with Esc again [B1]', async ({
			page,
			workspace
		}) => {
			await openPage(page, workspace, 'Blocks', 'One\n\nTwo\n');
			await editor(page).getByText('Two').click();
			await page.keyboard.press('Escape');
			await expect(selectedBlocks(page)).toHaveText(['Two']);
			await page.keyboard.press('Escape');
			await expect(selectedBlocks(page)).toHaveCount(0);
		});

		test('should extend the selection with Shift+arrows [B2]', async ({ page, workspace }) => {
			await openPage(page, workspace, 'Blocks', 'One\n\nTwo\n\nThree\n');
			await editor(page).getByText('One').click();
			await page.keyboard.press('Escape');
			await page.keyboard.press('Shift+ArrowDown');
			await page.keyboard.press('Shift+ArrowDown');
			await expect(selectedBlocks(page)).toHaveText(['One', 'Two', 'Three']);
		});

		test('should extend the selection out of a nested block to its parent’s level [B2]', async ({
			page,
			workspace
		}) => {
			await openPage(page, workspace, 'Blocks', '- One\n  - Nested\n- Two\n');
			await editor(page).getByText('Nested').click();
			await page.keyboard.press('Escape');
			await page.keyboard.press('Shift+ArrowDown');
			await expect(selectedBlocks(page)).toHaveCount(2);
			await expect(selectedBlocks(page).last()).toHaveText('Two');
		});

		test('should select the block’s text with ⌘A, then every block with ⌘A again [B3]', async ({
			page,
			workspace
		}) => {
			await openPage(page, workspace, 'Blocks', 'One line\n\nTwo\n');
			await editor(page).getByText('One line').click();
			await page.keyboard.press('Meta+a');
			expect(await page.evaluate(() => window.getSelection()?.toString())).toBe('One line');
			await page.keyboard.press('Meta+a');
			await expect(selectedBlocks(page)).toHaveCount(2);
		});

		test('should move the selected block with its nested blocks with ⌘⇧↓ [B5]', async ({
			page,
			workspace
		}) => {
			await openPage(page, workspace, 'Blocks', `${toggle('Tog', 'Inside')}\n\nAfter\n`);
			await editor(page).getByText('Tog').click();
			await page.keyboard.press('Escape');
			await page.keyboard.press('Meta+Shift+ArrowDown');
			await expect.poll(() => read(workspace)).toBe(`After\n\n${toggle('Tog', 'Inside')}\n`);
		});

		test('should duplicate the selected block with ⌘D [B5]', async ({ page, workspace }) => {
			await openPage(page, workspace, 'Blocks', 'One\n\nTwo\n');
			await editor(page).getByText('One').click();
			await page.keyboard.press('Escape');
			await page.keyboard.press('Meta+d');
			await expect.poll(() => read(workspace)).toBe('One\n\nOne\n\nTwo\n');
		});

		test('should open the block menu with ⌘/ and by right-clicking selected blocks, left of the handle [B6]', async ({
			page,
			workspace
		}) => {
			await openPage(page, workspace, 'Blocks', 'One\n\nTwo\n\nThree\n');
			await caretAtEnd(page, 'One');
			await page.keyboard.press('Escape');
			await page.keyboard.press('Shift+ArrowDown');
			await page.keyboard.press('Meta+/');
			const menu = page.getByRole('dialog', { name: 'Block actions' });
			await expect(menu.getByRole('option', { name: 'Delete' })).toBeVisible();
			await expect
				.poll(async () => {
					const popup = await box(menu);
					return (
						popup.x + popup.width - (await box(editor(page).getByText('One', { exact: true }))).x
					);
				})
				.toBeLessThanOrEqual(0);
			await page.keyboard.press('Escape');
			await expect(menu).toBeHidden();
			await expect(selectedBlocks(page)).toHaveCount(2);

			// Right-click keeps them selected and acts on both
			await editor(page).getByText('Two', { exact: true }).click({ button: 'right' });
			await menu.getByRole('option', { name: 'Delete' }).click();
			await expect.poll(() => read(workspace)).toBe('Three\n');
		});

		test('should offer Edit icon in a callout’s block menu, opening its emoji picker [B6]', async ({
			page,
			workspace
		}) => {
			await openPage(page, workspace, 'Blocks', '> [!note] Remember\n');
			await caretAtEnd(page, 'Remember');
			await page.keyboard.press('Escape');
			await page.keyboard.press('Meta+/');
			await page
				.getByRole('dialog', { name: 'Block actions' })
				.getByRole('option', { name: 'Edit icon' })
				.click();
			await expect(page.getByRole('searchbox', { name: 'Filter emoji' })).toBeVisible();
		});

		test('should keep the blocks selected through ⌘Z, so the next key acts on all of them [B5]', async ({
			page,
			workspace
		}) => {
			await openPage(page, workspace, 'Blocks', 'One\n\nTwo\n\nThree\n');
			await caretAtEnd(page, 'Two');
			await page.keyboard.press('Escape');
			await page.keyboard.press('Shift+ArrowDown');
			await page.keyboard.press('Meta+Shift+ArrowUp');
			await expect.poll(() => read(workspace)).toBe('Two\n\nThree\n\nOne\n');
			await page.keyboard.press('Meta+z');
			await expect.poll(() => read(workspace)).toBe('One\n\nTwo\n\nThree\n');
			await expect(selectedBlocks(page)).toHaveCount(2);
			await page.keyboard.press('Meta+d');
			await expect.poll(() => read(workspace)).toBe('One\n\nTwo\n\nThree\n\nTwo\n\nThree\n');
		});

		test('should select blocks with a rectangle dragged from the margin, and delete them together [B4] @smoke', async ({
			page,
			workspace
		}) => {
			await openPage(page, workspace, 'Blocks', 'One\n\nTwo\n\nThree\n');
			const [one, two, text] = await Promise.all([
				box(editor(page).getByText('One', { exact: true })),
				box(editor(page).getByText('Two', { exact: true })),
				box(editor(page))
			]);
			await page.mouse.move(text.x - 70, one.y + one.height / 2);
			await page.mouse.down();
			await page.mouse.move(text.x + 60, two.y + two.height / 2, { steps: 8 });
			await page.mouse.up();
			await expect(selectedBlocks(page)).toHaveCount(2);
			await page.keyboard.press('Backspace');
			await expect.poll(() => read(workspace)).toBe('Three\n');
		});

		test('should select exactly the blocks a rectangle touches across columns, dragged either way, as Notion does [B4]', async ({
			page,
			workspace
		}) => {
			const view = '```kioku.view@1\ndatabase: reading-list\n```';
			await openPage(
				page,
				workspace,
				'Columns',
				`Top\n\n::::columns\n:::column\nLeft one\n\nLeft two\n:::\n\n:::column\nRight one\n\n${view}\n:::\n::::\n\nBottom\n`
			);
			const table = page.getByRole('region', { name: 'Reading list · All books' });
			await expect(table.getByText('Piranesi')).toBeVisible();
			const [text, leftOne, rightOne, shown] = await Promise.all([
				box(editor(page)),
				box(editor(page).getByText('Left one', { exact: true })),
				box(editor(page).getByText('Right one', { exact: true })),
				box(table)
			]);
			type TPoint = { x: number; y: number };
			const drag = async (from: TPoint, to: TPoint): Promise<void> => {
				await page.mouse.move(from.x, from.y);
				await page.mouse.down();
				await page.mouse.move(to.x, to.y, { steps: 8 });
				await page.mouse.up();
			};
			// Matches Notion: from the right margin leftward, over the right column only, it takes the right column's
			// blocks it crosses, its database too, never the left column's beside them
			await drag(
				{ x: text.x + text.width + 40, y: rightOne.y + rightOne.height / 2 },
				{ x: rightOne.x + 20, y: shown.y + shown.height / 2 }
			);
			await expect(selectedBlocks(page)).toHaveCount(2);
			await expect(selectedBlocks(page).filter({ hasText: 'Right one' })).toHaveCount(1);
			await expect(selectedBlocks(page).filter({ has: table })).toHaveCount(1);
			// Escape climbs to the row of columns holding them, then clears at the page's top level
			await page.keyboard.press('Escape');
			await expect(selectedBlocks(page)).toHaveCount(1);
			await page.keyboard.press('Escape');
			await expect(selectedBlocks(page)).toHaveCount(0);

			// Starting in the column's padding above its first line, it takes the line's block, never the column
			await drag(
				{ x: text.x + text.width + 40, y: rightOne.y - 10 },
				{ x: rightOne.x + 20, y: rightOne.y + rightOne.height / 2 }
			);
			await expect(selectedBlocks(page)).toHaveCount(1);
			await expect(selectedBlocks(page).filter({ hasText: 'Right one' })).toHaveCount(1);
			await expect(selectedBlocks(page).filter({ has: table })).toHaveCount(0);
			await page.keyboard.press('Escape');
			await page.keyboard.press('Escape');
			await expect(selectedBlocks(page)).toHaveCount(0);

			// From the left margin rightward across both columns, the first line of each
			await drag(
				{ x: text.x - 70, y: leftOne.y + leftOne.height / 2 },
				{ x: rightOne.x + 20, y: rightOne.y + rightOne.height / 2 + 2 }
			);
			await expect(selectedBlocks(page)).toHaveCount(2);
			for (const line of ['Left one', 'Right one']) {
				await expect(selectedBlocks(page).filter({ hasText: line })).toHaveCount(1);
			}
		});

		test('should extend the selection with Shift+click and turn every block into a list [B4]', async ({
			page,
			workspace
		}) => {
			await openPage(page, workspace, 'Blocks', 'One\n\nTwo\n\nThree\n');
			await caretAtEnd(page, 'One');
			await page.keyboard.press('Escape');
			await editor(page)
				.getByText('Three', { exact: true })
				.click({ modifiers: ['Shift'] });
			await expect(selectedBlocks(page)).toHaveCount(3);
			await page.keyboard.press('Meta+Alt+5');
			await expect.poll(() => read(workspace)).toBe('- One\n\n- Two\n\n- Three\n');
		});

		test('should take a block out of the selection with ⌘⇧click, and delete the rest together [B4]', async ({
			page,
			workspace
		}) => {
			await openPage(page, workspace, 'Blocks', 'One\n\nTwo\n\nThree\n\nFour\n');
			await caretAtEnd(page, 'One');
			await page.keyboard.press('Escape');
			await editor(page)
				.getByText('Three', { exact: true })
				.click({ modifiers: ['Shift'] });
			await expect(selectedBlocks(page)).toHaveCount(3);
			await editor(page)
				.getByText('Two', { exact: true })
				.click({ modifiers: ['Meta', 'Shift'] });
			await expect(selectedBlocks(page)).toHaveCount(2);
			await editor(page)
				.getByText('Four', { exact: true })
				.click({ modifiers: ['Meta', 'Shift'] });
			await expect(selectedBlocks(page)).toHaveCount(3);
			await page.keyboard.press('Backspace');
			await expect.poll(() => read(workspace)).toBe('Two\n');
		});

		test('should draw the drop line across the column a block lands in, not the whole row [D1]', async ({
			page,
			workspace
		}) => {
			await openPage(
				page,
				workspace,
				'Blocks',
				'::::columns\n:::column\nLeft column text\n:::\n\n:::column\nRight column text\n:::\n::::\n\nLast paragraph.\n'
			);
			const left = await box(editor(page).getByText('Left column text'));
			const column = await box(editor(page).locator('[data-kind="column"]').first());
			await editor(page).getByText('Last paragraph.', { exact: true }).hover();
			const from = await box(handle(page));
			await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
			await page.mouse.down();
			await page.mouse.move(left.x + 20, left.y + left.height - 2, { steps: 10 });
			await expect
				.poll(async () => {
					const line = await box(page.locator('[data-drop-line]'));
					return line.x + line.width - (column.x + column.width);
				})
				.toBeLessThanOrEqual(1);
			await page.mouse.up();
			await expect
				.poll(() => read(workspace))
				.toBe(
					'::::columns\n:::column\nLeft column text\n\nLast paragraph.\n:::\n\n:::column\nRight column text\n:::\n::::\n'
				);
		});

		test('should duplicate a block dragged with Option held [D8]', async ({ page, workspace }) => {
			await openPage(page, workspace, 'Blocks', 'One\n\nTwo\n');
			const two = await box(editor(page).getByText('Two', { exact: true }));
			await page.keyboard.down('Alt');
			await dragBlock(page, 'One', { x: two.x + 20, y: two.y + two.height - 2 });
			await page.keyboard.up('Alt');
			await expect.poll(() => read(workspace)).toBe('One\n\nTwo\n\nOne\n');
		});
	});

	test.describe('clicks around the text', () => {
		test('should start an empty line on a click below the last block, as Notion does [C1]', async ({
			page,
			workspace
		}) => {
			await openPage(page, workspace, 'Blocks', 'Last paragraph.\n');
			const last = await box(editor(page).getByText('Last paragraph.'));
			await page.mouse.click(last.x + 40, last.y + last.height + 120);
			await page.keyboard.type('typed below');
			await expect.poll(() => read(workspace)).toBe('Last paragraph.\n\ntyped below\n');
		});

		test('should reuse an empty last line on a second click below, writing nothing until typing [C1]', async ({
			page,
			workspace
		}) => {
			await openPage(page, workspace, 'Blocks', 'Last paragraph.\n');
			const last = await box(editor(page).getByText('Last paragraph.'));
			await page.mouse.click(last.x + 40, last.y + last.height + 120);
			await page.mouse.click(last.x + 300, last.y + last.height + 200);
			await expect(editor(page).locator('.kk-block')).toHaveCount(2);
			await settled(page);
			expect(await read(workspace)).toBe('Last paragraph.\n');
			await page.keyboard.type('once');
			await expect.poll(() => read(workspace)).toBe('Last paragraph.\n\nonce\n');
		});

		test('should start a line below a database view at the page’s end on a click below it [C1]', async ({
			page,
			workspace
		}) => {
			const view = '```kioku.view@1\ndatabase: reading-list\n```\n';
			await openPage(page, workspace, 'Blocks', `Intro\n\n${view}`);
			const embed = editor(page).locator('.kioku-view-block');
			await expect(embed.getByRole('grid')).toBeVisible();
			const shown = await box(embed);
			await page.mouse.click(shown.x + 40, shown.y + shown.height + 60);
			await page.keyboard.type('After the view');
			await expect.poll(() => read(workspace)).toBe(`Intro\n\n${view}\nAfter the view\n`);
		});

		test('should put the caret at a line’s end on a click right of it, and at its start left of it [C2]', async ({
			page,
			workspace
		}) => {
			await openPage(page, workspace, 'Blocks', 'Short line\n\nSecond\n');
			const text = await box(editor(page));
			const line = await box(editor(page).getByText('Short line'));
			await page.mouse.click(text.x + text.width + 80, line.y + line.height / 2);
			await page.keyboard.type('!');
			await expect.poll(() => read(workspace)).toBe('Short line!\n\nSecond\n');
			const second = await box(editor(page).getByText('Second'));
			await page.mouse.click(text.x - 70, second.y + second.height / 2);
			await page.keyboard.type('The ');
			await expect.poll(() => read(workspace)).toBe('Short line!\n\nThe Second\n');
		});
	});

	test.describe('page links and placeholders', () => {
		test('should center a page link’s icon on its text, in a link row and in text [P1] @visual', async ({
			page,
			workspace
		}) => {
			await workspace.write('Target.md', '---\nicon: 🌱\n---\nBody\n');
			await openPage(page, workspace, 'Blocks', '[[Target]]\n\nText with [[Target]] inside\n');
			const links = editor(page).getByRole('link', { name: 'Target' });
			await expect(links).toHaveCount(2);
			for (const link of await links.all()) {
				const { icon, text } = await link.evaluate((element) => {
					const label = element.lastElementChild ?? element;
					const range = document.createRange();
					range.selectNodeContents(label);
					const iconBox = element.firstElementChild?.getBoundingClientRect();
					const textBox = range.getBoundingClientRect();
					return {
						icon: iconBox != null ? iconBox.top + iconBox.height / 2 : 0,
						text: textBox.top + textBox.height / 2
					};
				});
				expect(Math.abs(icon - text)).toBeLessThanOrEqual(1);
			}
		});

		test('should say "Press / to insert blocks" on the focused empty line, and name an empty block by its kind [PH1] [PH2]', async ({
			page,
			workspace
		}) => {
			// An empty page's first line, reached from the title, as on a new page in Notion
			await openPage(page, workspace, 'Blocks', '');
			const title = page.getByRole('textbox', { name: 'Page title' });
			await title.click();
			await page.keyboard.press('End');
			await page.keyboard.press('Enter');
			await expect(editor(page)).toBeFocused();
			await expect.poll(() => placeholderAtCaret(page)).toBe('Press / to insert blocks');
			await page.keyboard.type('Start');
			await page.keyboard.press('Enter');
			await expect.poll(() => placeholderAtCaret(page)).toBe('Press / to insert blocks');

			// Each on a line of its own, typed at the end of the page
			const blocks: [string, string][] = [
				['# ', 'Heading 1'],
				['- ', 'List'],
				['[ ] ', 'To-do'],
				['/toggle', 'Toggle'],
				// An empty callout's line says what to do, as Notion's does
				['/callout', 'Press / to insert blocks']
			];
			for (const [keys, expected] of blocks) {
				await page.keyboard.type(keys);
				// A / menu entry runs on Enter
				if (keys.startsWith('/')) {
					await page.keyboard.press('Enter');
				}
				await expect.poll(() => placeholderAtCaret(page), keys).toBe(expected);
				await page.keyboard.type('Done');
				await page.keyboard.press('Enter');
				await page.keyboard.press('Enter');
			}

			// Of several empty items, a bullet's, a number's or a to-do's, only the one with the caret says its name, as
			// in Notion's dailies
			for (const keys of ['- ', '1. ', '[ ] ']) {
				const name = keys === '[ ] ' ? 'To-do' : 'List';
				// Two items, the first emptied with the caret in it
				await page.keyboard.type(`${keys}a`);
				await page.keyboard.press('Enter');
				await page.keyboard.press('ArrowUp');
				await page.keyboard.press('End');
				await page.keyboard.press('Backspace');
				await expect.poll(() => placeholderAtCaret(page), keys).toBe(name);
				await expect.poll(() => shownPlaceholders(page), keys).toEqual([name]);
				// Enter on the second, still empty, ends the list
				await page.keyboard.press('ArrowDown');
				await page.keyboard.press('Enter');
			}
		});
	});
});

// MARK: - Helpers

function read(workspace: TWorkspace): Promise<string> {
	return workspace.read('Blocks.md');
}

/** Puts the caret at the end of the block reading `text` */
function caretAtEnd(page: Page, text: string): Promise<void> {
	return caretIn(page, text, 'end');
}

/** Clicks the block reading `text` at its left or right edge, which puts the caret before or after its text */
async function caretIn(page: Page, text: string, edge: 'start' | 'end'): Promise<void> {
	const line = editor(page).getByText(text, { exact: true });
	const { width, height } = await box(line);
	await line.click({ position: { x: edge === 'start' ? 1 : width - 1, y: height / 2 } });
}

/** The toggle whose first line reads `text`, by its triangle */
function toggleButton(page: Page, text: string): Locator {
	return editor(page)
		.locator('.kioku-toggle')
		.filter({ hasText: text })
		.first()
		.getByRole('button', { name: /(Open|Close) toggle/ });
}

function handle(page: Page): Locator {
	return page.getByRole('button', { name: 'Drag to move, click for block actions' });
}

/** Drags the block reading `text` by its handle to a point on the page */
async function dragBlock(page: Page, text: string, to: { x: number; y: number }): Promise<void> {
	await editor(page).getByText(text, { exact: true }).hover();
	const from = await box(handle(page));
	await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
	await page.mouse.down();
	await page.mouse.move(to.x, to.y, { steps: 10 });
	await page.mouse.up();
}

/** Blocks in Notion's blue block selection */
function selectedBlocks(page: Page): Locator {
	return editor(page).locator('.kioku-block-selected');
}

/** The placeholder the block with the caret shows, from its `data-placeholder` or its `::before` */
/** The placeholders the page's empty lines show, in order */
function shownPlaceholders(page: Page): Promise<string[]> {
	return editor(page)
		.locator('[data-placeholder]')
		.evaluateAll((lines) =>
			lines
				.map((line) => getComputedStyle(line, '::before').content)
				.filter((content) => content !== 'none' && content !== 'normal')
				.map((content) => content.replace(/^"|"$/g, ''))
		);
}

function placeholderAtCaret(page: Page): Promise<string | null> {
	return page.evaluate(() => {
		const node = window.getSelection()?.anchorNode;
		let element = node instanceof Element ? node : (node?.parentElement ?? null);
		while (element != null && !element.matches('[contenteditable="true"]')) {
			const placeholder = element.getAttribute('data-placeholder');
			if (placeholder != null) {
				return placeholder;
			}
			const before = getComputedStyle(element, '::before').content;
			if (before !== 'none' && before !== 'normal' && before !== '""') {
				return before.replace(/^"|"$/g, '');
			}
			element = element.parentElement;
		}
		return null;
	});
}
