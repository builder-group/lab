import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import {
	block,
	box,
	clickOnHover,
	editor,
	expect,
	newLine,
	openPage,
	openTitledPage,
	paste,
	png,
	settled,
	sidebar,
	test,
	titled
} from '../test';

/*
 * Files, bookmarks and embeds: what a drop or a paste of files makes, file rows with their size, the paste menu of a
 * web address, bookmarks fetched once and kept beside the page, and embeds that load as they come into view or wait
 * for a click. Web pages come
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
		await openTitledPage(page, workspace, 'Content', 'Before\n\nAfter\n');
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
		// Played through the app's own player, not WebKit's control strip
		await expect(block(page, 'audio').locator('audio')).not.toHaveAttribute('controls');
		await expect(block(page, 'audio').getByRole('button', { name: 'Play' })).toBeVisible();
		await expect(block(page, 'audio').getByRole('slider', { name: 'Position' })).toBeAttached();
		const row = block(page, 'file').getByRole('button', { name: 'notes.zip' });
		await expect(row).toContainText('9 bytes');
		await expect(block(page, 'image').locator('img')).toBeVisible();
	});

	test('should show where dragged files will land, and put them there', async ({
		page,
		workspace
	}) => {
		await openTitledPage(page, workspace, 'Content', 'Before\n\nAfter\n');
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
		await expect
			.poll(async () => {
				const { y } = await box(line);
				return y > before.y + before.height / 2 && y < after.y + after.height / 2;
			})
			.toBe(true);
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
		// The page beside its folder of files, which is there first
		await openPage(
			page,
			workspace,
			'Content',
			titled(
				'Content',
				'[Prices.csv](content/Prices.csv "Last year")\n\n[Trip film.mov](content/Trip%20film.mov)\n'
			),
			'content.md'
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
		await openTitledPage(page, workspace, 'Content', 'Before\n');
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
	test('should offer Mention, Bookmark and URL for a pasted address, and keep the link on Escape', async ({
		page,
		workspace
	}) => {
		const site = await serveSite();
		await openTitledPage(page, workspace, 'Content', 'Intro\n');
		await newLine(page, 'Intro');
		await paste(editor(page), { 'text/plain': site.page });

		const menu = page.getByRole('listbox', { name: 'Paste as' });
		await expect(menu.getByRole('option')).toHaveText(['Mention', 'Bookmark', 'URL']);
		await expect(menu.getByRole('option', { name: 'Mention' })).toHaveAttribute(
			'aria-selected',
			'true'
		);
		// It stays through the page's save, a moment after the paste
		await expect.poll(() => workspace.read('content.md')).toContain(site.page);
		await settled(page);
		await expect(menu).toBeVisible();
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
		await openTitledPage(page, workspace, 'Content', 'Intro\n');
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
						`[Tide tables & moons](${site.page} "When the sea comes in.") {show=card image=content/${slug}-tide-tables.png icon=content/${slug}.png}`,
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
		await openTitledPage(page, workspace, 'Content', 'Intro\n');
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

	test('should offer the menu for an address pasted after text, whose bookmark goes below it', async ({
		page,
		workspace
	}) => {
		const site = await serveSite();
		await openTitledPage(page, workspace, 'Content', 'See\n');
		await editor(page).getByText('See').click();
		await page.keyboard.press('End');
		await page.keyboard.type(' ');
		await paste(editor(page), { 'text/plain': site.page });
		await page
			.getByRole('listbox', { name: 'Paste as' })
			.getByRole('option', { name: 'Bookmark' })
			.click();
		await expect(block(page, 'bookmark')).toContainText('Tide tables & moons');
		await expect
			.poll(() => workspace.read('content.md'))
			.toContain(`See\n\n[Tide tables & moons](${site.page}`);
		site.close();
	});
});

test.describe('embeds', () => {
	test('should offer an embed for a YouTube address, and load its player at once through the app’s player page', async ({
		page,
		workspace
	}) => {
		await fs.mkdir(path.join(workspace.root, 'content'), { recursive: true });
		await fs.writeFile(
			path.join(workspace.root, 'content/youtube.com QEcGImetsBc.png'),
			png(64, 36)
		);
		await openTitledPage(
			page,
			workspace,
			'Content',
			[
				'Intro',
				'',
				'[A talk about painting](https://www.youtube.com/watch?v=QEcGImetsBc&t=42) {show=embed image="content/youtube.com QEcGImetsBc.png"}',
				''
			].join('\n')
		);
		await newLine(page, 'Intro');
		await paste(editor(page), { 'text/plain': 'https://youtu.be/QEcGImetsBc' });
		const menu = page.getByRole('listbox', { name: 'Paste as' });
		await expect(menu.getByRole('option')).toHaveText([
			'Mention',
			'Bookmark',
			'Embed YouTube video',
			'URL'
		]);
		await page.keyboard.press('Escape');

		// Automatically by default: YouTube's own player loads without a click, through the app's page on 127.0.0.1,
		// and waits for its own play button, as Notion's does
		const video = block(page, 'embed');
		const frame = video.locator('iframe');
		await expect(frame).toHaveAttribute(
			'src',
			/^http:\/\/127\.0\.0\.1:\d+\/youtube\?v=QEcGImetsBc&t=42$/
		);
		await expect(video.locator('img')).toHaveCount(0);
		await expect(frame).toHaveAttribute('sandbox', /allow-scripts/);
		// Its toolbar shows in the frame's top-right corner, as an image's and Notion's do
		await video.locator('.kioku-embed-frame').hover();
		const toolbar = video.getByRole('toolbar', { name: 'Block tools' });
		await expect(toolbar).toHaveCSS('opacity', '1');
		const shown = await box(video.locator('.kioku-embed-frame'));
		const bar = await box(toolbar);
		expect([bar.y - shown.y, shown.x + shown.width - (bar.x + bar.width)]).toEqual([4, 4]);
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

	test('should wait for a click when Kioku settings say so, saying so, and load each embed as asked', async ({
		page,
		workspace
	}) => {
		await fs.mkdir(path.join(workspace.root, 'content'), { recursive: true });
		await fs.writeFile(path.join(workspace.root, 'content/vimeo.com 22439234.png'), png(64, 36));
		await openTitledPage(
			page,
			workspace,
			'Content',
			[
				'https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC {show=embed caption="A song"}',
				'',
				'https://vimeo.com/22439234 {show=embed image="content/vimeo.com 22439234.png" caption="A short film"}',
				''
			].join('\n')
		);
		const song = block(page, 'embed').filter({ hasText: 'A song' });
		const film = block(page, 'embed').filter({ hasText: 'A short film' });
		// Automatically by default: every embed as it comes into view, a video without its poster
		await expect(song.locator('iframe')).toHaveAttribute(
			'src',
			'https://open.spotify.com/embed/track/4uLU6hMCjMI75M1A2tKUQC'
		);
		await expect(film.locator('iframe')).toHaveAttribute(
			'src',
			'https://player.vimeo.com/video/22439234'
		);

		await page.keyboard.press('Meta+Comma');
		const settings = page.getByRole('main', { name: 'Settings: General' });
		await expect(settings.getByText(/^Videos, maps, playlists and other pages/)).toBeVisible();
		await settings.getByRole('combobox', { name: 'Load embeds' }).click();
		await page.getByRole('option', { name: 'On click' }).click();
		await page.reload();
		await sidebar(page).getByRole('treeitem', { name: 'Content', exact: true }).click();

		// Each waits, naming where it comes from, a video over its poster, and a click loads that one, a video
		// playing at once
		await expect(song.getByText('Spotify', { exact: true })).toBeVisible();
		await expect(film.getByText('Vimeo', { exact: true })).toBeVisible();
		await expect
			.poll(() => film.locator('img').evaluate((img: HTMLImageElement) => img.naturalWidth))
			.toBe(64);
		await expect(song.locator('iframe')).toHaveCount(0);
		await song.getByRole('button', { name: 'Play song' }).click();
		await expect(song.locator('iframe')).toBeVisible();
		await expect(film.locator('iframe')).toHaveCount(0);
		await film.getByRole('button', { name: 'Play video' }).click();
		await expect(film.locator('iframe')).toHaveAttribute(
			'src',
			'https://player.vimeo.com/video/22439234?autoplay=1'
		);

		// Its link goes to the setting
		await page.reload();
		await sidebar(page).getByRole('treeitem', { name: 'Content', exact: true }).click();
		await song.getByRole('button', { name: 'Change in Settings' }).click();
		await expect(settings.getByRole('combobox', { name: 'Load embeds' })).toHaveText('On click');
		// The setting's row is highlighted, as when ⌘K lands on it
		await expect(settings.locator('[data-setting="load-embeds"]')).toHaveAttribute(
			'data-highlighted',
			''
		);
	});

	test('should show a web PDF whose site refuses frames in the app’s own viewer, as Notion does, and one it can’t fetch as a placeholder that opens it in the browser', async ({
		page,
		workspace
	}) => {
		const site = await servePdfs();
		await openTitledPage(
			page,
			workspace,
			'Reading',
			[
				`![Refused](${site.origin}/refused.pdf)`,
				`![Framed](${site.origin}/framed.pdf)`,
				`![Gone](${site.origin}/gone.pdf)`,
				''
			].join('\n\n')
		);
		// Fetched by the app and served from its own address, so the viewer shows it where the site's frame stays blank
		const refused = block(page, 'pdf').filter({ hasText: 'Refused' });
		await expect(block(page, 'pdf').nth(0).locator('iframe')).toHaveAttribute(
			'src',
			/^http:\/\/127\.0\.0\.1:\d+\/pdf\/\d+$/
		);
		await expect(refused).toHaveCount(0);
		await expect(block(page, 'pdf').nth(1).locator('iframe')).toHaveAttribute(
			'src',
			`${site.origin}/framed.pdf`
		);
		// What isn't a PDF, such as a page saying it is gone, keeps the placeholder
		const gone = block(page, 'pdf').filter({ hasText: 'Gone' });
		await expect(
			gone.getByText("The site doesn't let other apps show this PDF. It opens in the browser.")
		).toBeVisible();
		await expect(gone.getByRole('button', { name: 'Open in browser' })).toBeVisible();
		await expect(gone.locator('iframe')).toHaveCount(0);
		site.close();
	});

	test('should say an embed loads once back online, and load it then', async ({
		page,
		workspace
	}) => {
		// Offline from the start; the window's own server stays reachable, as only `navigator.onLine` says otherwise
		await page.addInitScript(() => {
			Object.defineProperty(Navigator.prototype, 'onLine', {
				get: () => false,
				configurable: true
			});
		});
		await openTitledPage(
			page,
			workspace,
			'Content',
			[
				'https://vimeo.com/22439234 {show=embed caption="A short film"}',
				'',
				'https://www.google.com/maps/place/Kyoto+Station/@34.985,135.758,17z {show=embed caption="Kyoto Station" height=300}',
				''
			].join('\n')
		);
		const film = block(page, 'embed').filter({ hasText: 'A short film' });
		const map = block(page, 'embed').filter({ hasText: 'Kyoto Station' });
		await expect(
			film.getByText("You're offline. The video plays when you're back online.")
		).toBeVisible();
		await expect(
			map.getByText("You're offline. The map loads when you're back online.")
		).toBeVisible();
		await expect(film.locator('iframe')).toHaveCount(0);

		await page.evaluate(() => {
			Object.defineProperty(Navigator.prototype, 'onLine', {
				get: () => true,
				configurable: true
			});
			window.dispatchEvent(new Event('online'));
		});
		await expect(film.locator('iframe')).toHaveAttribute(
			'src',
			'https://player.vimeo.com/video/22439234'
		);
		await expect(map.locator('iframe')).toBeVisible();
	});
});

test.describe('embeds', () => {
	test('should draw a map as tall as Notion’s for its width until its height is dragged', async ({
		page,
		workspace
	}) => {
		// Offline, so the frame shows its waiting card at its size and no map loads
		await page.addInitScript(() => {
			Object.defineProperty(Navigator.prototype, 'onLine', { get: () => false });
		});
		await openTitledPage(
			page,
			workspace,
			'Content',
			['[Kyoto Station](https://www.google.com/maps/place/Kyoto+Station) {show=embed}', ''].join(
				'\n'
			)
		);
		const frame = block(page, 'embed').locator('.kioku-embed-frame');
		await expect(frame).toBeVisible();
		// Notion's map is 900px tall in its 704px column
		const drawn = await box(frame);
		expect(Math.abs(drawn.height - (drawn.width * 900) / 704)).toBeLessThanOrEqual(2);

		const handle = block(page, 'embed').getByRole('separator', { name: 'Resize height' });
		// The bar at the frame's foot, below the window's edge at first
		await handle.scrollIntoViewIfNeeded();
		await frame.hover();
		const bar = await box(handle);
		await page.mouse.move(bar.x + bar.width / 2, bar.y + bar.height / 2);
		await page.mouse.down();
		await page.mouse.move(bar.x + bar.width / 2, bar.y + bar.height / 2 - 300, { steps: 5 });
		await page.mouse.up();
		await expect
			.poll(() => workspace.read('content.md'))
			.toContain(` {show=embed height=${Math.round(drawn.height - 300)}}`);
	});

	test('should make a video block given a YouTube link the embed of that video, as Notion does', async ({
		page,
		workspace
	}) => {
		await openTitledPage(page, workspace, 'Content', 'Intro\n');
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
			.toContain('\nhttps://youtu.be/QEcGImetsBc {show=embed}\n');
	});

	test('should drag an embed’s width with the pills on its sides, kept centered', async ({
		page,
		workspace
	}) => {
		await openTitledPage(
			page,
			workspace,
			'Content',
			['[A song](https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC) {show=embed}', ''].join(
				'\n'
			)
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

		// The width is the block's attribute, at its line's end
		await expect
			.poll(() => workspace.read('content.md'))
			.toMatch(/\[A song\]\(.*\) \{show=embed width=\d+\}\n$/);
		// Narrower, with as much room on either side
		await expect
			.poll(async () => {
				const narrow = await box(frame);
				const left = narrow.x - column.x;
				const right = column.x + column.width - (narrow.x + narrow.width);
				return [narrow.width < column.width, Math.abs(left - right) <= 2];
			})
			.toEqual([true, true]);
	});

	test('should keep a bookmark’s image on Refresh preview while it is the same, and replace its file once it changed', async ({
		page,
		workspace
	}) => {
		const site = await serveSite();
		await openTitledPage(page, workspace, 'Content', 'Intro\n');
		await newLine(page, 'Intro');
		await paste(editor(page), { 'text/plain': site.page });
		await page
			.getByRole('listbox', { name: 'Paste as' })
			.getByRole('option', { name: 'Bookmark' })
			.click();
		// Named by the host and the image's name, as a file name is written
		const slug = new URL(site.page).hostname.replace(/\./g, '-');
		const first = `content/${slug}-tide-tables.png`;
		await expect.poll(() => workspace.read('content.md')).toContain(`image=${first} `);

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
		expect(await workspace.read('content.md')).toContain(`image=${first} `);
		expect(await workspace.exists(`content/${slug}-tide-tables-2.png`)).toBe(false);

		// A new image: a file of its own, and the one it replaced gone
		site.setImage(png(64, 36));
		await refresh();
		await expect
			.poll(() => workspace.read('content.md'))
			.toContain(`image=content/${slug}-tide-tables-2.png `);
		await expect.poll(() => workspace.exists(first)).toBe(false);
		site.close();
	});
});

/** A site on this Mac with two PDFs, one whose answer refuses every frame and one that any page may frame */
async function servePdfs(): Promise<{ origin: string; close: () => void }> {
	const server = http.createServer((request, response) => {
		const headers: Record<string, string> = { 'Content-Type': 'application/pdf' };
		if (request.url === '/refused.pdf' || request.url === '/gone.pdf') {
			headers['Content-Security-Policy'] = "frame-ancestors 'self'";
		}
		if (request.url === '/gone.pdf') {
			response.writeHead(404, { ...headers, 'Content-Type': 'text/html' });
			response.end('<p>Gone</p>');
			return;
		}
		response.writeHead(200, headers);
		response.end('%PDF-1.4\n%%EOF\n');
	});
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
	const { port } = server.address() as AddressInfo;
	return { origin: `http://127.0.0.1:${String(port)}`, close: () => server.close() };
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
