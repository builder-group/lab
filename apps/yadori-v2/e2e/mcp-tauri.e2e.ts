import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { deflateSync } from 'node:zlib';
import { expect, test } from '@playwright/test';
import { APP_ROOT, isPng, McpClient, realPart, shortTemporaryFolder, YADORI_BIN } from './mcp-client';

// The real desktop app with its real socket and Tauri bridge, so this opens a window. It needs a debug bundle, built with
// `tauri build --debug --bundles app`, and runs only when asked:
//   YADORI_TAURI_APP=target/debug/bundle/macos/Yadori.app/Contents/MacOS/yadori pnpm exec playwright test mcp-tauri
// It uses a temporary pack folder, and never touches an agent tool's configuration.

// eslint-disable-next-line turbo/no-undeclared-env-vars
const appBinary = process.env['YADORI_TAURI_APP'];

test.skip(appBinary == null, 'Set YADORI_TAURI_APP to the debug bundle to run this');
test.describe.configure({ timeout: 180_000 });

/** A 2 by 2 red PNG, so a person's own photo can be attached without a binary file in the repository */
function smallPng(): Buffer {
	const table = Array.from({ length: 256 }, (_, n) => {
		let c = n;
		for (let k = 0; k < 8; k++) {
			c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
		}
		return c >>> 0;
	});
	const crc = (bytes: Buffer): number => (bytes.reduce((value, byte) => (table[(value ^ byte) & 255] ?? 0) ^ (value >>> 8), 0xffffffff) ^ 0xffffffff) >>> 0;
	const chunk = (type: string, data: Buffer): Buffer => {
		const typed = Buffer.concat([Buffer.from(type), data]);
		const length = Buffer.alloc(4);
		length.writeUInt32BE(data.length);
		const check = Buffer.alloc(4);
		check.writeUInt32BE(crc(typed));
		return Buffer.concat([length, typed, check]);
	};
	const header = Buffer.alloc(13);
	header.writeUInt32BE(2, 0);
	header.writeUInt32BE(2, 4);
	header[8] = 8;
	header[9] = 2;
	const row = Buffer.from([0, 255, 0, 0, 255, 0, 0]);
	return Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), chunk('IHDR', header), chunk('IDAT', deflateSync(Buffer.concat([row, row]))), chunk('IEND', Buffer.alloc(0))]);
}

async function untilAnswered(client: McpClient): Promise<void> {
	await expect
		.poll(async () => {
			const reply = await client.tool('list_commands');
			return reply.isError ? reply.content[0]?.text : 'answered';
		}, { timeout: 30_000, intervals: [500] })
		.toBe('answered');
}

test('should open a project handed over as macOS hands one from Finder', async () => {
	// The system names a file by its real path, and the temporary folder is a link on macOS
	const folder = realpathSync(shortTemporaryFolder());
	const file = join(folder, 'handed over.yadori');
	writeFileSync(file, readFileSync(join(APP_ROOT, 'fixtures/example-van.yadori')));
	const binary = resolve(APP_ROOT, appBinary ?? '');
	const bundle = binary.replace(/\/Contents\/MacOS\/.*$/, '');
	const client = new McpClient(binary, {});

	spawnSync('open', ['-a', bundle, file]);
	try {
		await client.initialize('finder-test');
		// The launch asks first, and a double click while it runs arrives the same way
		await expect.poll(async () => (await client.json('get_state', { include: ['project'] }).catch(() => null))?.project.file, { timeout: 60_000, intervals: [1000] }).toBe(file);
		const second = join(folder, 'second.yadori');
		writeFileSync(second, readFileSync(file));
		spawnSync('open', ['-a', bundle, second]);
		await expect.poll(async () => (await client.json('get_state', { include: ['project'] })).project.file, { timeout: 30_000, intervals: [500] }).toBe(second);
	} finally {
		client.close();
		spawnSync('pkill', ['-f', binary]);
		rmSync(folder, { recursive: true, force: true });
	}
});

test('should serve the open desktop app over its own socket', async () => {
	const temporary = shortTemporaryFolder();
	const userPacks = join(temporary, 'packs');
	mkdirSync(userPacks);
	const shots = join(APP_ROOT, '.local/e2e');
	mkdirSync(shots, { recursive: true });
	const binary = resolve(APP_ROOT, appBinary ?? '');
	const env = { YADORI_USER_PACKS: userPacks };

	// No socket override: both ends work the path out from the binary, as they do for a person
	const app: ChildProcess = spawn(binary, [], { env: { ...process.env, ...env }, stdio: 'ignore' });
	const client = new McpClient(binary, env);
	const otherBinary = new McpClient(YADORI_BIN, env);

	try {
		await client.initialize('claude-code');
		await untilAnswered(client);

		// MARK: - Another build of the same app doesn't meet it
		await otherBinary.initialize('other');
		const stranger = await otherBinary.tool('list_commands');
		expect(stranger.isError).toBe(true);
		expect(stranger.content[0]?.text).toContain("Yadori isn't open");

		// MARK: - Presence reaches the app
		await expect
			.poll(async () => (await client.json('get_state', { include: ['project'] })).project.connectedAgents, { timeout: 10_000 })
			.toEqual(['claude-code']);

		// MARK: - An edit, its Undo, and its Redo in the real window
		const edit = await client.json('run_command', {
			label: 'Add the battery',
			commands: [{ name: 'catalog.add', input: { partId: 'electrical-eu/victron-lifepo4-12-100-smart', id: 'battery', place: { id: 'battery-1', x: 100, y: 100 } } }]
		});
		expect(edit.changed.placements.added).toEqual(['battery-1']);
		expect((await client.json('get_state')).project.counts.placements).toBe(1);
		expect((await client.json('run_command', { name: 'edit.undo' })).undid).toBe('Add the battery');
		expect((await client.json('get_state')).project.counts.placements).toBe(0);
		expect((await client.json('run_command', { name: 'edit.redo' })).redid).toBe('Add the battery');

		// MARK: - The real part goes in with the person's own photo, and is in the Catalog at once
		const { part, svg, portKinds } = realPart();
		const photo = join(temporary, 'photo.png');
		writeFileSync(photo, smallPng());
		const added = await client.json('add_part', { part, svg, portKinds, referenceImagePath: photo });
		expect(added.inCatalog).toBe(true);
		expect(added.isAppOpen).toBe(true);
		expect(added.warnings).toEqual([]);

		const placed = await client.json('run_command', {
			label: 'Add the shunt',
			commands: [
				{ name: 'catalog.add', input: { partId: 'my-parts/victron-smartshunt-500a', id: 'shunt', place: { id: 'shunt-1', x: 500, y: 120 } } },
				{ name: 'run.add', input: { id: 'to-shunt', canvasId: 'canvas-1', conductors: [{ a: { placementId: 'battery-1', portId: 'b-neg' }, b: { placementId: 'shunt-1', portId: 'battery' } }] } }
			]
		});
		expect(placed.changed.runs.added).toEqual(['to-shunt']);
		const pinned = await client.json('get_state', { include: ['parts'], ids: ['shunt'], detail: true });
		expect(pinned.parts.items[0].definition.referenceImage).toMatch(/^data:image\/png;base64,/);

		// MARK: - The webview draws what the agent asked to see
		const drawing = await client.tool('preview', { partId: 'shunt', width: 1200 });
		expect(drawing.isError).toBe(false);
		expect(isPng(drawing.content[0]?.data)).toBe(true);
		writeFileSync(join(shots, 'mcp-tauri-part.png'), Buffer.from(drawing.content[0]?.data ?? '', 'base64'));
		const canvas = await client.tool('preview', {});
		expect(canvas.isError).toBe(false);
		expect(isPng(canvas.content[0]?.data)).toBe(true);
		writeFileSync(join(shots, 'mcp-tauri-canvas.png'), Buffer.from(canvas.content[0]?.data ?? '', 'base64'));

		// MARK: - Files by path
		const file = join(temporary, 'van.yadori');
		await client.json('run_command', { name: 'finding.dismiss', input: { instanceKey: 'a-check', reason: 'Why' } });
		expect((await client.json('run_command', { name: 'project.saveAs', input: { path: file } })).file).toBe(file);
		expect(existsSync(file)).toBe(true);
		// Through the real bridge and the real save, what comes from an agent is recorded as an agent's
		expect((JSON.parse(readFileSync(file, 'utf8')) as { dismissed: unknown }).dismissed).toMatchObject({ 'a-check': { by: 'agent', reason: 'Why' } });
		const fromFile = await client.json('get_state', { file });
		expect(fromFile.project.counts.placements).toBe(2);
		await client.json('run_command', { name: 'project.new' });
		expect((await client.json('get_state')).project.counts.placements).toBe(0);
		await client.json('run_command', { name: 'project.open', input: { path: file } });
		expect((await client.json('get_state')).project.counts.placements).toBe(2);

		// MARK: - The app quits, and the server says so while what needs no window still answers
		app.kill();
		await expect
			.poll(async () => (await client.tool('list_commands')).content[0]?.text, { timeout: 10_000 })
			.toContain("Yadori isn't open");
		expect((await client.json('search_catalog', { query: 'smartshunt' })).total).toBe(2);
		expect((await client.json('check', { file })).summary).toBeDefined();
	} finally {
		client.close();
		otherBinary.close();
		app.kill();
		rmSync(temporary, { recursive: true, force: true });
	}
});
