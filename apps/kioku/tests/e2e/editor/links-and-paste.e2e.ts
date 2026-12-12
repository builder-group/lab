import fs from 'node:fs/promises';
import path from 'node:path';
import type { Locator, Page } from '@playwright/test';
import {
	box,
	clickOnHover,
	editor,
	expect,
	expectPage,
	newLine,
	openTitledPage,
	paste,
	settled,
	sidebar,
	test,
	titled
} from '../test';

test.describe('web links', () => {
	test('should link an address as it is typed, open it on a click and show its card', async ({
		page,
		workspace
	}) => {
		await recordOpened(page);
		await openTitledPage(page, workspace, 'Links', 'Intro\n');
		await editor(page).getByText('Intro').click();
		await page.keyboard.press('End');
		await page.keyboard.press('Enter');
		await page.keyboard.type('See https://example.com/a and more');
		const link = editor(page).getByRole('link', { name: 'https://example.com/a' });
		await expect(link).toHaveAttribute('href', 'https://example.com/a');
		// The file keeps the address as typed
		await expect
			.poll(() => workspace.read('links.md'))
			.toBe(titled('Links', 'Intro\n\nSee https://example.com/a and more\n'));

		// A click opens it in the browser, as in Notion
		await link.click();
		await expect.poll(() => opened(page)).toEqual(['https://example.com/a']);

		// Resting on it shows the address, Copy and Edit
		await editor(page).getByText('Intro').hover();
		await link.hover();
		const card = page.getByRole('dialog', { name: 'Link' });
		await expect(card).toContainText('https://example.com/a');
		await expect(card.getByRole('button', { name: 'Copy link' })).toBeVisible();
		await expect(card.getByRole('button', { name: 'Edit' })).toBeVisible();
	});

	test('should link selected text to a pasted address, and edit, retitle or remove the link from its card', async ({
		page,
		workspace
	}) => {
		await openTitledPage(page, workspace, 'Links', 'Read the docs today\n');
		await editor(page)
			.getByText('Read the docs today')
			.dblclick({ position: { x: 70, y: 8 } });
		await expect.poll(() => selectedText(page)).toBe('docs');
		await paste(editor(page), { 'text/plain': 'https://example.com/docs' });
		await expect
			.poll(() => workspace.read('links.md'))
			.toBe(titled('Links', 'Read the [docs](https://example.com/docs) today\n'));

		const card = page.getByRole('dialog', { name: 'Link' });
		await clickOnHover(
			editor(page).getByRole('link', { name: 'docs' }),
			card.getByRole('button', { name: 'Edit' })
		);
		const field = page.getByRole('textbox', { name: 'Paste link or search pages…' });
		await expect(field).toHaveValue('https://example.com/docs');
		await expect(field).toBeFocused();
		await field.fill('example.org/guide');
		await page.keyboard.press('Enter');
		await expect
			.poll(() => workspace.read('links.md'))
			.toBe(titled('Links', 'Read the [docs](https://example.org/guide) today\n'));

		// Link title, as Notion's, renames the linked text and keeps its address
		await clickOnHover(
			editor(page).getByRole('link', { name: 'docs' }),
			card.getByRole('button', { name: 'Edit' })
		);
		const title = page.getByRole('textbox', { name: 'Link title' });
		await expect(title).toHaveValue('docs');
		await title.fill('the guide');
		await title.press('Enter');
		await expect
			.poll(() => workspace.read('links.md'))
			.toBe(titled('Links', 'Read the [the guide](https://example.org/guide) today\n'));

		await clickOnHover(
			editor(page).getByRole('link', { name: 'the guide' }),
			card.getByRole('button', { name: 'Edit' })
		);
		await page.getByRole('option', { name: 'Remove link' }).click();
		await expect
			.poll(() => workspace.read('links.md'))
			.toBe(titled('Links', 'Read the the guide today\n'));
	});

	test('should paste an address alone as a link, written as the address', async ({
		page,
		workspace
	}) => {
		await openTitledPage(page, workspace, 'Links', 'Intro\n');
		await editor(page).getByText('Intro').click();
		await page.keyboard.press('End');
		await page.keyboard.press('Enter');
		await paste(editor(page), { 'text/plain': 'https://example.com/pasted' });
		await expect(
			editor(page).getByRole('link', { name: 'https://example.com/pasted' })
		).toBeVisible();
		await expect
			.poll(() => workspace.read('links.md'))
			.toBe(titled('Links', 'Intro\n\nhttps://example.com/pasted\n'));
	});

	test('should link selected text to a page with ⌘K, and search without a selection', async ({
		page,
		workspace
	}) => {
		await openTitledPage(page, workspace, 'Links', 'Water the garden\n');
		await editor(page)
			.getByText('Water the garden')
			.dblclick({ position: { x: 100, y: 8 } });
		await expect.poll(() => selectedText(page)).toBe('garden');
		await page.keyboard.press('Meta+k');
		const field = page.getByRole('textbox', { name: 'Paste link or search pages…' });
		await expect(field).toBeFocused();
		await expect(page.getByRole('dialog', { name: 'Search' })).toBeHidden();
		await field.fill('garden pl');
		await page.getByRole('option', { name: 'Garden plan' }).click();
		await expect
			.poll(() => workspace.read('links.md'))
			.toBe(titled('Links', 'Water the [[garden-plan|garden]]\n'));

		// Without selected text, ⌘K searches
		await editor(page).getByText('Water the').click();
		await page.keyboard.press('Meta+k');
		await expect(page.getByRole('dialog', { name: 'Search' })).toBeVisible();
	});
});

test.describe('paste from other apps', () => {
	test('should paste a Wikipedia paragraph and list with its bold, links and nesting', async ({
		page,
		workspace
	}) => {
		await openTitledPage(page, workspace, 'Pasted', 'Intro\n');
		await newLine(page, 'Intro');
		await paste(editor(page), {
			'text/html': await fixture('wikipedia.html'),
			'text/plain': 'Marble runs are toys made of tracks along which marbles roll.'
		});
		await expect
			.poll(() => workspace.read('pasted.md'))
			.toBe(
				titled(
					'Pasted',
					[
						'Intro',
						'',
						'**Marble runs** are toys made of [tracks](https://en.wikipedia.org/wiki/Track_(toy)) along which marbles roll.[1] Common parts include:',
						'',
						'- [Funnels](https://en.wikipedia.org/wiki/Funnel), which slow a marble down',
						'- Spirals and *half-pipes*',
						'  - Lifts, worked by hand',
						''
					].join('\n')
				)
			);
	});

	test('should paste a GitHub README section as blocks, keeping nothing that runs', async ({
		page,
		workspace
	}) => {
		await openTitledPage(page, workspace, 'Pasted', 'Intro\n');
		await newLine(page, 'Intro');
		await paste(editor(page), {
			'text/html': await fixture('github-readme.html'),
			'text/plain': 'Installation'
		});
		await expect
			.poll(() => workspace.read('pasted.md'))
			.toBe(
				titled(
					'Pasted',
					[
						'Intro',
						'',
						'## Installation',
						'',
						'Install it with `npm`, then read [the docs](https://example.com/docs):',
						'',
						'```shell',
						'npm install marble-run',
						'```',
						'',
						'> **Note**\\',
						'> Needs Node 20 or later.',
						'',
						'- [x] Tracks',
						'- [ ] Lifts',
						'',
						'| Part | Size |',
						'| --- | --- |',
						'| Funnel | `40mm` |',
						'',
						'Read more',
						''
					].join('\n')
				)
			);
		expect(await page.evaluate(() => (window as { pasted?: boolean }).pasted)).toBeUndefined();
	});

	test('should paste an image from the clipboard at the caret, saved beside the page, as Notion does', async ({
		page,
		workspace
	}) => {
		await openTitledPage(page, workspace, 'Pasted', 'Intro\n\nOutro\n');
		await newLine(page, 'Intro');
		await pasteImage(editor(page), 'image.png');
		await expect
			.poll(() => workspace.read('pasted.md'))
			.toBe(titled('Pasted', 'Intro\n\n![](pasted/image.png)\n\nOutro\n'));
		expect(await workspace.exists('pasted/image.png')).toBe(true);
		await expect(editor(page).locator('[data-kind="image"] img')).toHaveCount(1);

		// A screenshot copied to the clipboard has no name, and is named for its type
		await newLine(page, 'Outro');
		await pasteImage(editor(page), '');
		await expect.poll(() => workspace.exists('pasted/image-2.png')).toBe(true);
		await expect
			.poll(() => workspace.read('pasted.md'))
			.toMatch(/Outro\n\n!\[\]\(.*image.*2\.png.*\)\n$/);
		await expect(editor(page).locator('[data-kind="image"] img')).toHaveCount(2);
	});

	test('should paste plain text as it reads', async ({ page, workspace }) => {
		await openTitledPage(page, workspace, 'Pasted', 'Intro\n');
		await editor(page).getByText('Intro').click();
		await page.keyboard.press('End');
		await paste(editor(page), { 'text/plain': ' and **not bold**' });
		await expect
			.poll(() => workspace.read('pasted.md'))
			.toBe(titled('Pasted', 'Intro and \\*\\*not bold\\*\\*\n'));
	});

	test('should paste plain lines as one block, as Notion does, and other apps’ bullets as a nested list', async ({
		page,
		workspace
	}) => {
		await openTitledPage(page, workspace, 'Pasted', 'Intro\n');
		await editor(page).getByText('Intro').click();
		await page.keyboard.press('End');
		await paste(editor(page), { 'text/plain': ': Milk\nEggs' });
		await paste(editor(page), { 'text/plain': 'To pack:\n• Tent\n\t◦ Pegs\n• Stove\n' });
		await expect
			.poll(() => workspace.read('pasted.md'))
			.toBe(titled('Pasted', 'Intro: Milk\nEggs\n\nTo pack:\n\n- Tent\n  - Pegs\n- Stove\n'));
	});
});

test.describe('copy', () => {
	test('should copy selected blocks as Markdown and as HTML for other apps', async ({
		page,
		workspace
	}) => {
		await page.addInitScript(() => {
			const copied: Record<string, string>[] = [];
			Object.assign(window, { copied });
			Object.defineProperty(navigator, 'clipboard', {
				value: {
					writeText: (text: string) => Promise.resolve(void copied.push({ 'text/plain': text })),
					write: async (items: ClipboardItem[]) => {
						for (const item of items) {
							const entry: Record<string, string> = {};
							for (const type of item.types) {
								entry[type] = await (await item.getType(type)).text();
							}
							copied.push(entry);
						}
					}
				}
			});
		});
		await openTitledPage(
			page,
			workspace,
			'Copied',
			'## Shopping\n\n- **Milk** and [eggs](https://example.com)\n- [ ] Bread\n'
		);
		await editor(page).getByText('Shopping').click();
		await page.keyboard.press('Escape');
		await page.keyboard.press('Shift+ArrowDown');
		await page.keyboard.press('Shift+ArrowDown');
		await page.keyboard.press('Meta+c');
		const copied = (): Promise<Record<string, string>[]> =>
			page.evaluate(() => (window as unknown as { copied: Record<string, string>[] }).copied);
		await expect.poll(async () => (await copied()).length).toBe(1);
		const [entry] = await copied();
		expect(entry?.['text/plain']).toBe(
			'## Shopping\n\n- **Milk** and [eggs](https://example.com)\n- [ ] Bread'
		);
		const html = entry?.['text/html'] ?? '';
		expect(html).toContain('<h2>Shopping</h2>');
		expect(html).toContain(
			'<li><strong>Milk</strong> and <a href="https://example.com">eggs</a></li>'
		);
		expect(html).toContain('<input type="checkbox" disabled> Bread');
	});

	test('should paste text copied in Kioku with its page links and formatting', async ({
		page,
		workspace
	}) => {
		await openTitledPage(page, workspace, 'Copied', 'See **Milk** in [[Garden plan]] now\n\nEnd\n');
		await editor(page).getByText('See').click();
		await page.keyboard.press('Home');
		// The line's 16 characters and its page link
		for (let i = 0; i < 17; i++) {
			await page.keyboard.press('Shift+ArrowRight');
		}
		await expect.poll(() => selectedText(page)).toMatch(/now$/);
		const data = await editor(page).evaluate((element) => {
			const transfer = new DataTransfer();
			element.dispatchEvent(
				new ClipboardEvent('copy', { clipboardData: transfer, bubbles: true, cancelable: true })
			);
			return { text: transfer.getData('text/plain'), html: transfer.getData('text/html') };
		});
		expect(data.text).toBe('See Milk in Garden plan now');
		expect(data.html).toContain('<strong>Milk</strong>');

		await editor(page).getByText('End').click();
		await page.keyboard.press('End');
		await page.keyboard.press('Enter');
		await paste(editor(page), { 'text/plain': data.text, 'text/html': data.html });
		await expect
			.poll(() => workspace.read('copied.md'))
			.toBe(
				titled(
					'Copied',
					'See **Milk** in [[Garden plan]] now\n\nEnd\n\nSee **Milk** in [[Garden plan]] now\n'
				)
			);
	});
});

test.describe('page previews', () => {
	test('should preview the page or block a link names while the pointer rests on it, as Notion does', async ({
		page,
		workspace
	}) => {
		await workspace.write(
			'trip/packing.md',
			titled('Packing', 'Tent and stove.\n\nFuses for the van. ^fuses\n')
		);
		await openTitledPage(
			page,
			workspace,
			'Plans',
			'See [[trip/packing]] first.\n\n[[trip/packing#^fuses|the fuses]]\n'
		);
		const card = page.locator('[data-page-preview]');

		// A link in text: the page's icon, where it is, its title and its first lines
		await editor(page).getByRole('link', { name: 'Packing' }).hover();
		await expect(card).toContainText('trip');
		await expect(card).toContainText('Packing');
		await expect(card).toContainText('Tent and stove.');
		await expect(card).toContainText('Fuses for the van.');
		// Under the link's text, its left edge level with the text's
		const label = editor(page)
			.getByRole('link', { name: 'Packing' })
			.locator('.kioku-wikilink-label');
		await expect
			.poll(async () => {
				const [text, shown] = [await box(label), await box(card)];
				return [
					shown.y >= text.y + text.height && shown.y - (text.y + text.height) <= 8,
					Math.abs(shown.x - text.x) <= 1
				];
			})
			.toEqual([true, true]);

		// A file dragged in from another app hides it and shows none until its drop, as it passes over links without
		// leaving them
		const link = editor(page).getByRole('link', { name: 'Packing' });
		const files = await page.evaluateHandle(() => new DataTransfer());
		await link.dispatchEvent('dragenter', { dataTransfer: files });
		await expect(card).toBeHidden();
		await link.dispatchEvent('drop', { dataTransfer: files });

		// An inactive window shows none, as after a drop from Finder, and shows it again once active
		await page.mouse.move(0, 0);
		await page.evaluate(() => window.dispatchEvent(new Event('blur')));
		await link.hover();
		// A timer in the window longer than the card's delay, which fires after the card would have shown
		await settled(page, 800);
		await expect(card).toBeHidden();
		await page.mouse.move(0, 0);
		await page.evaluate(() => window.dispatchEvent(new Event('focus')));
		await link.hover();
		await expect(card).toContainText('Tent and stove.');
		await page.mouse.move(0, 0);
		await expect(card).toBeHidden();

		// Nor while a block is dragged by its handle over a link, where the card would cover the place it drops
		await editor(page).getByText('See').hover();
		const grip = await page
			.getByRole('button', { name: 'Drag to move, click for block actions' })
			.boundingBox();
		const row = await editor(page).locator('.kioku-link-row').boundingBox();
		if (grip == null || row == null) {
			throw new Error('No handle or link row');
		}
		await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
		await page.mouse.down();
		await page.mouse.move(row.x + 300, row.y + 8, { steps: 10 });
		await settled(page, 800);
		await expect(card).toBeHidden();
		await page.keyboard.press('Escape');
		await page.mouse.up();

		// A link to a block shows that block, also from anywhere on its link row, and the card's click opens it
		await editor(page).getByText('See').hover();
		await expect(card).toBeHidden();
		await editor(page)
			.locator('.kioku-link-row')
			.hover({ position: { x: 300, y: 8 } });
		await expect(card).toContainText('Fuses for the van.');
		await expect(card).not.toContainText('Tent and stove.');
		await card.click();
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveText('Packing');
	});

	test('should show a preview above its link where the window has no room below', async ({
		page,
		workspace
	}) => {
		await workspace.write('trip/packing.md', titled('Packing', 'Tent and stove.\n'));
		const lines = Array.from({ length: 40 }, (_, i) => `Line ${String(i + 1)}.`).join('\n\n');
		await openTitledPage(page, workspace, 'Plans', `${lines}\n\nSee [[trip/packing]] last.\n`);
		const card = page.locator('[data-page-preview]');
		const link = editor(page).getByRole('link', { name: 'Packing' });
		await link.evaluate((element) => element.scrollIntoView({ block: 'end' }));
		await link.hover();
		await expect(card).toContainText('Tent and stove.');
		await expect
			.poll(async () => {
				const [text, shown] = [await box(link.locator('.kioku-wikilink-label')), await box(card)];
				return shown.y + shown.height <= text.y;
			})
			.toBe(true);
		await page.mouse.move(0, 0);
		await expect(card).toBeHidden();
	});

	test("should show a preview's title whole, with its icon and path, whatever follows it", async ({
		page,
		workspace
	}) => {
		const long = 'A long walk along the river path in the early morning light';
		const lines = Array.from({ length: 12 }, (_, i) => `Line ${String(i + 1)} of the walk.`).join(
			'\n\n'
		);
		await workspace.write('trip/walk.md', `---\ntitle: ${long}\nicon: 🌄\n---\n${lines}\n`);
		await workspace.write('trip/empty.md', `---\ntitle: ${long}, again\nicon: 🌄\n---\n`);
		await openTitledPage(page, workspace, 'Plans', 'See [[trip/walk]] and [[trip/empty]].\n');
		const card = page.locator('[data-page-preview]');
		const title = card.locator('[data-preview-title]');
		// Each of its lines whole and inside the card: nothing cut at its top or bottom, the glimpse after it
		const isWhole = (element: Element): boolean => {
			const own = element.getBoundingClientRect();
			const frame = element.closest('[data-page-preview]')?.getBoundingClientRect();
			return (
				frame != null &&
				element.scrollHeight <= element.clientHeight + 1 &&
				own.top >= frame.top &&
				own.bottom <= frame.bottom
			);
		};
		for (const name of [long, `${long}, again`]) {
			await editor(page).getByRole('link', { name, exact: true }).hover();
			await expect(title).toContainText(name.slice(0, 20));
			await expect.poll(() => title.evaluate(isWhole)).toBe(true);
			await page.mouse.move(0, 0);
			await expect(card).toBeHidden();
		}
	});
});

test.describe('sub-pages', () => {
	test('should make a page inside this one with /page, link it and nest it in the sidebar', async ({
		page,
		workspace
	}) => {
		await openTitledPage(page, workspace, 'Trip', 'Intro\n');
		await newLine(page, 'Intro');
		await page.keyboard.type('/page');
		await page.getByRole('option', { name: 'Page', exact: true }).click();
		const title = page.getByRole('textbox', { name: 'Page title' });
		await expect(title).toBeFocused();
		await expect.poll(() => workspace.exists('trip/untitled.md')).toBe(true);
		await page.keyboard.type('Packing');
		await page.keyboard.press('Enter');
		await expect.poll(() => workspace.exists('trip/packing.md')).toBe(true);
		// The link names the page by its full path, and follows it as its title renames it; a page alone needs no order
		await expectPage(workspace, 'trip.md', {
			title: 'Trip',
			body: 'Intro\n\n[[trip/packing]]\n'
		});
		await expectPage(workspace, 'trip/packing.md', { title: 'Packing', body: '' });

		// The sidebar shows it inside its parent, not at the top level
		const pages = sidebar(page).getByRole('tree', { name: 'Pages' });
		await expect(pages.getByRole('treeitem', { name: 'Packing', exact: true })).toBeVisible();
		await expect(pages.getByRole('treeitem', { name: 'Packing', exact: true })).toHaveAttribute(
			'data-tree-parent',
			'trip'
		);
	});
});

/** Pastes a one-pixel PNG named `name` as a copied image or screenshot would */
async function pasteImage(target: Locator, name: string): Promise<void> {
	await target.evaluate((element, fileName) => {
		const bytes = Uint8Array.from(
			atob(
				'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
			),
			(c) => c.charCodeAt(0)
		);
		const transfer = new DataTransfer();
		transfer.items.add(new File([bytes], fileName, { type: 'image/png' }));
		element.dispatchEvent(
			new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true })
		);
	}, name);
}

function fixture(name: string): Promise<string> {
	return fs.readFile(path.join(import.meta.dirname, '..', 'fixtures/paste', name), 'utf8');
}

// The browser build opens web links in a tab, which the test records instead
async function recordOpened(page: Page): Promise<void> {
	await page.addInitScript(() => {
		const opened: string[] = [];
		Object.assign(window, { opened });
		window.open = (url?: string | URL) => {
			opened.push(String(url));
			return null;
		};
	});
}

function opened(page: Page): Promise<string[]> {
	return page.evaluate(() => (window as unknown as { opened: string[] }).opened);
}

function selectedText(page: Page): Promise<string> {
	return page.evaluate(() => window.getSelection()?.toString() ?? '');
}
