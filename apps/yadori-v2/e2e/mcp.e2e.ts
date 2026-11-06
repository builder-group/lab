import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server, type Socket } from 'node:net';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { expect, test, type Page } from '@playwright/test';
import { APP_ROOT, isPng, McpClient, realPart, shortTemporaryFolder, YADORI_BIN } from './mcp-client';

// The real `yadori mcp` process, a real Unix socket, and the real app's tool code and core in Chrome. Only Tauri's event
// bridge is replaced, by the small host below. `mcp-tauri.e2e.ts` covers that bridge in the real desktop app.

interface TTestHost {
	server: Server;
	clients: string[];
	sockets: Set<Socket>;
}

/** Speaks the app's socket, and runs each call in the page */
function startTestHost(page: Page, socketPath: string): Promise<TTestHost> {
	const host: TTestHost = { server: createServer(), clients: [], sockets: new Set() };
	host.server.on('connection', (socket) => {
		host.sockets.add(socket);
		createInterface({ input: socket }).on('line', (line) => {
			void (async () => {
				const request = JSON.parse(line) as { id: number; tool: string; client: string | null; arguments: unknown };
				if (request.tool === '__presence') {
					host.clients.push(request.client ?? '');
					socket.write(`${JSON.stringify({ id: request.id, content: [], isError: false })}\n`);
					return;
				}
				const reply = await page.evaluate(({ tool, args, client }) => window.__yadoriMcp.answer(tool, args, client), { tool: request.tool, args: request.arguments, client: request.client });
				socket.write(`${JSON.stringify({ id: request.id, ...reply })}\n`);
			})();
		});
	});
	return new Promise((resolve) => {
		host.server.listen(socketPath, () => {
			resolve(host);
		});
	});
}

function stopTestHost(host: TTestHost): Promise<void> {
	for (const socket of host.sockets) {
		socket.destroy();
	}
	return new Promise((resolve) => {
		host.server.close(() => {
			resolve();
		});
	});
}

/** A browser has no user's pack folder, so the same files reach the page over its pack index */
async function serveUserPack(page: Page, userPacks: string): Promise<void> {
	const folder = join(userPacks, 'my-parts');
	const list = (name: string): string[] => (existsSync(join(folder, name)) ? readdirSync(join(folder, name)).map((file) => `${name}/${file}`) : []);
	await page.route('**/packs/index.json', async (route) => {
		const response = await route.fetch();
		const index = (await response.json()) as { packs: { folder: string; files: string[] }[] };
		if (existsSync(join(folder, 'pack.json'))) {
			index.packs.push({ folder: 'my-parts', files: ['pack.json', 'port-kinds.json', ...list('parts'), ...list('art')] });
		}
		await route.fulfill({ response, json: index });
	});
	await page.route('**/packs/my-parts/**', async (route) => {
		const path = new URL(route.request().url()).pathname.replace('/packs/my-parts/', '');
		await route.fulfill({ body: readFileSync(join(folder, path), 'utf8') });
	});
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- The document is JSON, and this test reads into it freely
const documentOf = (page: Page): Promise<any> => page.evaluate(() => window.__yadori.document());

test.describe.configure({ mode: 'serial', timeout: 240_000 });

test.beforeAll(() => {
	execFileSync('cargo', ['build', '-p', 'yadori-v2', '--quiet'], { cwd: APP_ROOT, stdio: 'inherit' });
});

test('should say where ports land as the canvas has them, route around parts, and refuse what it does not take', async ({ page }) => {
	const temporary = shortTemporaryFolder();
	const socketPath = join(temporary, 's.sock');
	await page.goto('/');
	await page.waitForFunction(() => window.__yadoriMcp != null && window.__yadori.catalog().length > 0);
	const host = await startTestHost(page, socketPath);
	const client = new McpClient(YADORI_BIN, { YADORI_MCP_SOCKET: socketPath, YADORI_USER_PACKS: join(temporary, 'packs') });

	try {
		await client.initialize('claude-code');

		// MARK: - A misspelled argument fails, here and on a read
		const misspelled = await client.tool('get_state', { includes: ['runs'] });
		expect(misspelled.isError).toBe(true);
		expect(misspelled.content[0]?.text).toContain('`includes`');
		expect((await client.tool('run_command', { name: 'selection.set', input: { items: [] }, labels: 'x' })).isError).toBe(true);

		// MARK: - True size, a dashed box with a drawing, turned, and the Catalog says the same before placing
		const parts = ['electrical-eu/victron-lynx-power-in', 'water-eu/l-port-valve', 'electrical-eu/junction-stud-5-16', 'gas-diesel/truma-combi-d'];
		const edit = await client.json('run_command', {
			commands: parts.flatMap((partId, index) => [
				{ name: 'catalog.add', input: { partId, id: `part-${String(index)}`, place: { id: `plain-${String(index)}`, x: index * 700, y: 0 } } },
				{ name: 'catalog.add', input: { partId, id: `part-${String(index)}`, place: { id: `turned-${String(index)}`, x: index * 700, y: 900, rotation: 1 } } }
			])
		});
		expect(edit.changed.placements.added).toHaveLength(parts.length * 2);

		const state = await client.json('get_state', { include: ['placements'], limit: 100 });
		const drawn = await page.evaluate(async () => {
			const geometry = (await import(/* @vite-ignore */ `${'/src/modules/canvas/geometry.ts'}`)) as typeof import('../src/modules/canvas/geometry');
			const scene = window.__yadoriCanvas.scene;
			return Object.fromEntries(
				(scene?.placements ?? []).map((item) => [
					item.id,
					{
						box: geometry.placementBox(item.placement, item.shape, 1),
						ports: item.shape.ports.map((port) => ({ id: port.port.id, ...geometry.placementPoint(item.placement, item.shape, 1, port), side: geometry.sideOfPort(item.placement, item.shape, port) }))
					}
				])
			);
		});
		expect(state.placements.items).toHaveLength(parts.length * 2);
		for (const item of state.placements.items) {
			const expected = drawn[item.id];
			expect(item.box.width).toBeCloseTo(expected?.box.width ?? 0, 1);
			expect(item.box.height).toBeCloseTo(expected?.box.height ?? 0, 1);
			for (const port of item.ports) {
				const shown = expected?.ports.find((candidate: { id: string }) => candidate.id === port.id);
				expect(port.x, `${item.id as string} ${port.id as string} x`).toBeCloseTo(shown?.x ?? Number.NaN, 1);
				expect(port.y, `${item.id as string} ${port.id as string} y`).toBeCloseTo(shown?.y ?? Number.NaN, 1);
				expect(port.side, `${item.id as string} ${port.id as string} side`).toBe(shown?.side);
			}
		}
		const found = await client.json('search_catalog', { id: 'water-eu/l-port-valve' });
		const plain = state.placements.items.find((item: { id: string }) => item.id === 'plain-1');
		expect(found.shape.width).toBeCloseTo(plain.box.width, 1);
		expect(found.shape.ports[0].x + plain.x).toBeCloseTo(plain.ports.find((port: { id: string }) => port.id === found.shape.ports[0].id).x, 1);

		// MARK: - A route around what stands between, saved, so it stays
		const ends = await client.json('get_state', { include: ['placements'], ids: ['plain-0', 'plain-2', 'plain-1'] });
		const portOf = (id: string): { placementId: string; portId: string } => ({ placementId: id, portId: ends.placements.items.find((item: { id: string }) => item.id === id).ports[0].id });
		await client.json('run_command', {
			commands: [
				{ name: 'placement.move', input: { id: 'plain-1', x: 450, y: 0 } },
				{ name: 'run.add', input: { id: 'around', canvasId: 'canvas-1', conductors: [{ a: portOf('plain-0'), b: portOf('plain-2') }] } },
				{ name: 'run.reroute', input: { ids: ['around'] } }
			]
		});
		const run = (await documentOf(page)).runs['around'];
		expect(run.route.length).toBeGreaterThan(2);
		expect(run.length.metres).toBeGreaterThan(0);
		const valve = (await client.json('get_state', { include: ['placements'], ids: ['plain-1'] })).placements.items[0].box;
		for (let index = 0; index < run.route.length - 1; index++) {
			const [a, b] = [run.route[index], run.route[index + 1]];
			const isOver = Math.max(a.x, b.x) > valve.x && Math.min(a.x, b.x) < valve.x + valve.width && Math.max(a.y, b.y) > valve.y && Math.min(a.y, b.y) < valve.y + valve.height;
			expect(isOver).toBe(false);
		}
	} finally {
		client.close();
		await stopTestHost(host);
		rmSync(temporary, { recursive: true, force: true });
	}
});

test('should connect, edit, undo and add a real part from a scripted client', async ({ page }) => {
	const temporary = shortTemporaryFolder();
	const socketPath = join(temporary, 's.sock');
	const userPacks = join(temporary, 'packs');
	mkdirSync(userPacks);
	const shots = join(APP_ROOT, '.local/e2e');
	mkdirSync(shots, { recursive: true });

	const errors: string[] = [];
	page.on('pageerror', (error) => errors.push(error.message));
	await serveUserPack(page, userPacks);
	await page.goto('/');
	await page.waitForFunction(() => window.__yadoriMcp != null && window.__yadori.catalog().length > 0);

	const host = await startTestHost(page, socketPath);
	const client = new McpClient(YADORI_BIN, { YADORI_MCP_SOCKET: socketPath, YADORI_USER_PACKS: userPacks });

	try {
		// MARK: - Hello
		const hello = await client.initialize('claude-code');
		expect((hello['serverInfo'] as { name: string }).name).toBe('yadori');
		expect(hello['instructions']).toContain('selection');
		const listed = (await client.request('tools/list'))['result'] as { tools: { name: string }[] };
		expect(listed.tools.map((tool) => tool.name)).toEqual(['get_guide', 'get_state', 'list_commands', 'run_command', 'check', 'suggest', 'simulate', 'search_catalog', 'add_part', 'preview']);
		await expect.poll(() => host.clients).toContain('claude-code');

		const guide = await client.tool('get_guide', { topic: 'add-part' });
		expect(guide.content[0]?.text).toContain('datasheet');

		const commands = await client.json('list_commands');
		expect(commands.commands.map((command: { name: string }) => command.name)).toContain('placement.add');

		const empty = await client.json('get_state');
		expect(empty.project.source).toBe('open app');
		expect(empty.project.counts.placements).toBe(0);

		// MARK: - A command, shown in the window
		const edit = await client.json('run_command', {
			label: 'Add the battery',
			commands: [{ name: 'catalog.add', input: { partId: 'electrical-eu/victron-lifepo4-12-100-smart', id: 'battery', place: { id: 'battery-1', x: 100, y: 100 } } }]
		});
		expect(edit.changed.placements.added).toEqual(['battery-1']);
		expect(edit.undo.label).toBe('Add the battery');
		expect((await documentOf(page)).placements['battery-1'].x).toBe(100);
		await expect(page.locator('[data-placement]')).toHaveCount(1);
		await expect(page.getByTestId('agent-pill')).toContainText('Add the battery');
		await expect(page.getByTestId('agent-pill')).toContainText('Claude Code');
		await expect(page.locator('[data-agent-flash]')).toHaveCount(1);
		await page.screenshot({ path: join(shots, 'mcp-edit.png') });
		await expect(page.locator('[data-agent-flash]')).toHaveCount(0, { timeout: 3000 });

		// MARK: - A bad command changes nothing and shows the shape
		const bad = await client.tool('run_command', { name: 'placement.move', input: { id: 'battery-1', x: 'left', y: 0 } });
		expect(bad.isError).toBe(true);
		const failure = JSON.parse(bad.content[0]?.text ?? '{}');
		expect(failure.code).toBe('invalid-input');
		expect(failure.inputSchema.properties.x.type).toBe('number');
		expect((await documentOf(page)).placements['battery-1'].x).toBe(100);

		// MARK: - Selection is "this"
		await client.json('run_command', { name: 'selection.set', input: { items: [{ kind: 'placement', id: 'battery-1' }] } });
		const selected = await client.json('get_state', { include: ['selection'] });
		expect(selected.selection.items[0].name).toBe('Victron LiFePO4 12.8V/100Ah Smart');
		expect(selected.selection.items[0].ports.map((port: { id: string }) => port.id)).toEqual(['b-pos', 'b-neg', 'bms']);

		// MARK: - Undo and redo
		const undone = await client.json('run_command', { name: 'edit.undo' });
		expect(undone.undid).toBe('Add the battery');
		expect((await documentOf(page)).placements).toEqual({});
		await expect(page.locator('[data-placement]')).toHaveCount(0);
		const redone = await client.json('run_command', { name: 'edit.redo' });
		expect(redone.redid).toBe('Add the battery');
		expect(Object.keys((await documentOf(page)).placements)).toEqual(['battery-1']);

		// MARK: - The pill's Undo takes back the last edit, once
		await client.json('run_command', { name: 'placement.move', input: { id: 'battery-1', x: 200, y: 100 }, label: 'Move the battery' });
		await page.getByTestId('agent-undo').click();
		expect((await documentOf(page)).placements['battery-1'].x).toBe(100);
		await expect(page.getByTestId('agent-undo')).toHaveCount(0);

		// MARK: - The checks read the app's project
		const checks = await client.json('check');
		expect(checks.notice).toContain('not a statement');
		expect(checks.summary.error).toBe(0);
		expect(await client.json('suggest')).toHaveProperty('suggestions');
		const simulated = await client.json('simulate', { on: ['battery-1'] });
		expect(simulated.scenario.isTrial).toBe(true);
		expect((await documentOf(page)).scenario.on).toEqual([]);

		// MARK: - A bad part is rejected with what to fix, and nothing is written
		const { part, svg, portKinds } = realPart();
		const rejected = await client.tool('add_part', {
			part: { ...part, body: { ...part['body'], width: { value: 200, unit: 'mm', source: null } }, brand: undefined, ports: [{ ...part['ports'][0], x: 900 }] },
			svg: svg.replace('</svg>', '<text>Victron</text></svg>'),
			portKinds
		});
		expect(rejected.isError).toBe(true);
		const problems = JSON.parse(rejected.content[0]?.text ?? '{}').issues as { code: string; fix?: string }[];
		const codes = problems.map((problem) => problem.code);
		for (const code of ['unknown-not-explicit', 'fact-not-sourced', 'art-view-box-mismatch', 'art-text', 'port-outside-body']) {
			expect(codes).toContain(code);
		}
		expect(problems.find((problem) => problem.code === 'art-view-box-mismatch')?.fix).toContain('viewBox="0 0 200 46"');
		expect(existsSync(join(userPacks, 'my-parts'))).toBe(false);

		const unknownKind = await client.tool('add_part', { part: { ...part, ports: part['ports'].map((port: object) => ({ ...port, kind: 'made-up-kind' })) }, svg });
		expect(JSON.parse(unknownKind.content[0]?.text ?? '{}').issues[0].code).toBe('unknown-port-kind');

		// MARK: - Looking at the drawing before submitting it
		const look = await client.tool('preview', { svg, ports: part['ports'], width: 1200 });
		expect(look.isError).toBe(false);
		expect(isPng(look.content[0]?.data)).toBe(true);
		writeFileSync(join(shots, 'mcp-part-preview.png'), Buffer.from(look.content[0]?.data ?? '', 'base64'));

		// MARK: - A real part, in the Catalog at once
		const added = await client.json('add_part', { part, svg, portKinds });
		expect(added.partId).toBe('my-parts/victron-smartshunt-500a');
		expect(added.inCatalog).toBe(true);
		expect(added.isAppOpen).toBe(true);
		expect(added.look.isTrueScale).toBe(true);
		expect(existsSync(join(userPacks, 'my-parts/parts/victron-smartshunt-500a.json'))).toBe(true);
		expect(existsSync(join(userPacks, 'my-parts/art/victron-smartshunt-500a.svg'))).toBe(true);
		const inPage = await page.evaluate(() => window.__yadori.catalog().flatMap((pack) => pack.parts.map((candidate) => candidate.id)));
		expect(inPage).toContain('my-parts/victron-smartshunt-500a');
		await expect(page.getByTestId('agent-pill')).toContainText('Victron SmartShunt 500 A');

		const found = await client.json('search_catalog', { query: 'smartshunt' });
		expect(found.parts[0].id).toBe('my-parts/victron-smartshunt-500a');
		expect(found.parts[0].widthMm).toBe(120);
		const kinds = await client.json('search_catalog', { isPortKindsListed: true });
		expect(kinds.kinds.map((kind: { id: string }) => kind.id)).toContain('ve-direct');

		// MARK: - On the canvas, connected, and in the checks
		const placed = await client.json('run_command', {
			label: 'Add the shunt',
			commands: [
				{ name: 'catalog.add', input: { partId: 'my-parts/victron-smartshunt-500a', id: 'shunt', place: { id: 'shunt-1', x: 500, y: 120 } } },
				{ name: 'run.add', input: { id: 'battery-to-shunt', canvasId: 'canvas-1', conductors: [{ a: { placementId: 'battery-1', portId: 'b-neg' }, b: { placementId: 'shunt-1', portId: 'battery' } }] } }
			]
		});
		expect(placed.changed.runs.added).toEqual(['battery-to-shunt']);
		const project = await documentOf(page);
		expect(project.parts.shunt.origin.packId).toBe('my-parts');
		expect(project.parts.shunt.definition.body.width.value).toBe(120);

		const byName = await client.json('get_state', { include: ['parts'], query: 'smartshunt' });
		expect(byName.parts.total).toBe(1);

		const asPart = await client.tool('preview', { partId: 'shunt' });
		expect(isPng(asPart.content[0]?.data)).toBe(true);
		// A shape styled by a class, in the world group where the canvas draws, under a camera that's been moved. The image
		// must show it framed where it really is, so a blank capture can't pass.
		await page.getByTestId('canvas').hover();
		await page.mouse.wheel(40, 30);
		await page.evaluate(() => {
			const style = document.createElement('style');
			style.textContent = '.capture-probe { fill: rgb(255, 0, 0); }';
			document.head.append(style);
			const probe = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
			for (const [name, value] of Object.entries({ x: '100', y: '100', width: '300', height: '200', class: 'capture-probe' })) {
				probe.setAttribute(name, value);
			}
			document.querySelector('[data-testid="canvas-world"]')?.append(probe);
		});
		const canvas = await client.tool('preview', { ids: ['battery-1'], width: 420 });
		expect(isPng(canvas.content[0]?.data)).toBe(true);
		writeFileSync(join(shots, 'mcp-canvas-preview.png'), Buffer.from(canvas.content[0]?.data ?? '', 'base64'));
		const pixels = await page.evaluate(async (data) => {
			const image = new Image();
			image.src = `data:image/png;base64,${data}`;
			await image.decode();
			const surface = document.createElement('canvas');
			surface.width = image.width;
			surface.height = image.height;
			const context = surface.getContext('2d');
			context?.drawImage(image, 0, 0);
			const at = (x: number, y: number): number[] => [...(context?.getImageData(x, y, 1, 1).data ?? [])].slice(0, 3);
			return { size: [image.width, image.height], inside: at(210, 160), margin: at(10, 10) };
		}, canvas.content[0]?.data ?? '');
		expect(pixels.size).toEqual([420, 302]);
		expect(pixels.inside).toEqual([255, 0, 0]);
		expect(pixels.margin).not.toEqual([255, 0, 0]);

		// MARK: - The app goes away
		await stopTestHost(host);
		const closed = await client.tool('run_command', { name: 'edit.undo' });
		expect(closed.isError).toBe(true);
		expect(closed.content[0]?.text).toContain("Yadori isn't open");
		const readClosed = await client.tool('get_state');
		expect(readClosed.content[0]?.text).toContain('pass `file`');
		const fileState = await client.json('get_state', { file: join(APP_ROOT, 'fixtures/example-van.yadori') });
		expect(fileState.project.source).toBe('file');
		const fileChecks = await client.json('check', { file: join(APP_ROOT, 'fixtures/example-van.yadori'), severity: ['not-verified'] });
		expect(fileChecks.total).toBeGreaterThan(0);
		expect((await client.json('search_catalog', { query: 'smartshunt' })).total).toBe(2);
		const closedAdd = await client.json('add_part', { part: { ...part, id: 'second-shunt' }, svg, portKinds, validateOnly: true });
		expect(closedAdd.isWritten).toBe(false);
		const written = await client.json('add_part', { part: { ...part, id: 'second-shunt' }, svg, portKinds });
		expect(written.isAppOpen).toBe(false);
		expect(written.inCatalog).toBe(false);
		expect(existsSync(join(userPacks, 'my-parts/parts/second-shunt.json'))).toBe(true);

		expect(errors).toEqual([]);
		expect(client.stderr.join('')).toBe('');
	} finally {
		client.close();
		rmSync(temporary, { recursive: true, force: true });
	}
});

test('should work from the CLI on files with no window', () => {
	const temporary = shortTemporaryFolder();
	const userPacks = join(temporary, 'packs');
	mkdirSync(userPacks);
	const env = { ...process.env, YADORI_USER_PACKS: userPacks };
	const yadori = (...args: string[]): { code: number; stdout: string } => {
		try {
			return { code: 0, stdout: execFileSync(YADORI_BIN, args, { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) };
		} catch (error) {
			const failed = error as { status: number; stdout: string };
			return { code: failed.status, stdout: failed.stdout };
		}
	};
	const sample = join(APP_ROOT, 'fixtures/example-van.yadori');
	const parts = join(APP_ROOT, 'e2e/fixtures/parts');

	try {
		expect(yadori('--help').stdout).toContain('Exit codes');
		expect(yadori('nonsense').code).toBe(2);
		expect(yadori('check', sample).code).toBe(0);
		expect(JSON.parse(yadori('check', sample, '--json').stdout).notice).toContain('not a statement');
		expect(yadori('suggest', sample).code).toBe(0);
		expect(yadori('simulate', sample, '--all-on').code).toBe(0);
		expect(yadori('materials', sample).stdout).toContain('Budget');
		expect(yadori('pack', 'validate', join(APP_ROOT, 'packs/water-eu')).code).toBe(0);

		const part = yadori('part', 'validate', join(parts, 'victron-smartshunt-500a.json'), '--json');
		expect(part.code).toBe(0);
		expect(JSON.parse(part.stdout).ok).toBe(true);
		expect(readdirSync(userPacks)).toEqual([]);

		const imported = yadori('part', 'import', parts);
		expect(imported.code).toBe(0);
		expect(imported.stdout).toContain('my-parts/victron-smartshunt-500a: added to your pack');
		expect(yadori('pack', 'validate', join(userPacks, 'my-parts')).code).toBe(0);
		expect(yadori('part', 'import', parts).code).toBe(1);
	} finally {
		rmSync(temporary, { recursive: true, force: true });
	}
});
