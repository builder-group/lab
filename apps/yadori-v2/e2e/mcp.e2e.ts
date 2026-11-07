import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server, type Socket } from 'node:net';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { expect, test, type Page } from '@playwright/test';
import { openCrossedFeed } from './helpers/crossed-feed';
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

// MARK: - Who did it

/** `yadori check` on the document as saved, by the same core the app saves with */
async function checkAsSaved(page: Page, folder: string): Promise<{ code: number; stdout: string; file: string }> {
	const text = await page.evaluate(async () => {
		const core = (await import(/* @vite-ignore */ `${'/src/environment/core/index.ts'}`)) as typeof import('../src/environment/core');
		const [isOk, error, saved] = core.serializeProject(window.__yadori.document());
		if (!isOk) {
			throw new Error(JSON.stringify(error));
		}
		return saved;
	});
	const file = join(folder, 'saved.yadori');
	writeFileSync(file, text);
	try {
		return { code: 0, stdout: execFileSync(YADORI_BIN, ['check', file], { env: { ...process.env, YADORI_USER_PACKS: join(folder, 'packs') }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }), file };
	} catch (error) {
		const failed = error as { status: number; stdout: string };
		return { code: failed.status, stdout: failed.stdout, file };
	}
}

/** The example van with one cable longer than any roll, so one error is all that holds `yadori check` at 1 */
async function openWithOneError(page: Page): Promise<void> {
	await page.goto('/');
	await page.waitForFunction(() => window.__yadoriMcp != null && window.__yadori.catalog().length > 0);
	const project = JSON.parse(readFileSync(join(APP_ROOT, 'fixtures/example-van.yadori'), 'utf8')) as { runs: Record<string, { length: { metres: number } }> };
	(project.runs['pump-to-tap'] as { length: { metres: number } }).length.metres = 500;
	await page.evaluate((text) => window.__yadori.load(text), JSON.stringify(project));
	await page.waitForFunction(() => (window.__yadori.analysis()?.findings ?? []).some((finding) => finding.severity === 'error'));
}

async function withAgent(page: Page, run: (client: McpClient, folder: string) => Promise<void>): Promise<void> {
	const temporary = shortTemporaryFolder();
	const socketPath = join(temporary, 's.sock');
	const host = await startTestHost(page, socketPath);
	const client = new McpClient(YADORI_BIN, { YADORI_MCP_SOCKET: socketPath, YADORI_USER_PACKS: join(temporary, 'packs') });
	try {
		await client.initialize('claude-code');
		await run(client, temporary);
		expect(client.stderr.join('')).toBe('');
	} finally {
		client.close();
		await stopTestHost(host);
		rmSync(temporary, { recursive: true, force: true });
	}
}

test("should leave an error an agent dismisses open, as a proposal, until the person's one press", async ({ page }) => {
	await openWithOneError(page);
	await withAgent(page, async (client, folder) => {
		const before = await client.json('check', { severity: ['error'] });
		expect(before.summary.error).toBe(1);
		const { instanceKey: key } = before.findings[0];

		// MARK: - An agent says why, and can't sign for the person
		const noReason = await client.tool('run_command', { name: 'finding.dismiss', input: { instanceKey: key } });
		expect(noReason.isError).toBe(true);
		expect(noReason.content[0]?.text).toContain('`reason`');
		const signed = await client.tool('run_command', { name: 'project.setConditions', input: { conditions: { ambient: { value: 25, unit: 'degC', source: null, by: 'person' } } } });
		expect(signed.isError).toBe(true);
		expect((await page.evaluate(() => window.__yadori.document().conditions)) ?? {}).toEqual({});

		// MARK: - It proposes, the error stays open, and everything reading it agrees
		const reply = await client.json('run_command', { name: 'finding.dismiss', input: { instanceKey: key, reason: 'The person cuts this one from a drum' } });
		expect(reply.checks.error).toBe(1);
		expect(reply.checks.proposedDismissals).toBe(1);
		expect(reply.proposed[0].instanceKey).toBe(key);
		expect(reply.note).toContain("can't close an error");
		expect((await documentOf(page)).dismissed[key]).toMatchObject({ by: 'agent', reason: 'The person cuts this one from a drum' });
		await expect(page.getByTestId('agent-pill')).toContainText('Proposed dismissing 1 check');

		const proposed = await client.json('check', { severity: ['error'] });
		expect(proposed.summary).toMatchObject({ error: 1, dismissed: 0, proposedDismissals: 1 });
		expect(proposed.findings[0]).toMatchObject({ isDismissed: false, dismissal: { by: 'agent', reason: 'The person cuts this one from a drum' } });
		const open = await checkAsSaved(page, folder);
		expect(open.code).toBe(1);
		expect(open.stdout).toContain('agent proposes dismissing');
		expect(open.stdout).toContain('The person cuts this one from a drum');

		// MARK: - One quiet line on the check itself, with nothing to press for what it says
		await expect(page.getByTestId('checks-button')).toContainText('1');
		await page.getByTestId('checks-button').click();
		const panel = page.getByTestId('checks-panel');
		const row = panel.getByTestId('group-error').locator(`[data-instance-key="${key}"]`);
		await expect(row.getByTestId('check-proposal')).toContainText('Agent proposes dismissing');
		await expect(row.getByTestId('proposal-reason')).toHaveCount(0);
		await page.screenshot({ path: join(APP_ROOT, '.local/e2e/who-proposal-closed.png') });
		await row.getByTestId('proposal-accept').hover();
		await page.screenshot({ path: join(APP_ROOT, '.local/e2e/who-proposal-hover.png') });
		await row.getByTestId('proposal-why').click();
		await expect(row.getByTestId('proposal-reason')).toContainText('The person cuts this one from a drum');
		await expect(row.getByTestId('dismiss')).toHaveCount(0);
		await page.screenshot({ path: join(APP_ROOT, '.local/e2e/who-proposal.png') });

		// MARK: - The person accepts, and it's recorded as theirs with the reason it was accepted on
		await row.getByTestId('proposal-accept').click();
		expect((await documentOf(page)).dismissed[key]).toMatchObject({ by: 'person', reason: 'The person cuts this one from a drum' });
		await expect(panel.getByTestId('group-dismissed').getByTestId('dismissed-row')).toHaveCount(1);
		const accepted = await client.json('check', { severity: ['error'] });
		expect(accepted.summary).toMatchObject({ error: 0, dismissed: 1, proposedDismissals: 0 });
		expect(accepted.findings[0]).toMatchObject({ isDismissed: true, dismissal: { by: 'person' } });
		const closed = await checkAsSaved(page, folder);
		expect(closed.code).toBe(0);
		expect(closed.stdout).toContain('error (dismissed):');
		await expect(panel.getByTestId('dismissed-by')).toHaveText("You accepted the agent's reason");
		await expect(panel.getByTestId('dismissed-reason')).toContainText('The person cuts this one from a drum');

		// MARK: - An agent can't take the person's press back or forward to close it
		await page.evaluate(() => {
			window.__yadori.undo();
		});
		const redo = await client.tool('run_command', { name: 'edit.redo' });
		expect(redo.content[0]?.text).toContain('persons-closure');
		expect((await documentOf(page)).dismissed[key].by).toBe('agent');
		expect((await checkAsSaved(page, folder)).code).toBe(1);

		// MARK: - The person rejects, and the error is as it was
		await panel.getByTestId('group-error').locator(`[data-instance-key="${key}"]`).getByTestId('proposal-reject').click();
		expect((await documentOf(page)).dismissed).toEqual({});
		await expect(panel.getByTestId('check-proposal')).toHaveCount(0);
		await expect(panel.getByTestId('group-error')).toBeVisible();
	});
});

test("should leave a person's own dismissal as it was", async ({ page }) => {
	await openWithOneError(page);
	await withAgent(page, async (client, folder) => {
		const { instanceKey: key } = (await client.json('check', { severity: ['error'] })).findings[0];
		await page.getByTestId('checks-button').click();
		const panel = page.getByTestId('checks-panel');
		const row = panel.getByTestId('group-error').locator(`[data-instance-key="${key}"]`);
		await expect(row.getByTestId('check-proposal')).toHaveCount(0);
		await row.getByRole('button').first().click();
		await row.getByTestId('dismiss').click();
		expect((await documentOf(page)).dismissed[key]).toMatchObject({ by: 'person', reason: null });
		await expect(panel.getByTestId('group-dismissed').getByTestId('dismissed-row')).toHaveCount(1);
		await expect(panel.getByTestId('dismissed-by')).toHaveCount(0);

		// An agent saying the same changes nothing about whose it is
		await client.json('run_command', { name: 'finding.dismiss', input: { instanceKey: key, reason: 'Me too' } });
		expect((await documentOf(page)).dismissed[key]).toMatchObject({ by: 'person', reason: null });
		expect((await checkAsSaved(page, folder)).code).toBe(0);

		await panel.getByTestId('restore').click();
		expect((await documentOf(page)).dismissed).toEqual({});
		expect((await checkAsSaved(page, folder)).code).toBe(1);
	});
});

test('should close a warning or a not-verified line an agent dismisses, marked as its own and undone in one press', async ({ page }) => {
	await openCrossedFeed(page);
	await withAgent(page, async (client, folder) => {
		const warning = (await client.json('check', { severity: ['warning'], limit: 1 })).findings[0];
		const waiting = (await client.json('check', { severity: ['not-verified'], limit: 1 })).findings[0];
		const before = (await client.json('check', { limit: 1 })).summary;

		const reply = await client.json('run_command', {
			label: 'Close two checks',
			commands: [
				{ name: 'finding.dismiss', input: { instanceKey: warning.instanceKey, reason: 'Advice that does not apply here' } },
				{ name: 'finding.dismiss', input: { instanceKey: waiting.instanceKey, reason: 'Waiting on the person' } }
			]
		});
		expect(reply.proposed).toBeUndefined();
		expect(reply.checks.warning).toBe(before.warning - 1);
		const after = (await client.json('check', { limit: 1 })).summary;
		expect(after).toMatchObject({ warning: before.warning - 1, notVerified: before.notVerified - 1, dismissed: 2, dismissedByAgent: 2 });
		expect((await checkAsSaved(page, folder)).stdout).toContain('(dismissed by agent)');

		await page.getByTestId('checks-button').click();
		const panel = page.getByTestId('checks-panel');
		await panel.getByTestId('checks-rest').click();
		const rows = panel.getByTestId('group-dismissed').getByTestId('dismissed-row');
		await expect(rows).toHaveCount(2);
		const row = rows.filter({ hasText: warning.title });
		await expect(row.getByTestId('dismissed-by')).toHaveText('Dismissed by agent');
		await expect(row.getByTestId('dismissed-reason')).toHaveCount(0);
		await row.getByTestId('dismissed-by').click();
		await expect(row.getByTestId('dismissed-reason')).toContainText('Advice that does not apply here');
		await page.screenshot({ path: join(APP_ROOT, '.local/e2e/who-dismissed.png') });

		// On the thing it concerns, one line that goes to it, and from there one press undoes it
		const concerned = [...(warning.runIds as string[]).map((id) => ({ kind: 'run', id })), ...(warning.placementIds as string[]).map((id) => ({ kind: 'placement', id }))].slice(0, 1);
		await page.getByTestId('checks-button').click();
		await client.json('run_command', { name: 'selection.set', input: { items: concerned } });
		await expect(page.getByTestId('thing-dismissed-by-agent')).toContainText('dismissed by agent');
		await page.screenshot({ path: join(APP_ROOT, '.local/e2e/who-thing-dismissed.png') });
		await page.getByTestId('thing-dismissed-by-agent').click();
		await expect(rows.first().getByTestId('dismissed-reason')).toBeVisible();
		await rows.filter({ hasText: warning.title }).getByTestId('restore').click();
		expect((await client.json('check', { limit: 1 })).summary).toMatchObject({ warning: before.warning, dismissedByAgent: 1 });
	});
});

test('should show what an agent stated as stated by agent, after save and reopen', async ({ page }) => {
	await openCrossedFeed(page);
	await withAgent(page, async (client, folder) => {
		const fuse = 'electrical-eu/mega-fuse-60a';

		// MARK: - What it states counts as stated, and can't name a source
		const sourced = await client.tool('run_command', { name: 'run.setConditions', input: { id: 'battery-fuse', conditions: { ambient: { value: 25, unit: 'degC', source: 'datasheet' } } } });
		expect(sourced.isError).toBe(true);
		const reply = await client.json('run_command', {
			label: 'State what I read',
			commands: [
				{ name: 'run.confirmLength', input: { id: 'battery-fuse', metres: 0.2 } },
				{ name: 'run.setConditions', input: { id: 'battery-fuse', conditions: { ambient: { value: 25, unit: 'degC', source: null } } } },
				{ name: 'project.setConditions', input: { conditions: { installation: { value: 'free-air', unit: null, source: null } } } },
				{ name: 'part.setFact', input: { id: fuse, behaviour: 'fuse', name: 'interruptRating', value: 2000, unit: 'A' } }
			]
		});
		expect(reply.changed.conditions).toBe(true);
		const project = await documentOf(page);
		expect(project.runs['battery-fuse'].length).toEqual({ metres: 0.2, status: 'confirmed', by: 'agent' });
		expect(project.runs['battery-fuse'].conditions.ambient.by).toBe('agent');
		expect(project.conditions.installation.by).toBe('agent');
		expect(project.parts[fuse].definition.behaviours[0].facts.interruptRating).toEqual({ value: 2000, unit: 'A', source: null, by: 'agent' });

		const stated = await client.json('check', { limit: 1 });
		expect(stated.summary.statedByAgent).toBe(4);
		expect(stated.statedByAgent.map((item: { name: string }) => item.name).sort()).toEqual(['ambient', 'installation', 'interruptRating', 'length']);

		// MARK: - Saved, it's in the file, and `yadori check` and a read of the file agree
		const saved = await checkAsSaved(page, folder);
		expect(saved.stdout).toContain(`stated by agent: ${fuse} interruptRating 2000 A`);
		expect(saved.stdout).toContain('stated by agent: battery-fuse length 0.2 m');
		const onFile = JSON.parse(readFileSync(saved.file, 'utf8'));
		expect(onFile.runs['battery-fuse'].length.by).toBe('agent');
		expect(onFile.parts[fuse].definition.behaviours[0].facts.interruptRating.by).toBe('agent');
		expect((await client.json('check', { file: saved.file, limit: 1 })).summary.statedByAgent).toBe(4);

		// MARK: - Reopened, the wire and the part say so, each in one line, and Checks says it once for all
		const text = readFileSync(saved.file, 'utf8');
		await page.evaluate((file) => window.__yadori.load(file), text);
		await page.waitForFunction(() => (window.__yadori.analysis()?.statedByAgent?.length ?? 0) === 4);
		await client.json('run_command', { name: 'selection.set', input: { items: [{ kind: 'run', id: 'battery-fuse' }] } });
		await expect(page.getByTestId('length-value')).toContainText('stated by agent');
		await expect(page.getByTestId('thing-stated-by-agent')).toContainText('Stated by agent');
		await page.getByTestId('conditions-toggle').click();
		await expect(page.getByTestId('condition-by-agent')).toHaveCount(2);
		await page.screenshot({ path: join(APP_ROOT, '.local/e2e/who-wire.png') });

		// Looking at its length and leaving changes nothing. Enter makes it the person's.
		await page.getByTestId('length-value').click();
		await page.getByTestId('length-input').blur();
		await expect(page.getByTestId('length-value')).toContainText('stated by agent');
		await page.getByTestId('length-value').click();
		await page.getByTestId('length-input').press('Enter');
		await expect(page.getByTestId('length-value')).toContainText('confirmed');
		expect((await documentOf(page)).runs['battery-fuse'].length.by).toBe('person');
		await page.evaluate(() => {
			window.__yadori.undo();
		});

		await client.json('run_command', { name: 'selection.set', input: { items: [{ kind: 'placement', id: 'fuse' }] } });
		await expect(page.getByTestId('thing-stated-by-agent')).toContainText('2,000 A');
		await page.getByTestId('part-facts-toggle').click();
		await expect(page.getByTestId('fact-by-agent')).toHaveText('Stated by agent');
		await page.screenshot({ path: join(APP_ROOT, '.local/e2e/who-part.png') });

		await page.getByTestId('checks-button').click();
		const panel = page.getByTestId('checks-panel');
		await expect(panel.getByTestId('stated-by-agent-toggle')).toHaveText('4 values stated by agent');
		await expect(panel.getByTestId('stated-by-agent-row')).toHaveCount(0);
		await panel.getByTestId('stated-by-agent-toggle').click();
		await expect(panel.getByTestId('stated-by-agent-row')).toHaveCount(4);
		await page.screenshot({ path: join(APP_ROOT, '.local/e2e/who-checks.png') });

		// MARK: - The person's own word replaces it
		await page.evaluate(() => {
			window.__yadori.run('run.confirmLength', { id: 'battery-fuse', metres: 0.3 });
		});
		await expect(panel.getByTestId('stated-by-agent-toggle')).toHaveText('3 values stated by agent');
		expect((await client.json('check', { limit: 1 })).summary.statedByAgent).toBe(3);
	});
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
