import { Ok } from 'tuple-result';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { THost, TRecoveryBridge, TRecoveryOffer, TUnsavedAnswer } from '@/environment/host/types';
import { samplePack } from '@/test-packs';
import { ProjectCx } from './ProjectCx';
import { RECOVERY_INTERVAL_MS } from './RecoveryCx';

interface TFakeRecovery extends TRecoveryBridge {
	copy: { name: string; path: string | null; text: string } | null;
	writes: number;
	left: Map<string, { offer: TRecoveryOffer; text: string }>;
}

function fakeRecovery(): TFakeRecovery {
	const recovery: TFakeRecovery = {
		copy: null,
		writes: 0,
		left: new Map(),
		write: async (name, path, text) => {
			recovery.copy = { name, path, text };
			recovery.writes += 1;
		},
		clear: async () => {
			recovery.copy = null;
		},
		offers: async () => [...recovery.left.values()].map(({ offer }) => offer),
		read: async (id) => recovery.left.get(id)?.text ?? null,
		discard: async (id) => {
			recovery.left.delete(id);
		}
	};
	return recovery;
}

const edit = (project: ProjectCx, id = 'n'): void => {
	project.run('note.add', { id, canvasId: 'canvas-1', x: 0, y: 0, text: 'work' });
};

describe('RecoveryCx class', () => {
	let saved: { path: string | null; text: string }[];
	let recovery: TFakeRecovery;
	let answer: TUnsavedAnswer;
	let project: ProjectCx;
	let stop: () => void;

	const createHost = (bridge: Partial<THost> = {}): THost => ({
		kind: 'browser',
		openProject: async () => Ok(null),
		saveProject: async (path, text) => {
			saved.push({ path, text });
			return Ok(path ?? 'chosen.yadori');
		},
		loadPacks: async () => Ok([{ origin: 'bundled', location: 'test', pack: samplePack(), issues: [] }]),
		onMenuCommand: () => () => undefined,
		recovery,
		...bridge
	});

	beforeEach(() => {
		vi.useFakeTimers();
		saved = [];
		recovery = fakeRecovery();
		answer = 'discard';
		project = new ProjectCx(createHost());
		stop = project.mount();
	});

	afterEach(() => {
		stop();
		vi.useRealTimers();
	});

	it('should keep a copy of unsaved work on its schedule, and only when something changed', async () => {
		await vi.advanceTimersByTimeAsync(RECOVERY_INTERVAL_MS);
		expect(recovery.writes).toBe(0);

		edit(project);
		await vi.advanceTimersByTimeAsync(RECOVERY_INTERVAL_MS);
		expect(recovery.writes).toBe(1);
		expect(recovery.copy?.text).toContain('work');
		expect(saved).toEqual([]);

		await vi.advanceTimersByTimeAsync(RECOVERY_INTERVAL_MS * 3);
		expect(recovery.writes).toBe(1);
	});

	it('should remove the copy once the work is saved', async () => {
		edit(project);
		await vi.advanceTimersByTimeAsync(RECOVERY_INTERVAL_MS);
		expect(recovery.copy).not.toBeNull();
		await project.saveTo('/a/van.yadori');
		await vi.advanceTimersByTimeAsync(0);
		expect(recovery.copy).toBeNull();
	});

	it('should remove the copy when the person discards the work', async () => {
		const asked = new ProjectCx(createHost({ window: { askUnsaved: async () => answer } as unknown as THost['window'] }));
		const stopAsked = asked.recovery?.mount();
		edit(asked);
		await vi.advanceTimersByTimeAsync(RECOVERY_INTERVAL_MS);
		expect(recovery.copy).not.toBeNull();
		await asked.whenSafe(() => undefined);
		expect(recovery.copy).toBeNull();
		stopAsked?.();
	});

	it('should keep the copy when the person cancels', async () => {
		answer = 'cancel';
		const asked = new ProjectCx(createHost({ window: { askUnsaved: async () => answer } as unknown as THost['window'] }));
		const stopAsked = asked.recovery?.mount();
		edit(asked);
		await vi.advanceTimersByTimeAsync(RECOVERY_INTERVAL_MS);
		await asked.whenSafe(() => undefined);
		expect(recovery.copy).not.toBeNull();
		stopAsked?.();
	});

	it('should not copy in the middle of a gesture', async () => {
		project.beginGesture();
		edit(project);
		await vi.advanceTimersByTimeAsync(RECOVERY_INTERVAL_MS);
		expect(recovery.writes).toBe(0);
		project.commitGesture();
		await vi.advanceTimersByTimeAsync(RECOVERY_INTERVAL_MS);
		expect(recovery.writes).toBe(1);
	});

	describe('what another run of the app left', () => {
		const leftBehind = (id: string, path: string | null, text: string): void => {
			recovery.left.set(id, { offer: { id, name: `Project ${id}`, path, savedAt: 1 }, text });
		};

		const textWithNote = (): string => {
			const other = new ProjectCx(createHost({ recovery: fakeRecovery() }));
			edit(other, 'from-the-copy');
			return JSON.stringify(other.$document.value);
		};

		beforeEach(async () => {
			stop();
			recovery = fakeRecovery();
			leftBehind('one', '/a/van.yadori', textWithNote());
			leftBehind('two', null, textWithNote());
			project = new ProjectCx(createHost());
			stop = project.mount();
			await vi.advanceTimersByTimeAsync(0);
		});

		it('should offer each one, and write nothing to the person\'s file by itself', async () => {
			expect(project.recovery?.$offers.value.map((offer) => offer.id)).toEqual(['one', 'two']);
			await vi.advanceTimersByTimeAsync(RECOVERY_INTERVAL_MS * 2);
			expect(saved).toEqual([]);
			expect(project.$isDirty.value).toBe(false);
		});

		it('should bring one back as unsaved changes to its own file, with a copy of its own', async () => {
			expect(await project.recovery?.restore('one')).toBe(true);
			expect(project.$document.value.notes['from-the-copy']).toBeDefined();
			expect(project.$filePath.value).toBe('/a/van.yadori');
			expect(project.$isDirty.value).toBe(true);
			expect(saved).toEqual([]);
			expect(recovery.copy?.path).toBe('/a/van.yadori');
			expect(recovery.left.has('one')).toBe(false);
			expect(project.recovery?.$offers.value.map((offer) => offer.id)).toEqual(['two']);
		});

		it('should drop one when discarded and leave the rest', async () => {
			await project.recovery?.discard('two');
			expect(recovery.left.has('two')).toBe(false);
			expect(project.recovery?.$offers.value.map((offer) => offer.id)).toEqual(['one']);
		});

		it('should leave a copy that does not load on offer', async () => {
			leftBehind('bad', null, 'not a project');
			await project.recovery?.$offers.set([...(project.recovery?.$offers.value ?? []), { id: 'bad', name: 'Bad', path: null, savedAt: 1 }]);
			expect(await project.recovery?.restore('bad')).toBe(false);
			expect(recovery.left.has('bad')).toBe(true);
		});
	});
});

describe('ProjectCx saving', () => {
	it('should run saves one after another, in the order they were asked for', async () => {
		const events: string[] = [];
		const resolvers: (() => void)[] = [];
		const host: THost = {
			kind: 'browser',
			openProject: async () => Ok(null),
			saveProject: async (path) => {
				events.push(`start ${path}`);
				await new Promise<void>((resolve) => {
					resolvers.push(resolve);
				});
				events.push(`end ${path}`);
				return Ok(path);
			},
			loadPacks: async () => Ok([]),
			onMenuCommand: () => () => undefined
		};
		const project = new ProjectCx(host);
		const both = Promise.all([project.saveTo('/a.yadori'), project.saveTo('/b.yadori')]);
		await vi.waitFor(() => {
			expect(events).toEqual(['start /a.yadori']);
		});
		resolvers[0]?.();
		await vi.waitFor(() => {
			expect(events).toEqual(['start /a.yadori', 'end /a.yadori', 'start /b.yadori']);
		});
		resolvers[1]?.();
		await both;
		expect(project.$filePath.value).toBe('/b.yadori');
	});
});
