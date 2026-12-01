import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import zlib from 'node:zlib';
import type { Locator, Page } from '@playwright/test';
import { clickOnHover, editor, expect, settled, sidebar, test, type TWorkspace } from './test';

/*
 * Files, bookmarks and embeds: what a drop or a paste of files makes, file rows with their size, the paste menu of a
 * web address, bookmarks fetched once and kept beside the page, and embeds that wait for a click. Web pages come
 * from a site the test serves on this Mac; requests to the real video and music sites are refused, so nothing here
 * needs the internet.
 */

test.beforeEach(async ({ page }) => {
	const offline =
		/(^|\.)(youtube\.com|ytimg\.com|googlevideo\.com|vimeo\.com|spotify\.com|example\.org)$/;
	await page.context().route(
		(url) => offline.test(url.hostname),
		(route) => route.abort()
	);
});

test.describe('files', () => {
	test('should make a block for each dropped file by its kind, in order', async ({
		page,
		workspace
	}) => {
		await openPage(page, workspace, 'Before\n\nAfter\n');
		const after = await box(editor(page).getByText('After'));
		// As from Finder: each file is saved beside the page, and the first block taking its kind makes its block
		await editor(page).evaluate(
			(element, { x, y, image }) => {
				const data = new DataTransfer();
				data.items.add(new File(['%PDF-1.4'], 'report.pdf', { type: 'application/pdf' }));
				data.items.add(new File(['ID3'], 'memo.m4a', { type: 'audio/x-m4a' }));
				data.items.add(new File(['PK zipped'], 'notes.zip', { type: 'application/zip' }));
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
			.poll(() => workspace.read('content.md'))
			.toBe(
				titled(
					'Content',
					[
						'Before',
						'',
						'After',
						'',
						'![report.pdf](content/report.pdf)',
						'',
						'![memo.m4a](content/memo.m4a)',
						'',
						'[notes.zip](content/notes.zip)',
						'',
						'![](content/sunset.png)',
						''
					].join('\n')
				)
			);
		await expect(block(page, 'pdf').locator('iframe')).toHaveAttribute('src', /report\.pdf$/);
		await expect(block(page, 'audio').locator('audio')).toHaveAttribute('src', /memo\.m4a$/);
		const row = block(page, 'file').getByRole('button', { name: 'notes.zip' });
		await expect(row).toContainText('9 bytes');
		await expect(block(page, 'image').locator('img')).toBeVisible();
	});

	test('should show where dragged files will land, and put them there', async ({
		page,
		workspace
	}) => {
		await openPage(page, workspace, 'Before\n\nAfter\n');
		const before = await box(editor(page).getByText('Before'));
		const after = await box(editor(page).getByText('After'));
		// As a drag from Finder: over the upper half of a line, the line shows above it
		const dragFiles = (type: 'dragover' | 'drop' | 'dragleave', y: number) =>
			editor(page).evaluate(
				(element, { type, x, y }) => {
					const data = new DataTransfer();
					data.items.add(new File(['PK zipped'], 'notes.zip', { type: 'application/zip' }));
					element.dispatchEvent(
						new DragEvent(type, {
							dataTransfer: data,
							clientX: x,
							clientY: y,
							bubbles: true,
							cancelable: true
						})
					);
				},
				{ type, x: after.x + after.width / 2, y }
			);
		await dragFiles('dragover', after.y + 2);
		const line = page.locator('[data-drop-line]');
		await expect(line).toBeVisible();
		const lineBox = await box(line);
		expect(lineBox.y).toBeGreaterThan(before.y + before.height / 2);
		expect(lineBox.y).toBeLessThan(after.y + after.height / 2);
		await dragFiles('dragleave', after.y + 2);
		await expect(line).toBeHidden();
		await dragFiles('dragover', after.y + 2);
		await expect(line).toBeVisible();
		await dragFiles('drop', after.y + 2);
		await expect(line).toBeHidden();
		await expect
			.poll(() => workspace.read('content.md'))
			.toBe(
				titled(
					'Content',
					['Before', '', '[notes.zip](content/notes.zip)', '', 'After', ''].join('\n')
				)
			);
	});

	test('should show a file’s size, and a quiet note on one too large for GitHub', async ({
		page,
		workspace
	}) => {
		await fs.mkdir(path.join(workspace.root, 'content'), { recursive: true });
		await fs.writeFile(path.join(workspace.root, 'content/Prices.csv'), 'item,price\ntea,4\n');
		// Sparse, so the test writes no 120 MB
		const big = await fs.open(path.join(workspace.root, 'content/Trip film.mov'), 'w');
		await big.truncate(120 * 1024 * 1024);
		await big.close();
		await openPage(
			page,
			workspace,
			'[Prices.csv](content/Prices.csv "Last year")\n\n[Trip film.mov](content/Trip%20film.mov)\n'
		);

		const prices = block(page, 'file').filter({ hasText: 'Prices.csv' });
		await expect(prices.getByRole('button', { name: 'Prices.csv' })).toContainText('17 bytes');
		await expect(prices.locator('figcaption')).toHaveText('Last year');
		await expect(prices).not.toContainText('Only on this Mac');
		const film = block(page, 'file').filter({ hasText: 'Trip film.mov' });
		await expect(film).toContainText('126 MB');
		await expect(film).toContainText('Only on this Mac · too large for GitHub backup');

		// ⋯ on hover opens the block menu with the file's own rows
		await clickOnHover(prices, prices.getByRole('button', { name: 'More actions' }));
		const menu = page.getByRole('listbox', { name: 'Block actions' });
		for (const row of ['Open', 'Reveal in Finder', 'Caption', 'Replace', 'Copy path']) {
			await expect(menu.getByRole('option', { name: row, exact: true })).toBeVisible();
		}
		await menu.getByRole('option', { name: 'Caption', exact: true }).click();
		const caption = prices.getByRole('textbox', { name: 'Caption' });
		await expect(caption).toBeFocused();
		await page.keyboard.press('Meta+a');
		await page.keyboard.type('This year');
		await page.keyboard.press('Enter');
		await expect
			.poll(() => workspace.read('content.md'))
			.toBe(
				titled(
					'Content',
					'[Prices.csv](content/Prices.csv "This year")\n\n[Trip film.mov](content/Trip%20film.mov)\n'
				)
			);
	});

	test('should refuse a file over 100 MB while GitHub is the backup, leaving the page as it was', async ({
		page,
		workspace
	}) => {
		execFileSync('git', [
			'-C',
			workspace.root,
			'remote',
			'add',
			'origin',
			'https://github.com/me/notes.git'
		]);
		await openPage(page, workspace, 'Before\n');
		await editor(page)
			.getByText('Before')
			.evaluate((element) => {
				const data = new DataTransfer();
				data.items.add(
					new File([new Uint8Array(101 * 1024 * 1024)], 'big.mov', { type: 'video/quicktime' })
				);
				element.dispatchEvent(
					new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })
				);
			});
		await expect(page.getByText("Couldn't add “big.mov”")).toBeVisible();
		await settled(page);
		expect(await workspace.read('content.md')).toBe(titled('Content', 'Before\n'));
		expect(await workspace.exists('content/big.mov')).toBe(false);
	});
});

test.describe('paste menu and bookmarks', () => {
	test('should offer Mention, URL and Bookmark for a pasted address, and keep the link on Escape', async ({
		page,
		workspace
	}) => {
		const site = await serveSite();
		await openPage(page, workspace, 'Intro\n');
		await newLine(page, 'Intro');
		await paste(editor(page), { 'text/plain': site.page });

		const menu = page.getByRole('listbox', { name: 'Paste as' });
		await expect(menu.getByRole('option')).toHaveText(['Mention', 'URL', 'Bookmark']);
		await expect(menu.getByRole('option', { name: 'Mention' })).toHaveAttribute(
			'aria-selected',
			'true'
		);
		await page.keyboard.press('Escape');
		await expect(menu).toBeHidden();
		await expect(editor(page).getByRole('link', { name: site.page })).toBeVisible();
		await expect
			.poll(() => workspace.read('content.md'))
			.toBe(titled('Content', `Intro\n\n<${site.page}>\n`));
		site.close();
	});

	test('should turn a pasted address into a bookmark card, kept beside the page, that Undo takes back', async ({
		page,
		workspace
	}) => {
		const site = await serveSite();
		await openPage(page, workspace, 'Intro\n');
		await newLine(page, 'Intro');
		await paste(editor(page), { 'text/plain': site.page });
		await page
			.getByRole('listbox', { name: 'Paste as' })
			.getByRole('option', { name: 'Bookmark' })
			.click();

		const card = block(page, 'bookmark').locator('.kioku-bookmark');
		await expect(card).toContainText('Tide tables & moons');
		await expect(card).toContainText('When the sea comes in.');
		await expect(card).toContainText(site.page);
		await expect
			.poll(() =>
				card
					.locator('.kioku-bookmark-image img')
					.evaluate((img: HTMLImageElement) => img.naturalWidth)
			)
			.toBe(48);
		// Named by the host and the image's name, as a file name is written
		const slug = new URL(site.page).hostname.replace(/\./g, '-');
		await expect
			.poll(() => workspace.read('content.md'))
			.toBe(
				titled(
					'Content',
					[
						'Intro',
						'',
						'```kioku-bookmark@1',
						`url: ${site.page}`,
						'title: Tide tables & moons',
						'description: When the sea comes in.',
						`image: content/${slug}-tide-tables.png`,
						`icon: content/${slug}.png`,
						'```',
						''
					].join('\n')
				)
			);
		expect(await workspace.exists(`content/${slug}-tide-tables.png`)).toBe(true);

		// The card and its fetched preview are one change
		await page.keyboard.press('Meta+z');
		await expect(block(page, 'bookmark')).toHaveCount(0);
		await expect
			.poll(() => workspace.read('content.md'))
			.toBe(titled('Content', `Intro\n\n<${site.page}>\n`));
		site.close();
	});

	test('should make a mention of a pasted address with its page’s title', async ({
		page,
		workspace
	}) => {
		const site = await serveSite();
		await openPage(page, workspace, 'Intro\n');
		await newLine(page, 'Intro');
		await paste(editor(page), { 'text/plain': site.page });
		await expect(page.getByRole('listbox', { name: 'Paste as' })).toBeVisible();
		await page.keyboard.press('Enter');

		await expect(editor(page).getByRole('link', { name: 'Tide tables & moons' })).toBeVisible();
		await expect
			.poll(() => workspace.read('content.md'))
			.toBe(titled('Content', `Intro\n\n[Tide tables & moons](${site.page})\n`));
		site.close();
	});

	test('should not offer the menu for an address pasted into text', async ({ page, workspace }) => {
		await openPage(page, workspace, 'See\n');
		await editor(page).getByText('See').click();
		await page.keyboard.press('End');
		await page.keyboard.type(' ');
		await paste(editor(page), { 'text/plain': 'https://example.org/a' });
		await settled(page);
		await expect(page.getByRole('listbox', { name: 'Paste as' })).toBeHidden();
	});
});

test.describe('embeds', () => {
	test('should offer an embed for a YouTube address, and play a video’s poster through the app’s player page', async ({
		page,
		workspace
	}) => {
		await fs.mkdir(path.join(workspace.root, 'content'), { recursive: true });
		await fs.writeFile(
			path.join(workspace.root, 'content/youtube.com QEcGImetsBc.png'),
			png(64, 36)
		);
		await openPage(
			page,
			workspace,
			[
				'Intro',
				'',
				'```kioku-embed',
				'url: https://www.youtube.com/watch?v=QEcGImetsBc&t=42',
				'title: A talk about painting',
				'image: content/youtube.com QEcGImetsBc.png',
				'```',
				''
			].join('\n')
		);
		await newLine(page, 'Intro');
		await paste(editor(page), { 'text/plain': 'https://youtu.be/QEcGImetsBc' });
		const menu = page.getByRole('listbox', { name: 'Paste as' });
		await expect(menu.getByRole('option')).toHaveText([
			'Mention',
			'URL',
			'Bookmark',
			'Embed YouTube video'
		]);
		await page.keyboard.press('Escape');

		// The poster shows until a click, then the player loads through the app's page on 127.0.0.1
		const video = block(page, 'embed');
		await expect(video.locator('iframe')).toHaveCount(0);
		await expect
			.poll(() => video.locator('img').evaluate((img: HTMLImageElement) => img.naturalWidth))
			.toBe(64);
		await video.getByRole('button', { name: 'Play “A talk about painting”' }).click();
		const frame = video.locator('iframe');
		await expect(frame).toHaveAttribute(
			'src',
			/^http:\/\/127\.0\.0\.1:\d+\/youtube\?v=QEcGImetsBc&t=42$/
		);
		await expect(frame).toHaveAttribute('sandbox', /allow-scripts/);
		// Only the app's window may frame the player page
		const src = (await frame.getAttribute('src')) ?? '';
		const answer = await page.request.get(src);
		expect(answer.status()).toBe(200);
		expect(answer.headers()['content-security-policy']).toContain(
			`frame-ancestors ${new URL(page.url()).origin}`
		);
		expect((await page.request.get(src.replace('QEcGImetsBc', 'QEcGImetsB%22'))).status()).toBe(
			404
		);
	});

	test('should load live embeds on a click when Preferences say so, and say when a video can’t play offline', async ({
		page,
		workspace
	}) => {
		await openPage(
			page,
			workspace,
			[
				'```kioku-embed',
				'url: https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC',
				'title: A song',
				'```',
				'',
				'```kioku-embed',
				'url: https://vimeo.com/22439234',
				'title: A short film',
				'```',
				''
			].join('\n')
		);
		const song = block(page, 'embed').filter({ hasText: 'A song' });
		// Automatically by default, as it scrolls into view
		await expect(song.locator('iframe')).toHaveAttribute(
			'src',
			'https://open.spotify.com/embed/track/4uLU6hMCjMI75M1A2tKUQC'
		);

		await page.keyboard.press('Meta+Comma');
		const settings = page.getByRole('main', { name: 'Settings: Preferences' });
		await settings.getByRole('button', { name: 'On click' }).click();
		await page.reload();
		await sidebar(page).getByRole('treeitem', { name: 'Content' }).click();
		await expect(song.locator('iframe')).toHaveCount(0);
		await song.getByRole('button', { name: 'Load embed' }).click();
		await expect(song.locator('iframe')).toBeVisible();

		// Offline, a video keeps its poster and says so
		await page.evaluate(() => {
			Object.defineProperty(Navigator.prototype, 'onLine', {
				get: () => false,
				configurable: true
			});
			window.dispatchEvent(new Event('offline'));
		});
		const film = block(page, 'embed').filter({ hasText: 'A short film' });
		await film.getByRole('button', { name: 'Play “A short film”' }).click();
		await expect(film.getByRole('status')).toHaveText(
			"You're offline. The video plays when you're back online."
		);
		await expect(film.locator('iframe')).toHaveCount(0);
	});
});

test.describe('embeds', () => {
	test('should make a video block given a YouTube link the embed of that video, as Notion does', async ({
		page,
		workspace
	}) => {
		await openPage(page, workspace, 'Intro\n');
		await newLine(page, 'Intro');
		await page.keyboard.type('/video');
		await page.keyboard.press('Enter');
		await page.getByRole('tab', { name: 'Link' }).click();
		await page
			.getByRole('textbox', { name: 'Paste in https://…' })
			.fill('https://youtu.be/QEcGImetsBc');
		await page.getByRole('button', { name: 'Embed video' }).click();

		await expect(block(page, 'embed')).toBeVisible();
		await expect(block(page, 'video')).toHaveCount(0);
		await expect
			.poll(() => workspace.read('content.md'))
			.toContain('```kioku-embed@1\nurl: https://youtu.be/QEcGImetsBc\n');
	});

	test('should drag an embed’s width with the pills on its sides, kept centered', async ({
		page,
		workspace
	}) => {
		await openPage(
			page,
			workspace,
			[
				'```kioku-embed',
				'url: https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC',
				'title: A song',
				'```',
				''
			].join('\n')
		);
		const embed = block(page, 'embed');
		const frame = embed.locator('.kioku-media-frame');
		const column = await box(embed);
		await frame.hover();
		const pill = await box(embed.getByRole('separator', { name: 'Resize from the right' }));
		await page.mouse.move(pill.x + pill.width / 2, pill.y + pill.height / 2);
		await page.mouse.down();
		await page.mouse.move(pill.x - 100, pill.y + pill.height / 2, { steps: 5 });
		await page.mouse.up();

		// The width is the block's attribute, on its opening line
		await expect
			.poll(() => workspace.read('content.md'))
			.toMatch(/^---\ntitle: Content\n---\n```kioku-embed@1 \{width=\d+\}\nurl: /);
		const narrow = await box(frame);
		expect(narrow.width).toBeLessThan(column.width);
		// As much room on either side
		const left = narrow.x - column.x;
		const right = column.x + column.width - (narrow.x + narrow.width);
		expect(Math.abs(left - right)).toBeLessThanOrEqual(2);
	});

	test('should keep a bookmark’s image on Refresh preview while it is the same, and replace its file once it changed', async ({
		page,
		workspace
	}) => {
		const site = await serveSite();
		await openPage(page, workspace, 'Intro\n');
		await newLine(page, 'Intro');
		await paste(editor(page), { 'text/plain': site.page });
		await page
			.getByRole('listbox', { name: 'Paste as' })
			.getByRole('option', { name: 'Bookmark' })
			.click();
		// Named by the host and the image's name, as a file name is written
		const slug = new URL(site.page).hostname.replace(/\./g, '-');
		const first = `content/${slug}-tide-tables.png`;
		await expect.poll(() => workspace.read('content.md')).toContain(`image: ${first}\n`);

		const refresh = async (): Promise<void> => {
			await clickOnHover(
				block(page, 'bookmark'),
				page.getByRole('button', { name: 'Drag to move, click for block actions' })
			);
			await page.getByRole('option', { name: 'Refresh preview' }).click();
		};
		// The same image: the same file, and no copy
		await refresh();
		await settled(page);
		expect(await workspace.read('content.md')).toContain(`image: ${first}\n`);
		expect(await workspace.exists(`content/${slug}-tide-tables-2.png`)).toBe(false);

		// A new image: a file of its own, and the one it replaced gone
		site.setImage(png(64, 36));
		await refresh();
		await expect
			.poll(() => workspace.read('content.md'))
			.toContain(`image: content/${slug}-tide-tables-2.png\n`);
		await expect.poll(() => workspace.exists(first)).toBe(false);
		site.close();
	});
});

/** A page's file as Kioku writes it: `title:` first, then `text` */
function titled(title: string, text: string): string {
	return `---\ntitle: ${title}\n---\n${text}`;
}

async function openPage(page: Page, workspace: TWorkspace, text: string): Promise<void> {
	await workspace.write('content.md', titled('Content', text));
	workspace.commit();
	await workspace.open(page);
	await sidebar(page).getByRole('treeitem', { name: 'Content' }).click();
	await expect(editor(page)).toBeVisible();
}

/** Puts the caret on a new empty line after the line reading `text` */
async function newLine(page: Page, text: string): Promise<void> {
	await editor(page).getByText(text, { exact: true }).click();
	await page.keyboard.press('End');
	await page.keyboard.press('Enter');
}

function block(page: Page, kind: string): Locator {
	return editor(page).locator(`.kk-block[data-kind="${kind}"]`);
}

async function box(
	locator: Locator
): Promise<{ x: number; y: number; width: number; height: number }> {
	const found = await locator.boundingBox();
	if (found == null) {
		throw new Error('Not on screen');
	}
	return found;
}

/** Pastes as another app's copy would, since WebKit's clipboard can't be written in tests */
async function paste(target: Locator, data: Record<string, string>): Promise<void> {
	await target.evaluate((element, entries) => {
		const transfer = new DataTransfer();
		for (const [type, value] of Object.entries(entries)) {
			transfer.setData(type, value);
		}
		element.dispatchEvent(
			new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true })
		);
	}, data);
}

/** A site on this Mac with a page whose tags describe it, its image, which `setImage` changes, and its icon */
async function serveSite(): Promise<{
	page: string;
	close: () => void;
	setImage: (next: Buffer) => void;
}> {
	let image = png(48, 27);
	const server = http.createServer((request, response) => {
		if (request.url === '/blog/tide-tables/') {
			response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
			response.end(
				'<html><head><title>Fallback</title>' +
					'<meta property="og:title" content="Tide tables &amp; moons">' +
					'<meta property="og:description" content="When the sea comes in.">' +
					'<meta property="og:image" content="/img/tides.png">' +
					'<link rel="icon" href="/favicon.png"></head><body></body></html>'
			);
			return;
		}
		if (request.url === '/img/tides.png' || request.url === '/favicon.png') {
			response.writeHead(200, { 'Content-Type': 'image/png' });
			response.end(request.url === '/favicon.png' ? png(16, 16) : image);
			return;
		}
		response.writeHead(404);
		response.end();
	});
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
	const { port } = server.address() as AddressInfo;
	return {
		page: `http://127.0.0.1:${String(port)}/blog/tide-tables/`,
		close: () => server.close(),
		setImage: (next) => {
			image = next;
		}
	};
}

function png(width: number, height: number): Buffer {
	const row = Buffer.alloc(width * 3 + 1, 160);
	row[0] = 0;
	const header = Buffer.alloc(13);
	header.writeUInt32BE(width, 0);
	header.writeUInt32BE(height, 4);
	header[8] = 8;
	header[9] = 2;
	return Buffer.concat([
		Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
		chunk('IHDR', header),
		chunk('IDAT', zlib.deflateSync(Buffer.concat(Array.from({ length: height }, () => row)))),
		chunk('IEND', Buffer.alloc(0))
	]);
}

function chunk(type: string, data: Buffer): Buffer {
	const length = Buffer.alloc(4);
	length.writeUInt32BE(data.length);
	const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
	const crc = Buffer.alloc(4);
	crc.writeUInt32BE(crc32(body) >>> 0);
	return Buffer.concat([length, body, crc]);
}

function crc32(bytes: Buffer): number {
	let crc = -1;
	for (const byte of bytes) {
		crc ^= byte;
		for (let k = 0; k < 8; k++) {
			crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
		}
	}
	return ~crc;
}
