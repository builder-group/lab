import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { deflateSync } from 'node:zlib';
import { expect, test } from '@playwright/test';
import { APP_ROOT, isPng, McpClient, realPart, shortTemporaryFolder, YADORI_BIN } from './mcp-client';

// The real desktop app with its real socket and Tauri bridge, so this opens a window. It needs a debug bundle, built with
// `tauri build --debug --bundles app`, and runs only when asked:
//   YADORI_TAURI_APP=target/debug/bundle/macos/Yadori.app/Contents/MacOS/yadori pnpm exec playwright test mcp-tauri
// It uses a temporary home, so every file it makes stays in a temporary folder, and never touches an agent tool's
// configuration. A debug build takes its answers from the environment, so it raises no dialog a person could press.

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

/** What the app runs with: everything it writes stays under `temporary`, and no question reaches a person */
function testEnv(temporary: string, answers = 'unsaved=cancel,replace=no'): Record<string, string> {
	return {
		HOME: temporary,
		CFFIXED_USER_HOME: temporary,
		TMPDIR: temporary,
		YADORI_USER_PACKS: join(temporary, 'packs'),
		YADORI_RECOVERY_DIR: join(temporary, 'recovery'),
		YADORI_TEST_ANSWERS: answers
	};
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
	const env = testEnv(folder);
	mkdirSync(env['YADORI_USER_PACKS'] ?? '');
	const client = new McpClient(binary, env);
	const opening = Object.entries(env).flatMap(([name, value]) => ['--env', `${name}=${value}`]);

	spawnSync('open', ['-a', bundle, ...opening, file]);
	try {
		await client.initialize('finder-test');
		// The launch asks first, and a double click while it runs arrives the same way
		await expect.poll(async () => (await client.json('get_state', { include: ['project'] }).catch(() => null))?.project.file, { timeout: 60_000, intervals: [1000] }).toBe(file);
		const second = join(folder, 'second.yadori');
		writeFileSync(second, readFileSync(file));
		spawnSync('open', ['-a', bundle, ...opening, second]);
		await expect.poll(async () => (await client.json('get_state', { include: ['project'] })).project.file, { timeout: 30_000, intervals: [500] }).toBe(second);
	} finally {
		client.close();
		spawnSync('pkill', ['-f', binary]);
		rmSync(folder, { recursive: true, force: true });
	}
});

test('should serve the open desktop app over its own socket', async () => {
	const temporary = realpathSync(shortTemporaryFolder());
	const env = testEnv(temporary);
	mkdirSync(env['YADORI_USER_PACKS'] ?? '');
	const binary = resolve(APP_ROOT, appBinary ?? '');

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
		const canvas = await client.tool('preview', {});
		expect(canvas.isError).toBe(false);
		expect(isPng(canvas.content[0]?.data)).toBe(true);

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

/** Starts the real app with its own folders, and gives the client that talks to it */
async function startApp(temporary: string): Promise<{ app: ChildProcess; client: McpClient; binary: string; env: Record<string, string> }> {
	const env = testEnv(temporary);
	mkdirSync(env['YADORI_USER_PACKS'] ?? '', { recursive: true });
	const binary = resolve(APP_ROOT, appBinary ?? '');
	const app = spawn(binary, [], { env: { ...process.env, ...env }, stdio: 'ignore' });
	const client = new McpClient(binary, env);
	await client.initialize('claude-code');
	await untilAnswered(client);
	// The window answers before its first read of the packs is done, and this waits for a read of its own
	await client.json('run_command', { name: 'catalog.reload' });
	return { app, client, binary, env };
}

const addBattery = {
	label: 'Add the battery',
	commands: [{ name: 'catalog.add', input: { partId: 'electrical-eu/victron-lifepo4-12-100-smart', id: 'battery', place: { id: 'battery-1', x: 100, y: 100 } } }]
};

test('should refuse an inline script, an inline handler and a request outside in the real window', async () => {
	const temporary = realpathSync(shortTemporaryFolder());
	const { app, client } = await startApp(temporary);
	try {
		const guard = await client.json('run_command', { name: 'window.checkGuard' });
		expect(guard.ran).toBeNull();
		expect(guard.didReachOutside).toBe(false);
		expect(guard.refusedBy).toEqual(expect.arrayContaining(['connect-src']));
		expect(guard.refusedBy.join(' ')).toContain('script-src');

		// With all that refused, the app itself still draws, checks and reads its packs, and none of that was refused
		await client.json('run_command', addBattery);
		const canvas = await client.tool('preview', {});
		expect(canvas.isError).toBe(false);
		expect(isPng(canvas.content[0]?.data)).toBe(true);
		expect((await client.json('check')).summary).toBeDefined();
		await client.json('run_command', { name: 'selection.set', input: { items: [{ kind: 'placement', id: 'battery-1' }] } });
		await new Promise((resolve) => setTimeout(resolve, 1000));
		expect((await client.json('run_command', { name: 'window.checkGuard' })).refusedOfOurOwn).toEqual([]);
	} finally {
		client.close();
		app.kill('SIGKILL');
		rmSync(temporary, { recursive: true, force: true });
	}
});

test('should reach only .yadori files through the host, and replace one only if the person says so', async () => {
	const temporary = realpathSync(shortTemporaryFolder());
	const { app, client } = await startApp(temporary);
	try {
		const secret = join(temporary, 'secret.txt');
		writeFileSync(secret, 'secret');
		const opened = await client.tool('run_command', { name: 'project.open', input: { path: secret } });
		expect(opened.isError).toBe(true);
		expect(opened.content[0]?.text).toContain("isn't a .yadori file");
		const saved = await client.tool('run_command', { name: 'project.saveAs', input: { path: secret } });
		expect(saved.isError).toBe(true);
		expect(readFileSync(secret, 'utf8')).toBe('secret');

		// The person says no here, through the test's answer, and an agent has no way to say otherwise
		const theirs = join(temporary, 'theirs.yadori');
		writeFileSync(theirs, 'theirs');
		const replaced = await client.tool('run_command', { name: 'project.saveAs', input: { path: theirs } });
		expect(replaced.isError).toBe(true);
		expect(replaced.content[0]?.text).toContain('file-exists');
		expect(readFileSync(theirs, 'utf8')).toBe('theirs');
		const signed = await client.tool('run_command', { name: 'project.saveAs', input: { path: theirs, overwrite: true } });
		expect(signed.isError).toBe(true);
		expect(readFileSync(theirs, 'utf8')).toBe('theirs');
	} finally {
		client.close();
		app.kill('SIGKILL');
		rmSync(temporary, { recursive: true, force: true });
	}
});

test('should offer unsaved work after the process is killed, leaving the file as it was until asked', async () => {
	const temporary = realpathSync(shortTemporaryFolder());
	const file = join(temporary, 'van.yadori');
	const recovery = join(temporary, 'recovery');
	const first = await startApp(temporary);
	let second: Awaited<ReturnType<typeof startApp>> | null = null;
	try {
		expect((await first.client.json('run_command', { name: 'project.saveAs', input: { path: file } })).file).toBe(file);
		const onDisk = readFileSync(file, 'utf8');
		await first.client.json('run_command', addBattery);
		await expect.poll(() => (existsSync(recovery) ? readdirSync(recovery).filter((name) => name.endsWith('.json')).length : 0), { timeout: 15_000 }).toBe(1);

		// No chance to do anything on the way out
		first.app.kill('SIGKILL');
		first.client.close();
		await expect.poll(() => first.app.exitCode ?? first.app.signalCode, { timeout: 10_000 }).toBe('SIGKILL');
		expect(readFileSync(file, 'utf8')).toBe(onDisk);

		second = await startApp(temporary);
		const { offers } = await second.client.json('run_command', { name: 'project.listRecovered' });
		expect(offers).toHaveLength(1);
		expect(offers[0].name).toBe('van');
		expect(offers[0].path).toBe(file);
		expect((await second.client.json('get_state')).project.counts.placements).toBe(0);
		expect(readFileSync(file, 'utf8')).toBe(onDisk);

		const restored = await second.client.json('run_command', { name: 'project.restoreRecovered', input: { id: offers[0].id } });
		expect(restored.file).toBe(file);
		expect(restored.isDirty).toBe(true);
		expect((await second.client.json('get_state')).project.counts.placements).toBe(1);
		expect(readFileSync(file, 'utf8')).toBe(onDisk);

		// Saving is the person's to ask for, and it's the end of the copy
		await second.client.json('run_command', { name: 'project.save' });
		expect(readFileSync(file, 'utf8')).not.toBe(onDisk);
		await expect.poll(() => readdirSync(recovery).filter((name) => name.endsWith('.json')).length, { timeout: 10_000 }).toBe(0);
	} finally {
		first.client.close();
		first.app.kill('SIGKILL');
		second?.client.close();
		second?.app.kill('SIGKILL');
		rmSync(temporary, { recursive: true, force: true });
	}
});

test('should ask before a system quit drops unsaved work, and quit at once with none', async () => {
	const temporary = realpathSync(shortTemporaryFolder());
	/** What the Dock's Quit and a shutdown do: the system asks the app to terminate. Swift's caches stay in the temporary folder too. */
	const askToQuit = (pid: number | undefined): void => {
		const asked = spawnSync('swift', ['-module-cache-path', join(temporary, 'swift-cache'), '-e', `import AppKit; exit(NSRunningApplication(processIdentifier: ${String(pid)})?.terminate() == true ? 0 : 1)`], {
			env: { ...process.env, HOME: temporary, TMPDIR: temporary }
		});
		expect(asked.status, asked.stderr?.toString()).toBe(0);
	};
	const edited = await startApp(temporary);
	try {
		await edited.client.json('run_command', addBattery);
		// The test's answer is Cancel, so the window asks and stays, and it could only stay by having asked
		askToQuit(edited.app.pid);
		await new Promise((resolve) => setTimeout(resolve, 2000));
		expect(edited.app.exitCode).toBeNull();
		expect(edited.app.signalCode).toBeNull();
		expect((await edited.client.json('get_state')).project.isDirty).toBe(true);
	} finally {
		edited.client.close();
		edited.app.kill('SIGKILL');
	}

	const clean = await startApp(temporary);
	try {
		askToQuit(clean.app.pid);
		await expect.poll(() => clean.app.exitCode ?? clean.app.signalCode, { timeout: 10_000 }).not.toBeNull();
	} finally {
		clean.client.close();
		clean.app.kill('SIGKILL');
		rmSync(temporary, { recursive: true, force: true });
	}
});
