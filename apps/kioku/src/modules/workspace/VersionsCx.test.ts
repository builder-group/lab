// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FilesChanged } from '@/environment';
import { VersionsCx } from './VersionsCx';

const fake = vi.hoisted(() => ({
	changes: vi.fn(() => Promise.resolve([])),
	told: [] as ((change: FilesChanged) => void)[]
}));

// Rust's answers, and the watcher's events told by hand
vi.mock('@/environment', async (importOriginal) => {
	const original = await importOriginal<typeof import('@/environment')>();
	return {
		...original,
		commands: {
			changes: fake.changes,
			syncStatus: () =>
				Promise.resolve({ remote: null, ahead: 0, behind: 0, branch: null, isDefaultBranch: true }),
			versionOnClose: () => Promise.resolve(null),
			versionMessage: () => Promise.resolve(null)
		},
		onFilesChanged: (_root: string, handler: (change: FilesChanged) => void) => {
			fake.told.push(handler);
			return () => {};
		},
		onVersionsChanged: () => () => {}
	};
});

vi.mock('@/components', async (importOriginal) => ({
	...(await importOriginal<typeof import('@/components')>()),
	tellError: vi.fn()
}));

describe('VersionsCx', () => {
	beforeEach(() => {
		vi.useFakeTimers();
		fake.changes.mockClear();
		fake.told.length = 0;
	});
	afterEach(() => vi.useRealTimers());

	it('should ask nothing while nothing changes under a watcher, and read the changes once it tells of a change', async () => {
		const unmount = new VersionsCx('/garden', async () => {}, true).mount();
		await vi.advanceTimersByTimeAsync(0);
		fake.changes.mockClear();

		await vi.advanceTimersByTimeAsync(10 * 60_000);
		expect(fake.changes).not.toHaveBeenCalled();

		fake.told.forEach((tell) =>
			tell({ root: '/garden', paths: ['compost.md'], agent: null, external: true })
		);
		await vi.advanceTimersByTimeAsync(0);
		expect(fake.changes).toHaveBeenCalledTimes(1);
		unmount();
	});

	it('should read the changes now and then without a watcher', async () => {
		const unmount = new VersionsCx('/garden', async () => {}, false).mount();
		await vi.advanceTimersByTimeAsync(0);
		fake.changes.mockClear();

		await vi.advanceTimersByTimeAsync(60_000);
		expect(fake.changes.mock.calls.length).toBeGreaterThan(1);
		unmount();
	});
});
