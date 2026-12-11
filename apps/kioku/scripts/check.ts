import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';

/**
 * Kioku's checks in three tiers, see docs/testing.md:
 *
 * - `check`, after every change: typecheck, lint, formatting, unit tests and the docs' links side by side, the Rust
 *   tests and clippy when the branch changed Rust, the watcher's tests on real FSEvents when it changed `files`, then
 *   the e2e tests tagged `@smoke`. The branch changed a folder when something under it differs from `HEAD`, new
 *   files included, or `HEAD` differs there from where the branch left its upstream or `develop`, each that exists;
 *   so a change only to the window skips Rust, and committed Rust changes don't
 * - `check:full`, before a merge: the same with the Rust tests and clippy always, a check that
 *   THIRD_PARTY_NOTICES.md lists the dependencies as they are, and every e2e test of the `app` project
 * - `check:release`, before a release: `check:full`, the screenshots, the budgets, the app's scale tests and the
 *   Markdown crate's tests in a release build with its random pages, then the native checklist to go through by hand
 *
 * Each step prints its time, and the run its total. The first failing step stops the run.
 */

type TTier = 'check' | 'full' | 'release';

interface TStep {
	name: string;
	command: string;
	args: string[];
	env?: Record<string, string>;
}

const APP = path.join(import.meta.dirname, '..');
const tier = parseTier(process.argv[2]);

const STATIC: TStep[] = [
	{ name: 'typecheck', command: 'pnpm', args: ['exec', 'tsc', '--noEmit'] },
	{ name: 'lint', command: 'pnpm', args: ['exec', 'eslint', '.', '--max-warnings', '0'] },
	// Prettier for the window and docs, rustfmt for the Cargo workspace; `pnpm format` fixes both
	{
		name: 'format',
		command: 'sh',
		args: ['-c', 'pnpm exec prettier --check . --log-level warn && cargo fmt --all --check']
	},
	{ name: 'unit', command: 'pnpm', args: ['exec', 'vitest', 'run', '--maxWorkers=2'] },
	{ name: 'doc links', command: 'node', args: ['scripts/check-doc-links.ts'] }
];
const NOTICES: TStep = {
	name: 'notices',
	command: 'node',
	args: ['scripts/third-party-notices.ts', '--check']
};
const WATCHING = 'files::watcher::tests::watching';
// What the watcher's tests on real FSEvents hold: the watcher and the index's paths it names
const WATCHER = 'src-tauri/src/modules/files';
const RUST: TStep = {
	name: 'rust',
	command: 'cargo',
	args: ['test', '--workspace', '--quiet', '--', '--skip', WATCHING]
};
// The watcher's tests on real FSEvents, which wait seconds for what it tells and for silence, so they run in a process
// of their own, one at a time, away from the suite's own file work that keeps FSEvents busy
const RUST_WATCHING: TStep = {
	name: 'rust watching',
	command: 'cargo',
	args: ['test', '--quiet', '-p', 'kioku', '--lib', WATCHING, '--', '--test-threads=1']
};
// The whole workspace; the app allows only its explicit `return`, in its `[lints]`
const CLIPPY: TStep = {
	name: 'clippy',
	command: 'cargo',
	args: [
		'clippy',
		'--quiet',
		'--workspace',
		'--features',
		'kioku-interop/notion-api',
		'--all-targets',
		'--',
		'-D',
		'warnings'
	]
};

const started = performance.now();
const times: [string, number][] = [];

// Typecheck, lint, formatting and unit tests use little of each other's time, so they run side by side
await Promise.all(STATIC.map(run));
if (tier !== 'check') {
	await run(NOTICES);
}
if (tier !== 'check' || changed(['src-tauri', 'crates'])) {
	await run(RUST);
	if (tier !== 'check' || changed([WATCHER])) {
		await run(RUST_WATCHING);
	} else {
		console.log('rust watching: skipped, the branch changed nothing under the files module');
	}
	await run(CLIPPY);
} else {
	console.log('rust: skipped, the branch changed nothing under src-tauri/ or crates/');
}
await run(
	tier === 'check'
		? playwright('e2e smoke', ['--project=app', '--grep', '@smoke'])
		: playwright('e2e', ['--project=app'])
);
if (tier === 'release') {
	await run(playwright('e2e visual', ['--project=visual']));
	await run(playwright('e2e perf', ['--project=perf']));
	// The app's scale tests and budgets, ignored in the default run; the Notion recording is a file kept by hand
	await run({
		name: 'rust release',
		command: 'cargo',
		args: [
			'test',
			'--release',
			'--quiet',
			'-p',
			'kioku',
			'--lib',
			'--',
			'--ignored',
			'--skip',
			'real_recording'
		]
	});
	await run({
		name: 'markdown release',
		command: 'cargo',
		args: ['test', '--release', '--quiet', '-p', 'kioku-markdown']
	});
	await run({
		name: 'markdown fuzz',
		command: 'cargo',
		args: [
			'test',
			'--release',
			'--quiet',
			'-p',
			'kioku-markdown',
			'--test',
			'fuzz',
			'--',
			'--ignored'
		]
	});
	await run({
		name: 'markdown budgets',
		command: 'cargo',
		args: [
			'test',
			'--release',
			'--quiet',
			'-p',
			'kioku-markdown',
			'--test',
			'budgets',
			'--',
			'--ignored'
		]
	});
}
report();
if (tier === 'release') {
	console.log(
		'\nNow go through the native checklist in docs/testing.md on the packaged app (pnpm build).'
	);
}

// MARK: - Helpers

function parseTier(arg: string | undefined): TTier {
	if (arg == null || arg === 'check' || arg === 'full' || arg === 'release') {
		return arg ?? 'check';
	}
	throw new Error(`Unknown tier ${arg}, expected check, full or release`);
}

function playwright(name: string, args: string[]): TStep {
	return { name, command: 'pnpm', args: ['exec', 'playwright', 'test', ...args] };
}

/** Whether the branch changed something under `folders`, see the header; without git's answer, it did */
function changed(folders: string[]): boolean {
	const git = (...args: string[]) => spawnSync('git', args, { cwd: APP, encoding: 'utf8' });
	const paths = ['--', ...folders];
	const status = git('status', '--porcelain', ...paths);
	if (status.status !== 0 || status.stdout.trim() !== '') {
		return true;
	}
	return ['@{upstream}', 'develop'].some((ref) => {
		const base = git('merge-base', 'HEAD', ref);
		// A ref that isn't there, such as a branch without an upstream, says nothing
		return (
			base.status === 0 && git('diff', '--quiet', base.stdout.trim(), 'HEAD', ...paths).status !== 0
		);
	});
}

function run(step: TStep): Promise<void> {
	const stepStarted = performance.now();
	console.log(`\n▶ ${step.name}: ${step.command} ${step.args.join(' ')}`);
	return new Promise((resolve) => {
		const child = spawn(step.command, step.args, {
			cwd: APP,
			stdio: 'inherit',
			env: { ...process.env, ...step.env }
		});
		child.on('exit', (code, signal) => {
			const seconds = (performance.now() - stepStarted) / 1000;
			times.push([step.name, seconds]);
			if (code !== 0) {
				console.error(
					`\n✗ ${step.name} failed (${signal ?? `exit ${code}`}) after ${format(seconds)}`
				);
				report();
				process.exit(1);
			}
			console.log(`✓ ${step.name} in ${format(seconds)}`);
			resolve();
		});
	});
}

function report(): void {
	console.log('\nTimes:');
	for (const [name, seconds] of times) {
		console.log(`  ${name.padEnd(18)} ${format(seconds)}`);
	}
	console.log(`  ${'total'.padEnd(18)} ${format((performance.now() - started) / 1000)}`);
}

function format(seconds: number): string {
	return seconds < 60
		? `${seconds.toFixed(1)} s`
		: `${Math.floor(seconds / 60)} min ${Math.round(seconds % 60)} s`;
}
