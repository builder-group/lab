import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

/** A shared project file is someone else's input: nothing in it may run in the window. */

const example = readFileSync(join(import.meta.dirname, '../fixtures/example-van.yadori'), 'utf8');
const MARK = 'window.__ran=(window.__ran||0)+1';

/** The example project with one placed part's pinned drawing replaced */
function projectWithDrawing(drawing: string): string {
	const project = JSON.parse(example) as {
		parts: Record<string, { definition: { art?: string | null; artSvg?: string | null }; origin: { packId: string } | null }>;
		placements: Record<string, { partId: string }>;
	};
	const placed = Object.values(project.placements)[0]?.partId ?? '';
	const part = project.parts[placed];
	if (part == null) {
		throw new Error('The example has no placed part');
	}
	// From a pack this Mac doesn't have, so the file's own copy of the drawing is the one shown
	part.origin = { packId: 'from-a-forum', version: '1.0.0' } as never;
	part.definition.art = 'art/from-a-forum.svg';
	part.definition.artSvg = drawing;
	return JSON.stringify(project);
}

async function start(page: Page): Promise<void> {
	await page.goto('/');
	await page.waitForFunction(() => window.__yadori?.catalog().length > 0 && window.__yadoriCanvas != null);
}

const smuggled: Record<string, string> = {
	'a processing instruction': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><?x ><svg/onload=${MARK}><image href ="x"/onerror=${MARK}>?><rect width="10" height="10"/></svg>`,
	'a comment that closes early as HTML': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><!--><svg/onload=${MARK}><image href ="x"/onerror=${MARK}>--><rect width="10" height="10"/></svg>`,
	'a CDATA section': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><![CDATA[><svg/onload=${MARK}><image href ="x"/onerror=${MARK}>]]><rect width="10" height="10"/></svg>`
};

/** Zooms in on the part, so it draws its live SVG and not a raster, and gives what's on the page time to run */
async function showLive(page: Page): Promise<number> {
	await page.evaluate(() => {
		window.__yadoriCanvas.setCamera({ x: 0, y: -1400, zoom: 3.5 });
	});
	await page.waitForTimeout(1200);
	return page.evaluate(() => (window as unknown as { __ran?: number }).__ran ?? 0);
}

for (const [name, drawing] of Object.entries(smuggled)) {
	test(`should refuse a project with a script smuggled in ${name}`, async ({ page }) => {
		await start(page);
		expect(await page.evaluate((text) => window.__yadori.load(text), projectWithDrawing(drawing))).toBe(false);
		expect(await showLive(page)).toBe(0);
	});
}

test('should draw a file\'s own plain drawing as live nodes', async ({ page }) => {
	await start(page);
	const drawing = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 200"><g id="body"><rect id="from-the-file" width="400" height="200" fill="#123456"/></g></svg>';
	expect(await page.evaluate((text) => window.__yadori.load(text), projectWithDrawing(drawing))).toBe(true);
	await showLive(page);
	await expect.poll(() => page.evaluate(() => document.querySelectorAll('symbol rect[id$="-from-the-file"]').length)).toBe(1);
	expect(await page.evaluate(() => document.querySelector('symbol rect[id$="-from-the-file"]')?.namespaceURI)).toBe('http://www.w3.org/2000/svg');
});

test('should show every other string from a file as text', async ({ page }) => {
	await start(page);
	const hostile = `<img src=x onerror=${MARK}><svg/onload=${MARK}>`;
	const project = JSON.parse(example) as {
		name?: string;
		canvases: { id: string; name: string }[];
		parts: Record<string, { definition: { name: string; brand: string | null; links: { label?: string; url?: string }[] } }>;
		frames: Record<string, { name: string }>;
		notes: Record<string, { text: string; canvasId: string; x: number; y: number }>;
		placements: Record<string, { label: string | null; partId: string }>;
	};
	for (const part of Object.values(project.parts)) {
		part.definition.name = hostile;
	}
	for (const placement of Object.values(project.placements)) {
		placement.label = hostile;
	}
	for (const frame of Object.values(project.frames)) {
		frame.name = hostile;
	}
	for (const canvas of project.canvases) {
		canvas.name = hostile;
	}
	expect(await page.evaluate((text) => window.__yadori.load(text), JSON.stringify(project))).toBe(true);
	await page.evaluate((text) => {
		const canvasId = window.__yadori.document().canvases[0]?.id ?? '';
		window.__yadori.run('note.add', { canvasId, x: 0, y: 0, text });
	}, hostile);
	expect(await showLive(page)).toBe(0);
	await page.keyboard.press('Meta+a');
	await page.waitForTimeout(500);
	expect(await page.evaluate(() => (window as unknown as { __ran?: number }).__ran ?? 0)).toBe(0);
	expect(await page.evaluate(() => document.querySelectorAll('img[src="x"]').length)).toBe(0);
});

test.describe('drawing a drawing', () => {
	const cleaned = (page: Page, svg: string): Promise<string> =>
		page.evaluate(async (text) => {
			const modulePath = '/src/modules/canvas/art.ts';
			const { cleanDrawing } = (await import(/* @vite-ignore */ modulePath)) as { cleanDrawing: (source: Element) => Element | null };
			const clean = cleanDrawing(new DOMParser().parseFromString(text, 'image/svg+xml').documentElement);
			return clean != null ? new XMLSerializer().serializeToString(clean) : '';
		}, svg);

	test('should keep a plain drawing whole', async ({ page }) => {
		await start(page);
		const result = await cleaned(page, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><defs><linearGradient id="g"><stop offset="0" stop-color="#fff"/></linearGradient></defs><g id="body"><rect width="10" height="10" fill="url(#g)"/></g><use href="#body"/></svg>');
		for (const piece of ['viewBox="0 0 10 10"', 'linearGradient', 'stop-color="#fff"', 'id="body"', 'fill="url(#g)"', 'href="#body"']) {
			expect(result).toContain(piece);
		}
	});

	test('should hold even for what validation missed: only what is on the list reaches the page', async ({ page }) => {
		await start(page);
		const result = await cleaned(
			page,
			`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 10 10" onload="mark()">
				<?x ><svg/onload=mark()>?><!--><svg/onload=mark()>--><![CDATA[><svg/onload=mark()>]]>
				<script>mark()</script><style>*{display:none}</style><foreignObject><div/></foreignObject>
				<a xlink:href="javascript:mark()"><rect/></a><image href="https://example.com/a.png"/><set attributeName="x" to="1"/>
				<rect width="1" onclick="mark()" style="fill:red" fill="url(https://example.com/a)" stroke="u\\72l(x)"/>
				<use xlink:href="https://example.com/a.svg#b"/>
				<g xmlns="http://www.w3.org/1999/xhtml"/>
			</svg>`
		);
		for (const gone of ['onload', 'mark', '<?', '<!', 'script', 'style', 'foreignObject', '<a', '<image', '<set', 'example.com', 'xhtml', '72l']) {
			expect(result).not.toContain(gone);
		}
		expect(result).toContain('<rect');
		expect(result).toContain('width="1"');
		expect(result).toContain('<use');
	});

	test('should run nothing when a drawing bypasses validation and reaches the canvas', async ({ page }) => {
		await start(page);
		// A pack is the one place the canvas takes a drawing that hasn't passed parse_project in the browser
		await page.evaluate(
			({ text, mark }) => {
				const packs = window.__yadori.catalog().map((pack) => ({ ...pack, art: { ...pack.art } }));
				for (const pack of packs) {
					for (const path of Object.keys(pack.art)) {
						pack.art[path] = text.replace('MARK', mark);
					}
				}
				window.__yadori.setPacks(packs);
			},
			{ text: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><?x ><svg/onload=MARK>?><rect id="kept" width="100" height="100"/></svg>', mark: MARK }
		);
		await page.getByTestId('start-from-example').click();
		await expect.poll(() => page.evaluate(() => Object.keys(window.__yadori.document().placements).length)).toBeGreaterThan(8);
		expect(await showLive(page)).toBe(0);
		await expect.poll(() => page.evaluate(() => document.querySelectorAll('symbol rect[id$="-kept"]').length)).toBeGreaterThan(0);
	});
});

test.describe('a link from a file', () => {
	/** The example with one part's links set, selected so its details show */
	async function showPartWithLink(page: Page, url: string): Promise<void> {
		await start(page);
		const project = JSON.parse(example) as { parts: Record<string, { definition: { links: { title: string; url: string }[] } }>; placements: Record<string, { partId: string }> };
		const placed = Object.entries(project.placements)[0];
		const part = project.parts[placed?.[1].partId ?? ''];
		if (part != null) {
			part.definition.links = [{ title: 'From the file', url }];
		}
		expect(await page.evaluate((text) => window.__yadori.load(text), JSON.stringify(project))).toBe(true);
		await page.evaluate((id) => {
			window.__yadoriCanvas.select([{ kind: 'placement', id }]);
		}, placed?.[0] ?? '');
	}

	test('should open a web link in a browser of its own, without leaving the app', async ({ page, context }) => {
		await showPartWithLink(page, 'https://example.com/from-the-file');
		const link = page.getByRole('link', { name: /From the file/ });
		await expect(link).toBeVisible();
		await context.route('https://example.com/**', (route) => route.fulfill({ body: 'ok' }));
		const opened = context.waitForEvent('page');
		const before = page.url();
		await link.click();
		expect((await opened).url()).toContain('example.com/from-the-file');
		expect(page.url()).toBe(before);
	});

	test('should show anything but a web link as words that do nothing', async ({ page }) => {
		await showPartWithLink(page, `javascript:${MARK}`);
		await expect(page.getByText('From the file')).toBeVisible();
		await expect(page.getByRole('link', { name: /From the file/ })).toHaveCount(0);
		await page.getByText('From the file').click();
		expect(await page.evaluate(() => (window as unknown as { __ran?: number }).__ran ?? 0)).toBe(0);
	});
});
