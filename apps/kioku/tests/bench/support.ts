import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { BENCH_WORKSPACE_VERSION, writeBenchWorkspace } from './workspace';

const LOCAL = path.join(import.meta.dirname, '..', '..', '.local', 'bench');

/**
 * A fresh copy of the benchmark's workspace for this run, cloned from one made once per version of the generator, so
 * a run starts from the same files whatever the last one wrote. The copy is a clone on APFS, so it costs little.
 */
export function benchWorkspace(): { root: string; remove: () => void } {
	const template = path.join(LOCAL, `template-${String(BENCH_WORKSPACE_VERSION)}`);
	if (!fs.existsSync(path.join(template, '.git'))) {
		fs.rmSync(template, { recursive: true, force: true });
		writeBenchWorkspace(template);
	}
	const root = path.join(LOCAL, `run-${String(process.pid)}`);
	fs.rmSync(root, { recursive: true, force: true });
	execFileSync('cp', ['-c', '-R', template, root]);
	return {
		root: fs.realpathSync(root),
		remove: () => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 })
	};
}

/**
 * Times one input to the frame that shows its result: from the input event, as the window takes it in the capture
 * phase, a press, a key or the release that ends a drag, to the end of the frame in which `isShown` first holds, which is read once per animation frame. `isShown` is
 * the source of a function run in the window; it must not hold before the input. A task posted from that frame's
 * animation callback runs once the frame is drawn, so the time includes the style, layout and paint of the result.
 */
export async function timeInput(
	page: Page,
	act: () => Promise<void>,
	isShown: string
): Promise<number> {
	await page.evaluate((source) => {
		const shown = (0, eval)(`(${source})`) as () => boolean;
		if (shown()) {
			throw new Error(`Already shown before the input: ${source}`);
		}
		const run = { start: -1, end: -1 };
		(window as unknown as { kiokuBench: typeof run }).kiokuBench = run;
		const onInput = (): void => {
			if (run.start < 0) {
				run.start = performance.now();
			}
		};
		const types = ['pointerdown', 'pointerup', 'keydown'] as const;
		for (const type of types) {
			window.addEventListener(type, onInput, { capture: true });
		}
		const tick = (): void => {
			if (run.start >= 0 && shown()) {
				const channel = new MessageChannel();
				channel.port1.onmessage = () => {
					run.end = performance.now();
					for (const type of types) {
						window.removeEventListener(type, onInput, { capture: true });
					}
				};
				channel.port2.postMessage(null);
				return;
			}
			requestAnimationFrame(tick);
		};
		requestAnimationFrame(tick);
	}, isShown);
	await act();
	const handle = await page.waitForFunction(
		() => {
			const run = (window as unknown as { kiokuBench: { start: number; end: number } }).kiokuBench;
			return run.end >= 0 ? run.end - run.start : null;
		},
		null,
		{ timeout: 60_000 }
	);
	return round((await handle.jsonValue()) ?? Number.NaN);
}

/**
 * The gaps between animation frames while `act` runs in the window, such as a scroll, in milliseconds: at 60 Hz a gap
 * of 17 is a frame on time and 33 one dropped
 */
export async function frameGaps(page: Page, act: string): Promise<number[]> {
	return page.evaluate(async (source) => {
		const step = (0, eval)(`(${source})`) as (frame: number) => boolean;
		return new Promise<number[]>((resolve) => {
			const gaps: number[] = [];
			let last = -1;
			let frame = 0;
			const tick = (time: number): void => {
				if (last >= 0) {
					gaps.push(time - last);
				}
				last = time;
				if (step(frame++)) {
					requestAnimationFrame(tick);
				} else {
					requestAnimationFrame(() => resolve(gaps));
				}
			};
			requestAnimationFrame(tick);
		});
	}, act);
}

/**
 * Waits until the window has nothing on its way, its `whenIdle` (src/lib/idle.ts) after a timer longer than its own
 * short ones, so one scenario's saves and reads don't land in the next one's time
 */
export async function settle(page: Page, ms = 300): Promise<void> {
	const busy = await page.evaluate(async (delay) => {
		await new Promise((resolve) => setTimeout(resolve, delay));
		const hooks = (
			window as unknown as {
				__kioku?: { whenIdle?: () => Promise<void>; busyParts?: () => string[] };
			}
		).__kioku;
		const late = new Promise<'late'>((resolve) => setTimeout(() => resolve('late'), 20_000));
		return (await Promise.race([hooks?.whenIdle?.(), late])) === 'late'
			? (hooks?.busyParts?.() ?? [])
			: [];
	}, ms);
	if (busy.length > 0) {
		throw new Error(`The window stayed busy: ${busy.join(', ')}`);
	}
}

// MARK: - Results

export interface TScenario {
	name: string;
	/** Milliseconds a person still feels as instant for this scenario */
	budget: number;
	/** Each run's milliseconds */
	runs: number[];
	/** What the number is, when it isn't the median of the runs, such as the 95th percentile of frame gaps */
	measure?: 'median' | 'p95';
}

export function median(values: readonly number[]): number {
	return percentile(values, 50);
}

export function percentile(values: readonly number[], p: number): number {
	const sorted = [...values].sort((a, b) => a - b);
	if (sorted.length === 0) {
		return Number.NaN;
	}
	return (
		sorted[Math.min(sorted.length - 1, Math.floor(((sorted.length - 1) * p) / 100 + 0.5))] ?? 0
	);
}

export function valueOf(scenario: TScenario): number {
	return round(scenario.measure === 'p95' ? percentile(scenario.runs, 95) : median(scenario.runs));
}

/** The results as a table, each scenario's value beside its budget, and a JSON copy in `.local/bench/` */
export function report(scenarios: readonly TScenario[]): string {
	const rows = scenarios.map((scenario) => {
		const value = valueOf(scenario);
		const mark = value > scenario.budget ? 'over' : '';
		return [
			scenario.name,
			`${String(value)}${scenario.measure === 'p95' ? ' (p95)' : ''}`,
			String(scenario.budget),
			mark,
			scenario.runs.map((run) => String(Math.round(run))).join(' ')
		];
	});
	const header = ['Scenario', 'ms', 'Budget', '', 'Runs'];
	const widths = header.map((title, i) =>
		Math.max(title.length, ...rows.map((row) => (row[i] ?? '').length))
	);
	const line = (cells: string[]): string =>
		cells
			.map((cell, i) => cell.padEnd(widths[i] ?? 0))
			.join('  ')
			.trimEnd();
	fs.mkdirSync(LOCAL, { recursive: true });
	const stamp = new Date().toISOString().replace(/[:.]/g, '-');
	fs.writeFileSync(
		path.join(LOCAL, `results-${stamp}.json`),
		JSON.stringify(
			scenarios.map((scenario) => ({ ...scenario, value: valueOf(scenario) })),
			null,
			'\t'
		)
	);
	return [line(header), ...rows.map(line)].join('\n');
}

function round(ms: number): number {
	return Math.round(ms * 10) / 10;
}
