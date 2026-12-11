import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { expect, expectStill, settled, sidebar, test, windowTabs } from '../test';

/**
 * A stand-in for Notion's API, answering from `fixtures/notion-api` the way `kioku notion-record` records answers.
 * The bridge talks to it through `KIOKU_NOTION_API_URL`, set in playwright.config.ts, which a debug build only
 * takes for a local address, and keeps the secret in memory instead of the Keychain then.
 */
class FakeNotion {
	/** Each request by its key, or a file's path, with the secret it came with */
	readonly requests: { key: string; authorization: string | undefined }[] = [];
	private server: http.Server | null = null;
	private answers = new Map<string, TExchange>();
	// From which request on answers are held, see `hold`, and the held ones' answers, oldest first
	private heldFrom: number | null = null;
	private held: (() => void)[] = [];

	/**
	 * Holds the answers to requests after the next `count` until `release`, so an import still runs while the test
	 * follows it, such as stopping it halfway, however fast or slow the machine
	 */
	hold(count: number): void {
		this.heldFrom = this.requests.length + count;
	}

	/** Answers the oldest request held, if one is, and holds the rest */
	answerOne(): void {
		this.held.shift()?.();
	}

	/** Answers what `hold` held, and every request from now on at once */
	release(): void {
		this.heldFrom = null;
		for (const answer of this.held.splice(0)) {
			answer();
		}
	}

	async start(port: number): Promise<void> {
		const text = await fs.readFile(
			path.join(import.meta.dirname, '..', 'fixtures', 'notion-api', 'exchanges.json'),
			'utf8'
		);
		for (const exchange of JSON.parse(text) as TExchange[]) {
			const query = new URLSearchParams(exchange.query ?? {});
			this.answers.set(key(exchange.method, exchange.path, query, exchange.body), exchange);
		}
		const base = `http://127.0.0.1:${port}`;
		this.server = http.createServer((request, response) => {
			let body = '';
			request.on('data', (chunk: Buffer) => (body += chunk.toString()));
			request.on('end', () => {
				const url = new URL(request.url ?? '/', base);
				const isApi = url.pathname.startsWith('/v1/');
				const parsed: unknown = body === '' ? undefined : JSON.parse(body);
				const asked = isApi
					? key(request.method ?? 'GET', url.pathname, url.searchParams, parsed)
					: url.pathname;
				const isHeld = this.heldFrom != null && this.requests.length >= this.heldFrom;
				this.requests.push({ key: asked, authorization: request.headers.authorization });
				const answer = (): void => {
					if (!isApi) {
						response.end(Buffer.from('89504e47', 'hex'));
						return;
					}
					const exchange = this.answers.get(asked);
					const status = exchange?.error?.status ?? (exchange == null ? 404 : 200);
					const answer = exchange?.response ??
						exchange?.error ?? { code: 'object_not_found', message: 'Not found' };
					const text = JSON.stringify(answer)
						.replaceAll('https://prod-files-secure.s3.us-west-2.amazonaws.com/', `${base}/s3/`)
						.replaceAll('https://www.notion.so/images/', `${base}/images/`);
					response.writeHead(status, { 'Content-Type': 'application/json' });
					response.end(text);
				};
				if (isHeld) {
					this.held.push(answer);
				} else {
					answer();
				}
			});
		});
		await new Promise<void>((resolve) => this.server?.listen(port, '127.0.0.1', resolve));
	}

	async stop(): Promise<void> {
		// A test that failed while answers were held leaves them waiting, which would keep the server open
		this.release();
		await new Promise<void>((resolve) => this.server?.close(() => resolve()));
	}
}

interface TExchange {
	method: string;
	path: string;
	query?: Record<string, string>;
	body?: unknown;
	response?: unknown;
	error?: { status: number; code: string; message: string };
}

/** The request's key as Rust's `Request::key` makes it: without `page_size`, with keys in order */
function key(method: string, pathname: string, query: URLSearchParams, body: unknown): string {
	const pairs = [...query.entries()]
		.filter(([name]) => name !== 'page_size')
		.map(([name, value]) => `${name}=${value}`)
		.sort();
	let out = `${method} ${pathname}${pairs.length > 0 ? `?${pairs.join('&')}` : ''}`;
	if (method === 'POST') {
		const { page_size: _, ...rest } = (body ?? {}) as Record<string, unknown>;
		out += ` ${canonical(rest)}`;
	}
	return out;
}

function canonical(value: unknown): string {
	if (Array.isArray(value)) {
		return `[${value.map(canonical).join(',')}]`;
	}
	if (value != null && typeof value === 'object') {
		const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
			a < b ? -1 : 1
		);
		return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`;
	}
	return JSON.stringify(value);
}

// Matches playwright.config.ts
// eslint-disable-next-line turbo/no-undeclared-env-vars
const PORT = Number(process.env['KIOKU_E2E_PORT'] ?? '1462') + 2;
const SECRET = 'secret_e2e_never_written';

test.describe.serial('import from Notion through the API', () => {
	const notion = new FakeNotion();
	test.beforeAll(async () => notion.start(PORT));
	test.afterAll(async () => notion.stop());

	test('should import with a secret given once, and resume a stopped import', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await page.keyboard.press('Meta+k');
		await page
			.getByRole('dialog', { name: 'Search' })
			.getByRole('textbox', { name: 'Search pages or type a command' })
			.fill('Import from Notion');
		await page.getByRole('option', { name: /^Import from Notion/ }).click();

		const dialog = page.getByRole('dialog', { name: 'Import from Notion' });
		await expect(dialog.getByRole('button', { name: 'From Notion (API)' })).toBeVisible();
		// The workspace has pages of its own, which Notion's go in beside, so a new workspace is offered first
		await expect(dialog.getByRole('note')).toHaveText(
			/^This workspace already has \d+ pages, and Notion's pages go in beside them\./
		);
		await expect(dialog.getByRole('button', { name: 'New workspace…' })).toBeVisible();
		// The sheet keeps one size across its two sources, so its switch never jumps, as a native sheet's tabs
		const api = dialog.getByRole('button', { name: 'From Notion (API)' });
		await expectStill(page, { dialog, switch: api }, async () => {
			await dialog.getByRole('button', { name: 'From an export' }).click();
			await expect(dialog.getByRole('button', { name: 'Choose the export…' })).toBeVisible();
		});
		await api.click();
		// The bridge keeps a secret given for as long as it runs, so this test run again finds the one given before
		await settled(page);
		const another = dialog.getByRole('button', { name: 'Use another secret' });
		if (await another.isVisible()) {
			await another.click();
		}
		// Answers held, so the import is still reading when stopped
		notion.hold(6);
		await dialog.getByRole('textbox', { name: 'Integration secret' }).fill(SECRET);
		await dialog.getByRole('button', { name: 'Import' }).click();
		await expect(dialog.getByRole('status', { name: 'Import progress' })).toBeVisible();
		await expect.poll(() => notion.requests.length).toBeGreaterThan(6);
		await dialog.getByRole('button', { name: 'Stop' }).click();
		// Taken, so what the held answers bring is the last before it stops
		await expect(dialog.getByRole('button', { name: 'Stop' })).toBeDisabled();
		notion.release();
		await expect(dialog.getByRole('button', { name: 'Resume' })).toBeVisible({ timeout: 15_000 });
		await expect(dialog.getByText(/^Stopped after \d+ pages/)).toBeVisible();
		expect(await workspace.exists('life-hub.md')).toBe(false);
		// Resuming goes on where the import went, so the note is gone
		await expect(dialog.getByRole('note')).toHaveCount(0);

		// The secret is kept: resuming asks only for what the first run didn't get
		const asked = new Set(notion.requests.map((r) => r.key));
		const before = notion.requests.length;
		await expect(dialog.getByRole('textbox', { name: 'Integration secret' })).toHaveCount(0);
		await dialog.getByRole('button', { name: 'Resume' }).click();
		await expect(dialog.getByText('Imported 4 pages, 8 databases and 12 rows.')).toBeVisible({
			timeout: 30_000
		});
		const again = notion.requests.slice(before).filter((r) => asked.has(r.key));
		// Only requests on their way when the stop came are asked again
		expect(again.length).toBeLessThanOrEqual(3);
		await dialog.getByRole('button', { name: 'Done' }).click();

		for (const request of notion.requests) {
			const isApi = request.key.includes(' /v1/');
			expect(request.authorization, request.key).toBe(isApi ? `Bearer ${SECRET}` : undefined);
		}
		expect(workspace.versions()[0]).toBe('Import from Notion');
		const nav = sidebar(page);
		await expect(nav.getByText('Life Hub', { exact: true }).first()).toBeVisible();
		const lifeHub = await workspace.read('life-hub.md');
		expect(lifeHub).toContain(':::toggle Plans {heading=2}');
		expect(lifeHub).toContain('> [!note] {background=green icon=🌱}');
		expect(lifeHub).toContain('[[life-hub/weekly-review|the review]]');
		expect(lifeHub).not.toContain(SECRET);
		const tasks = await workspace.read('life-hub/tasks/database.yaml');
		expect(tasks).toContain('in_group: doing');
	});

	test('should show the import’s phase and count at the sidebar’s foot with its dialog closed, also after a reload', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await page.keyboard.press('Meta+k');
		await page
			.getByRole('dialog', { name: 'Search' })
			.getByRole('textbox', { name: 'Search pages or type a command' })
			.fill('Import from Notion');
		await page.getByRole('option', { name: /^Import from Notion/ }).click();
		const dialog = page.getByRole('dialog', { name: 'Import from Notion' });
		const secret = dialog.getByRole('textbox', { name: 'Integration secret' });
		// The bridge asks for no secret once it was given one, by a test run before this one
		await expect(dialog).toBeVisible();
		await settled(page);
		// Answers held, so the import runs until the test has followed it
		notion.hold(3);
		if (await secret.isVisible()) {
			await secret.fill(SECRET);
		}
		// A Mac sheet: Cancel beside Import at its foot, no × at its top
		await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeVisible();
		await expect(dialog.getByRole('button', { name: 'Close' })).toHaveCount(0);
		await dialog.getByRole('button', { name: 'Import' }).click();
		await expect(dialog.getByRole('status', { name: 'Import progress' })).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(dialog).toBeHidden();

		// One calm line while it runs, with how far it is. The import tells how far it is at most every quarter second,
		// as answers come, so they come one at a time until it told
		const line = sidebar(page).getByRole('status', { name: /^Importing from Notion/ });
		await expect(async () => {
			notion.answerOne();
			await expect(line).toHaveAccessibleName(/^Importing from Notion · \d+/, { timeout: 1000 });
		}).toPass();
		await page.reload();
		await expect(line).toHaveAccessibleName(/^Importing from Notion · \d+/);

		await line.click();
		await expect(dialog.getByRole('status', { name: 'Import progress' })).toBeVisible();
		notion.release();
		await dialog.getByRole('button', { name: 'Continue in background' }).click();
		await expect(dialog).toBeHidden();
		await expect(line).toBeHidden({ timeout: 30_000 });

		// Its end is told with its dialog closed, also after the reload, with the report a click away
		const toast = page.getByRole('dialog').filter({ hasText: 'Imported from Notion' });
		await expect(toast).toContainText('4 pages, 8 databases and 12 rows');
		await toast.getByRole('button', { name: 'Open report' }).click();
		await settled(page);
		await expect(windowTabs(page).filter({ hasText: 'Imported from Notion' })).toHaveAttribute(
			'aria-selected',
			'true'
		);
		await expect
			.poll(() => workspace.versions()[0], { timeout: 10_000 })
			.toBe('Import from Notion');
	});
});
