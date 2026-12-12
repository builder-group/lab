import fs from 'node:fs/promises';
import path from 'node:path';
import type { Locator, Page } from '@playwright/test';
import {
	block,
	box,
	clickOnHover,
	editor,
	expect,
	openPage,
	png,
	sidebar,
	test,
	type TWorkspace
} from '../test';

/*
 * Notion's controls on blocks: an image's side handles, toolbar, caption, alignment and menu rows, the empty media
 * bar with its Upload and Link tabs, an equation's popover, the code block's hover toolbar, and columns.
 */

const IMAGE_PAGE = 'Before\n\n![Photo](Content/photo.png)\n\nAfter\n';

async function openImage(page: Page, workspace: TWorkspace, text = IMAGE_PAGE): Promise<Locator> {
	await fs.mkdir(path.join(workspace.root, 'Content'), { recursive: true });
	await fs.writeFile(path.join(workspace.root, 'Content/photo.png'), png(400, 200));
	await openPage(page, workspace, 'Content', text);
	const image = block(page, 'image');
	await expect
		.poll(() => image.locator('img').evaluate((img: HTMLImageElement) => img.naturalWidth))
		.toBe(400);
	return image;
}

test.describe('image controls', () => {
	test('should resize a centered image from both sides and align it', async ({
		page,
		workspace
	}) => {
		const image = await openImage(page, workspace);
		const img = image.locator('img');
		// At rest, the image shows at its own width
		const own = await img.evaluate((element: HTMLImageElement) => element.naturalWidth);
		await expect.poll(async () => (await box(img)).width).toBe(own);
		await img.hover();
		// A centered image grows and shrinks on both sides, so dragging one edge 50px takes 100px off
		const handle = image.getByRole('separator', { name: 'Resize from the right' });
		await expect(handle).toHaveCSS('opacity', '1');
		const from = await box(handle);
		await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
		await page.mouse.down();
		await page.mouse.move(from.x + from.width / 2 - 50, from.y + from.height / 2, { steps: 5 });
		await page.mouse.up();
		await expect
			.poll(() => workspace.read('Content.md'))
			.toBe('Before\n\n![Photo](Content/photo.png) {width=300}\n\nAfter\n');
		const center = (b: { x: number; width: number }): number => b.x + b.width / 2;
		const column = await box(image);
		await expect
			.poll(async () => Math.abs(center(await box(img)) - center(await box(image))))
			.toBeLessThan(2);

		// Align left from the toolbar writes the attribute; center is the default and writes none
		await clickOnHover(img, image.getByRole('button', { name: 'Align' }));
		await page.getByRole('button', { name: 'Align left' }).click();
		await expect
			.poll(() => workspace.read('Content.md'))
			.toBe('Before\n\n![Photo](Content/photo.png) {align=left width=300}\n\nAfter\n');
		await expect.poll(async () => (await box(img)).x - column.x).toBeLessThan(2);
		await page.getByRole('button', { name: 'Align center' }).click();
		await expect
			.poll(() => workspace.read('Content.md'))
			.toBe('Before\n\n![Photo](Content/photo.png) {width=300}\n\nAfter\n');
	});

	test('should add, edit and remove a caption in place, kept as the image’s title', async ({
		page,
		workspace
	}) => {
		const image = await openImage(page, workspace);
		await clickOnHover(image.locator('img'), image.getByRole('button', { name: 'Caption' }));
		const caption = image.getByRole('textbox', { name: 'Caption' });
		await expect(caption).toBeFocused();
		await expect(caption).toHaveAttribute('data-placeholder', 'Write a caption…');
		await page.keyboard.type('From the "hill"');
		await page.keyboard.press('Enter');
		await expect
			.poll(() => workspace.read('Content.md'))
			.toBe('Before\n\n![Photo](Content/photo.png "From the \\"hill\\"")\n\nAfter\n');

		// It reads back from the file
		await page.reload();
		await sidebar(page).getByRole('treeitem', { name: 'Content' }).click();
		await expect(block(page, 'image').getByRole('textbox', { name: 'Caption' })).toHaveText(
			'From the "hill"'
		);

		// A click on the image selects it, and ⌘⌥M goes to its caption; emptied, it goes away on leaving
		await block(page, 'image').locator('img').click();
		await expect(block(page, 'image')).toHaveClass(/kioku-block-selected/);
		await page.keyboard.press('Meta+Alt+m');
		const again = block(page, 'image').getByRole('textbox', { name: 'Caption' });
		await expect(again).toBeFocused();
		await page.keyboard.press('Meta+a');
		await page.keyboard.press('Backspace');
		await editor(page).getByText('After').click();
		await expect.poll(() => workspace.read('Content.md')).toBe(IMAGE_PAGE);
		await expect(again).toHaveCount(0);
	});

	test('should offer the image’s own rows in its block menu from the toolbar', async ({
		page,
		workspace
	}) => {
		const image = await openImage(page, workspace);
		await clickOnHover(image.locator('img'), image.getByRole('button', { name: 'More actions' }));
		const menu = page.getByRole('listbox', { name: 'Block actions' });
		for (const row of ['Replace', 'Copy image', 'Reveal in Finder', 'Caption', 'Full screen']) {
			await expect(menu.getByRole('option', { name: row, exact: true })).toBeVisible();
		}
		await expect(menu.getByRole('option', { name: 'Turn into' })).toHaveCount(0);
		// Align is the toolbar's, as Notion's, so the menu doesn't offer it again
		await expect(menu.getByRole('option', { name: 'Align', exact: true })).toHaveCount(0);
		await menu.getByRole('option', { name: 'Full screen', exact: true }).click();
		await expect(page.getByRole('dialog', { name: 'Photo' })).toBeVisible();
	});
});

test.describe('empty media', () => {
	test('should upload an image beside the page from the empty bar', async ({ page, workspace }) => {
		await openPage(page, workspace, 'Content', 'Before\n\n![]()\n\nAfter\n');
		const bar = block(page, 'image').getByRole('button', { name: 'Add an image' });
		await expect(bar).toBeVisible();
		await bar.click();
		const popover = page.getByRole('dialog', { name: 'Add an image' });
		await expect(popover.getByRole('tab', { name: 'Upload' })).toHaveAttribute(
			'aria-selected',
			'true'
		);
		const chooser = page.waitForEvent('filechooser');
		await popover.getByRole('button', { name: 'Upload file' }).click();
		await (
			await chooser
		).setFiles({ name: 'sunset.png', mimeType: 'image/png', buffer: png(40, 20) });
		await expect
			.poll(() => workspace.read('Content.md'))
			.toBe('Before\n\n![](Content/sunset.png)\n\nAfter\n');
		expect((await fs.stat(path.join(workspace.root, 'Content/sunset.png'))).size).toBeGreaterThan(
			0
		);
		await expect
			.poll(() =>
				block(page, 'image')
					.locator('img')
					.evaluate((img: HTMLImageElement) => img.naturalWidth)
			)
			.toBe(40);
	});

	test('should open the popover at once for an image from the / menu', async ({
		page,
		workspace
	}) => {
		await openPage(page, workspace, 'Content', 'Before\n');
		await editor(page).getByText('Before').click();
		await page.keyboard.press('End');
		await page.keyboard.press('Enter');
		await page.keyboard.type('/image');
		await page.keyboard.press('Enter');
		const popover = page.getByRole('dialog', { name: 'Add an image' });
		await expect(popover).toBeVisible();
		await popover.getByRole('tab', { name: 'Link' }).click();
		await popover.getByPlaceholder('Paste the image link…').fill('https://example.com/a.png');
		await popover.getByRole('button', { name: 'Embed image' }).click();
		await expect
			.poll(() => workspace.read('Content.md'))
			.toBe('Before\n\n![](https://example.com/a.png)\n');
	});

	test('should embed an image from a link', async ({ page, workspace }) => {
		await openPage(page, workspace, 'Content', 'Before\n\n![]()\n\nAfter\n');
		await block(page, 'image').getByRole('button', { name: 'Add an image' }).click();
		const popover = page.getByRole('dialog', { name: 'Add an image' });
		await popover.getByRole('tab', { name: 'Link' }).click();
		await popover.getByPlaceholder('Paste the image link…').fill('Content/photo.png');
		await page.keyboard.press('Enter');
		await expect
			.poll(() => workspace.read('Content.md'))
			.toBe('Before\n\n![](Content/photo.png)\n\nAfter\n');
		await expect(popover).toBeHidden();
	});
});

test.describe('file', () => {
	test('should show a linked file as a row and upload one from the empty bar', async ({
		page,
		workspace
	}) => {
		const original =
			'[Report 2026.pdf](Content/Report%202026.pdf)\n\n[]()\n\n[Web](https://example.com/a.pdf)\n';
		await openPage(page, workspace, 'Content', original);
		const files = block(page, 'file');
		// A link to the web stays a link in text
		await expect(files).toHaveCount(2);
		await expect(files.first().getByRole('button', { name: 'Report 2026.pdf' })).toBeVisible();
		await files.nth(1).getByRole('button', { name: 'Upload or embed a file' }).click();
		const chooser = page.waitForEvent('filechooser');
		await page.getByRole('dialog').getByRole('button', { name: 'Choose a file' }).click();
		await (
			await chooser
		).setFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('notes') });
		await expect
			.poll(() => workspace.read('Content.md'))
			.toBe(original.replace('[]()', '[notes.txt](Content/notes.txt)'));
		await expect(files.nth(1).getByRole('button', { name: 'notes.txt' })).toBeVisible();
	});

	test('should make a PDF block for a dropped PDF and an image block for a dropped image', async ({
		page,
		workspace
	}) => {
		await openPage(page, workspace, 'Content', 'Before\n\nAfter\n');
		const after = await box(editor(page).getByText('After'));
		// As from Finder: the files are saved beside the page, and each spec's `files.accept` picks its block
		await editor(page).evaluate(
			(element, { x, y, image }) => {
				const data = new DataTransfer();
				data.items.add(new File(['%PDF-1.4'], 'report.pdf', { type: 'application/pdf' }));
				data.items.add(new File([Uint8Array.from(image)], 'sunset.png', { type: 'image/png' }));
				element.dispatchEvent(
					new DragEvent('drop', {
						dataTransfer: data,
						clientX: x,
						clientY: y,
						bubbles: true,
						cancelable: true
					})
				);
			},
			// The lower half of the line, so they land below it
			{ x: after.x + after.width / 2, y: after.y + after.height * 0.8, image: [...png(40, 20)] }
		);
		await expect
			.poll(() => workspace.read('Content.md'))
			.toBe('Before\n\nAfter\n\n![report.pdf](Content/report.pdf)\n\n![](Content/sunset.png)\n');
		await expect(block(page, 'pdf').locator('iframe')).toHaveAttribute('title', 'report.pdf');
		expect(await fs.readFile(path.join(workspace.root, 'Content/report.pdf'), 'utf8')).toBe(
			'%PDF-1.4'
		);
	});
});

test.describe('equation popover', () => {
	test('should edit an equation in a popover under it, Enter being Done', async ({
		page,
		workspace
	}) => {
		const original = 'Before\n\n$$\nx^2\n$$\n\nAfter\n';
		await openPage(page, workspace, 'Content', original);
		const equation = block(page, 'math');
		const source = equation.locator('pre.kioku-source-code');
		await expect(equation.locator('.katex-display')).toBeVisible();
		await expect(source).toBeHidden();

		// ↓ selects it on the way past, and Enter opens its TeX, selected whole
		await editor(page).getByText('Before').click();
		await page.keyboard.press('End');
		await page.keyboard.press('ArrowDown');
		await expect(equation).toHaveClass(/kioku-block-selected/);
		await page.keyboard.press('Enter');
		await expect(source).toBeVisible();
		await expect(equation.getByRole('button', { name: 'Done ↵' })).toBeVisible();
		// The rendered equation stays above the popover and follows the typing
		await expect
			.poll(async () => {
				const rendered = await box(equation.locator('.katex-display'));
				return (await box(source)).y - (rendered.y + rendered.height - 4);
			})
			.toBeGreaterThan(0);
		await page.keyboard.press('ArrowRight');
		await page.keyboard.press('Shift+Enter');
		await page.keyboard.type('+ 1');
		await expect(equation.locator('.katex-display')).toContainText('1');
		await page.keyboard.press('Enter');
		await expect(source).toBeHidden();
		await expect(equation).toHaveClass(/kioku-block-selected/);
		await expect.poll(() => workspace.read('Content.md')).toBe(original.replace('x^2', 'x^2\n+ 1'));
	});

	test('should show an equation first on a page as rendered when the page opens or takes the focus, its TeX closed', async ({
		page,
		workspace
	}) => {
		await openPage(page, workspace, 'Content', '$$\nx^2\n$$\n\nAfter\n');
		const equation = block(page, 'math');
		const source = equation.locator('pre.kioku-source-code');
		await expect(equation.locator('.katex-display')).toBeVisible();
		await expect(source).toBeHidden();

		// The page taking the focus, such as on coming back from another mode, isn't the person placing the caret
		await editor(page).focus();
		await expect(editor(page)).toBeFocused();
		await expect(source).toBeHidden();
	});

	test('should show an empty equation as the bar that opens its popover', async ({
		page,
		workspace
	}) => {
		await openPage(page, workspace, 'Content', 'Before\n\n$$\n$$\n\nAfter\n');
		const equation = block(page, 'math');
		await equation.getByRole('button', { name: 'Add a TeX equation' }).click();
		await expect(equation.locator('pre.kioku-source-code')).toBeVisible();
		await page.keyboard.type('a+b');
		await equation.getByRole('button', { name: 'Done ↵' }).click();
		await expect(equation.locator('.katex-display')).toBeVisible();
		await expect.poll(() => workspace.read('Content.md')).toBe('Before\n\n$$\na+b\n$$\n\nAfter\n');
	});
});

test.describe('code toolbar', () => {
	test('should show the code block’s tools only while it is hovered', async ({
		page,
		workspace
	}) => {
		await openPage(page, workspace, 'Content', 'Before\n\n```python\nprint(1)\n```\n');
		const code = block(page, 'code');
		const toolbar = code.getByRole('toolbar', { name: 'Block tools' });
		await page.mouse.move(1, 1);
		await expect(toolbar).toHaveCSS('opacity', '0');
		// The card's even padding holds the tools above the first line, so they never cover code, as Notion's
		await expect
			.poll(async () => {
				const tools = await box(toolbar);
				const text = await box(code.locator('code'));
				const card = await box(code);
				return [
					text.y >= tools.y + tools.height,
					Math.round(text.y - card.y) === Math.round(card.y + card.height - text.y - text.height)
				];
			})
			.toEqual([true, true]);
		await code.locator('code').hover();
		await expect(toolbar).toHaveCSS('opacity', '1');
		const language = toolbar.getByRole('combobox', { name: 'Language' });
		await expect(language).toHaveText('Python');

		// The picker opened by the pointer and closed with Escape leaves no ring, and the tools go with the pointer
		await language.click();
		await expect(page.getByPlaceholder('Search languages…')).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(page.getByPlaceholder('Search languages…')).toBeHidden();
		await expect(language).not.toBeFocused();
		await page.mouse.move(1, 1);
		await expect(toolbar).toHaveCSS('opacity', '0');
		await code.locator('code').hover();
		await expect(toolbar.getByRole('button', { name: 'Copy code' })).toBeVisible();
		await toolbar.getByRole('button', { name: 'More actions' }).click();
		await expect(
			page
				.getByRole('listbox', { name: 'Block actions' })
				.getByRole('option', { name: 'Copy code' })
		).toBeVisible();
	});

	test('should be one Tab stop whose arrows move among its tools, and leave the caret where it was on a click', async ({
		page,
		workspace
	}) => {
		await openPage(page, workspace, 'Content', 'Before\n\n```python\nprint(1)\n```\n');
		const code = block(page, 'code');
		const toolbar = code.getByRole('toolbar', { name: 'Block tools' });
		const language = toolbar.getByRole('combobox', { name: 'Language' });
		const copy = toolbar.getByRole('button', { name: 'Copy code' });
		const more = toolbar.getByRole('button', { name: 'More actions' });

		// A click on a tool leaves the caret in the code
		await code.locator('code').click();
		await copy.click();
		await expect(editor(page)).toBeFocused();

		// One of its tools takes Tab, and ← and → move among them, round from the last to the first
		await expect(toolbar.locator('[tabindex="0"]')).toHaveCount(1);
		await language.focus();
		await page.keyboard.press('ArrowRight');
		await expect(copy).toBeFocused();
		await page.keyboard.press('ArrowRight');
		await expect(more).toBeFocused();
		await page.keyboard.press('ArrowRight');
		await expect(language).toBeFocused();
		await page.keyboard.press('ArrowLeft');
		await expect(more).toBeFocused();
		await expect(more).toHaveAttribute('tabindex', '0');
		await expect(toolbar.locator('[tabindex="0"]')).toHaveCount(1);
	});
});

test.describe('columns', () => {
	const COLUMNS = '::::columns\n:::column\nLeft\n:::\n\n:::column\nRight\n:::\n::::\n\nAfter\n';

	test('should show columns side by side and keep their Markdown', async ({ page, workspace }) => {
		await openPage(page, workspace, 'Content', COLUMNS);
		await expect
			.poll(async () => {
				const left = await box(editor(page).getByText('Left', { exact: true }));
				const right = await box(editor(page).getByText('Right', { exact: true }));
				return [right.x > left.x + 200, Math.abs(right.y - left.y) < 4];
			})
			.toEqual([true, true]);

		await editor(page).getByText('Left', { exact: true }).click();
		await page.keyboard.press('End');
		await page.keyboard.type(' side');
		await expect
			.poll(() => workspace.read('Content.md'))
			.toBe(COLUMNS.replace('Left', 'Left side'));
	});

	test('should add two columns from the / menu', async ({ page, workspace }) => {
		await openPage(page, workspace, 'Content', 'Before\n');
		await editor(page).getByText('Before').click();
		await page.keyboard.press('End');
		await page.keyboard.press('Enter');
		await page.keyboard.type('/2 col');
		await page.keyboard.press('Enter');
		await page.keyboard.type('Left');
		await expect
			.poll(() => workspace.read('Content.md'))
			.toBe('Before\n\n::::columns\n:::column\n\nLeft\n\n:::\n\n:::column\n:::\n::::\n');
		// Read back, the empty column offers a line to write in
		await page.reload();
		await sidebar(page).getByRole('treeitem', { name: 'Content' }).click();
		await editor(page).getByText('Empty column').click();
		await page.keyboard.type('Right');
		await expect
			.poll(() => workspace.read('Content.md'))
			.toBe('Before\n\n::::columns\n:::column\n\nLeft\n\n:::\n\n:::column\n\nRight\n\n:::\n::::\n');
	});

	test('should resize two columns by the bar between them', async ({ page, workspace }) => {
		await openPage(page, workspace, 'Content', COLUMNS);
		const bar = editor(page).getByRole('separator', { name: 'Resize columns' });
		// The whole gap resizes, below the gutter of the right column's first line, as in Notion
		const from = await box(bar);
		const at = { x: from.x + from.width / 2, y: from.y + from.height - 6 };
		await page.mouse.move(at.x, at.y);
		await expect(bar).toHaveCSS('opacity', '1');
		await page.mouse.down();
		await page.mouse.move(at.x + 100, at.y, { steps: 5 });
		await page.mouse.up();

		const written =
			/^::::columns\n:::column \{ratio=(1\.\d+)\}\nLeft\n:::\n\n:::column \{ratio=(0\.\d+)\}\nRight/;
		await expect.poll(() => workspace.read('Content.md')).toMatch(written);
		// The columns show at the widths the ratios give them
		const [, left = '', right = ''] = written.exec(await workspace.read('Content.md')) ?? [];
		await expect
			.poll(async () => {
				const shown = await box(editor(page).locator('.kk-column').first());
				const other = await box(editor(page).locator('.kk-column').last());
				return Math.abs(shown.width / other.width - Number(left) / Number(right));
			})
			.toBeLessThan(0.05);
	});

	test('should make columns by dropping a block on another’s right edge', async ({
		page,
		workspace
	}) => {
		await openPage(page, workspace, 'Content', 'One\n\nTwo\n\nThree\n');
		const one = await box(editor(page).locator('.kk-block', { hasText: 'One' }));
		await editor(page).getByText('Three', { exact: true }).hover();
		const handle = await box(
			page.getByRole('button', { name: 'Drag to move, click for block actions' })
		);
		await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
		await page.mouse.down();
		await page.mouse.move(one.x + one.width - 10, one.y + one.height / 2, { steps: 12 });
		await page.mouse.up();
		await expect
			.poll(() => workspace.read('Content.md'))
			.toBe('::::columns\n:::column\n\nOne\n\n:::\n\n:::column\n\nThree\n\n:::\n::::\n\nTwo\n');
		// Side by side: Three starts past the end of One's column
		await expect
			.poll(async () => {
				const left = await box(editor(page).locator('.kk-column').first());
				return (
					(await box(editor(page).getByText('Three', { exact: true }))).x >= left.x + left.width
				);
			})
			.toBe(true);

		// Dragged out again, its column goes and the other gives its block back to the page
		await editor(page).getByText('Three', { exact: true }).hover();
		const again = await box(
			page.getByRole('button', { name: 'Drag to move, click for block actions' })
		);
		const two = await box(editor(page).getByText('Two', { exact: true }));
		await page.mouse.move(again.x + again.width / 2, again.y + again.height / 2);
		await page.mouse.down();
		await page.mouse.move(two.x + 60, two.y + two.height * 0.8, { steps: 12 });
		await page.mouse.up();
		await expect.poll(() => workspace.read('Content.md')).toBe('One\n\nTwo\n\nThree\n');
	});
});

// MARK: - A PNG
