import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

/**
 * Times one action on a copy of a big workspace through the real Rust commands, the way the window calls them, with
 * each step's time as Rust's debug build prints it (`common::timing`), see docs/testing.md.
 *
 * ```sh
 * node scripts/time-action.ts <workspace> move <page> <folder> [--rounds 2] [--port 1470]
 * ```
 *
 * The workspace is a git repository, given as the first argument or as `KIOKU_TIMING_WORKSPACE`. It is cloned into
 * a folder of its own under `.local/` first, so its own files and records are never touched, and the clone is deleted at the end. The
 * clone is a fresh checkout, so git's status reads its files as they are rather than hashing every one again.
 */

type TCall = (command: string, args: Record<string, unknown>) => Promise<unknown>;

interface TAction {
	usage: string;
	run: (call: TCall, root: string, args: string[], rounds: number) => Promise<void>;
}

const ACTIONS: Record<string, TAction> = {
	move: {
		usage:
			'move <page> <folder>: Move to of a page into a folder, an empty one for the top level, then back',
		run: async (call, root, [page, folder], rounds) => {
			if (page == null || folder == null) {
				throw new Error('move needs a page and a folder');
			}
			for (let round = 1; round <= rounds; round++) {
				const moved = (await call('move_path', { rootPath: root, path: page, folder })) as {
					path: string;
				};
				await windowReads(call, root);
				await call('rename_path', { rootPath: root, from: moved.path, to: page });
				await windowReads(call, root);
			}
		}
	}
};

// What the window reads after a write: the file tree with its titles, icons and settings, then the change list
async function windowReads(call: TCall, root: string): Promise<void> {
	await Promise.all([
		call('file_entries', { rootPath: root }),
		call('page_icons', { rootPath: root }),
		call('page_titles', { rootPath: root, today: '2026-01-01' }),
		call('read_settings', { rootPath: root })
	]);
	await call('changes', { rootPath: root });
}

const APP = path.join(import.meta.dirname, '..');
const options = parseOptions(process.argv.slice(2));
const first = options.positional[0];
const isSourceGiven = first != null && !Object.hasOwn(ACTIONS, first);
// eslint-disable-next-line turbo/no-undeclared-env-vars -- a developer's own path, never a build input
const source = isSourceGiven ? first : process.env['KIOKU_TIMING_WORKSPACE'];
const [name, ...actionArgs] = options.positional.slice(isSourceGiven ? 1 : 0);
const action = name == null ? undefined : ACTIONS[name];
if (source == null || action == null) {
	console.error(
		`Usage: node scripts/time-action.ts <workspace> <action> …, or KIOKU_TIMING_WORKSPACE=<workspace>\n${Object.values(
			ACTIONS
		)
			.map((a) => `  ${a.usage}`)
			.join('\n')}`
	);
	process.exit(2);
}

mkdirSync(path.join(APP, '.local'), { recursive: true });
const scratch = mkdtempSync(path.join(APP, '.local', 'timing-'));
const copy = path.join(scratch, 'workspace');
const stateDir = mkdtempSync(path.join(tmpdir(), 'kioku-timing-state-'));
let bridge: ReturnType<typeof spawn> | null = null;
try {
	run('git', ['clone', '--local', '--quiet', path.resolve(source), copy]);
	run('cargo', ['build', '--quiet', '--manifest-path', 'src-tauri/Cargo.toml']);
	bridge = spawn(path.join(APP, 'target/debug/kioku'), ['serve', '--port', String(options.port)], {
		cwd: APP,
		env: { ...process.env, KIOKU_TRACE_TIMING: '1', KIOKU_STATE_DIR: stateDir },
		stdio: ['ignore', 'ignore', 'pipe']
	});
	const steps: string[] = [];
	// The output arrives in chunks that may end inside a line
	let partial = '';
	bridge.stderr?.setEncoding('utf8').on('data', (chunk: string) => {
		const lines = (partial + chunk).split('\n');
		partial = lines.pop() ?? '';
		steps.push(...lines.filter((line) => line.startsWith('[timing] ')));
	});
	const call = bridgeCall(options.port, steps);
	await waitForBridge(options.port);
	await call('open_workspace', { path: copy, start: null });
	// The index's first build, which every action after it would otherwise wait for
	await call('file_entries', { rootPath: copy });
	console.log('\nThe action:');
	await action.run(call, copy, actionArgs, options.rounds);
} finally {
	bridge?.kill();
	rmSync(scratch, { recursive: true, force: true });
	rmSync(stateDir, { recursive: true, force: true });
}

// Calls a command through the bridge and prints its time, with the steps Rust timed meanwhile
function bridgeCall(port: number, steps: string[]): TCall {
	return async (command, args) => {
		steps.length = 0;
		const started = performance.now();
		const response = await fetch(`http://127.0.0.1:${port}/invoke/${command}`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(args)
		});
		const body: unknown = await response.json();
		const ms = performance.now() - started;
		if (!response.ok) {
			throw new Error(`${command} failed: ${JSON.stringify(body)}`);
		}
		// Rust prints a step's time before it answers, and the pipe brings it a moment later
		await new Promise((resolve) => setTimeout(resolve, 20));
		console.log(`${command.padEnd(32)} ${ms.toFixed(0).padStart(7)} ms`);
		for (const step of steps.splice(0)) {
			console.log(`  ${step.slice('[timing] '.length)}`);
		}
		return body;
	};
}

async function waitForBridge(port: number): Promise<void> {
	for (let tries = 0; tries < 100; tries++) {
		try {
			await fetch(`http://127.0.0.1:${port}/`);
			return;
		} catch {
			await new Promise((resolve) => setTimeout(resolve, 100));
		}
	}
	throw new Error(`The bridge didn't start on port ${port}`);
}

function run(command: string, args: string[]): void {
	const result = spawnSync(command, args, { cwd: APP, stdio: 'inherit' });
	if (result.status !== 0) {
		throw new Error(`${command} ${args.join(' ')} failed`);
	}
}

function parseOptions(args: string[]): { positional: string[]; rounds: number; port: number } {
	const positional: string[] = [];
	let rounds = 2;
	let port = 1470;
	for (let i = 0; i < args.length; i++) {
		const arg = args[i] ?? '';
		if (arg === '--rounds') {
			rounds = Number(args[++i]);
		} else if (arg === '--port') {
			port = Number(args[++i]);
		} else {
			positional.push(arg);
		}
	}
	return { positional, rounds, port };
}
