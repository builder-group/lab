/**
 * Whether the window has work in flight, for the e2e tests' `settled()`, which acts or checks only once nothing is
 * on its way: each part that can have work waiting, such as a write, a save on a timer, a read of a file again or the
 * change list read after a save, tells it through `watchBusy`. Between two links of a chain, such as a save, then the
 * change list, then the next version's name, one of them is always busy, so `whenIdle` can't return in the middle.
 *
 * Development builds and the benchmark's build only, see `IS_TRACKED`: in a release build `watchBusy` keeps nothing
 * and `whenIdle` isn't on `window.__kioku`.
 */

/** Whether this build tracks work in flight: a development build, or the release build `pnpm bench` times */
const IS_TRACKED = import.meta.env.DEV || import.meta.env.VITE_KIOKU_BENCH === '1';

const parts = new Map<number, { name: string; isBusy: () => boolean }>();
let nextId = 0;

/** Counts `isBusy` as work in flight while it answers `true`, named `name` when `whenIdle` gives up; returns the stop */
export function watchBusy(name: string, isBusy: () => boolean): () => void {
	if (!IS_TRACKED) {
		return () => {};
	}
	const id = nextId++;
	parts.set(id, { name, isBusy });
	return () => void parts.delete(id);
}

/** Counts `work` as in flight until it settles, and answers it */
export function busyUntil<T>(name: string, work: Promise<T>): Promise<T> {
	const stop = watchBusy(name, () => true);
	void work.then(stop, stop);
	return work;
}

/** The names of the parts busy now */
export function busyParts(): string[] {
	return [...parts.values()].filter((part) => part.isBusy()).map((part) => part.name);
}

/**
 * Resolves once no part is busy at two checks a timer apart, so work that one part hands to another through a timer
 * or an event counts as in flight
 */
export async function whenIdle(): Promise<void> {
	for (let quiet = 0; quiet < 2;) {
		await new Promise((resolve) => window.setTimeout(resolve, CHECK_MS));
		quiet = busyParts().length > 0 ? 0 : quiet + 1;
	}
}

const CHECK_MS = 20;

if (IS_TRACKED && typeof window !== 'undefined') {
	const hooks = ((window as unknown as { __kioku?: Record<string, unknown> }).__kioku ??= {});
	hooks['whenIdle'] = whenIdle;
	hooks['busyParts'] = busyParts;
}
