import { spawn } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { Worker } from 'node:worker_threads';

/**
 * `pnpm e2e:stress`: the `app` e2e tests on a Mac kept busy on purpose, so a test that holds only on a quiet machine
 * fails before a merge rather than in a long run one night, see docs/testing.md. A thread spins on every core
 * beside one more WebKit window than the default, and the arguments go to Playwright, such as suites by name or
 * `--repeat-each 3`. The spinning threads take CPU and next to no memory, so it stays safe beside other work.
 */

const APP = path.join(import.meta.dirname, '..');
// One more than playwright.config.ts's default of three, unless KIOKU_E2E_WORKERS says otherwise
// eslint-disable-next-line turbo/no-undeclared-env-vars
const WORKERS = process.env['KIOKU_E2E_WORKERS'] ?? '4';

const spinners = Array.from(
	{ length: os.availableParallelism() },
	() => new Worker('for (;;) {}', { eval: true })
);
const child = spawn(
	'pnpm',
	['exec', 'playwright', 'test', '--project=app', `--workers=${WORKERS}`, ...process.argv.slice(2)],
	{ cwd: APP, stdio: 'inherit' }
);
child.on('exit', (code, signal) => {
	void Promise.all(spinners.map((spinner) => spinner.terminate())).then(() =>
		process.exit(code ?? (signal != null ? 1 : 0))
	);
});
