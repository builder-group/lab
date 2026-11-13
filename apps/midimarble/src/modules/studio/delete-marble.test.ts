import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { deleteMarblesNotice } from '@/modules/music';
import { createHistory, createMarble, createProject, type TMarble, type TProject, type TSong } from '@/modules/project';
import { deleteMarble } from './commands';
import { StudioCx } from './StudioCx';

const midi: TSong = { id: 'midi', name: 'tune.mid', kind: 'midi', path: 'audio/tune.mid', start: 0.5, backing: [] };
const recording: TSong = { id: 'take', name: 'take.wav', kind: 'audio', path: 'audio/take.wav', start: 0, backing: [] };

function marble(index: number, hits: TMarble['hits']): TMarble {
	return { ...createMarble(index, { x: index * 0.1, y: 0.6 }, `marble-${index + 1}`), hits };
}

function project(): TProject {
	const tune = Array.from({ length: 3 }, (_, index) => ({ id: `m${index}`, time: 0.5 + index * 0.5, pitch: 60 + index, songId: 'midi' }));
	return {
		...createProject({ title: 'Delete' }),
		songs: [midi, recording],
		marbles: [marble(0, [...tune, { id: 'r0', time: 2.5, songId: 'take' }, { id: 'own', time: 3 }]), marble(1, [{ id: 'm9', time: 4, pitch: 50, songId: 'midi' }])]
	};
}

describe('Delete Marble', () => {
	beforeEach(() => {
		vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined });
	});

	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it("should make a MIDI song's notes Backing in the same undo step, say so, and bring them back with Undo", () => {
		// Prepare
		const cx = new StudioCx();
		cx.$history.set(createHistory(project()));
		const first = cx.project?.marbles[0];
		if (first == null) throw new Error('No marble');

		// Act
		deleteMarble(cx, first);

		// Assert
		expect(cx.project?.marbles.map((item) => item.id)).toEqual(['marble-2']);
		expect(cx.project?.songs[0]?.backing.map((hit) => hit.id)).toEqual(['m0', 'm1', 'm2']);
		expect(cx.project?.songs[1]?.backing).toEqual([]);
		expect(cx.undoLabel).toBe('Delete Marble');
		expect(cx.$notice.get()?.message).toBe('Deleted Marble 1. 3 of its notes are Backing now.');
		expect(cx.$notice.get()?.actions?.map((action) => action.label)).toContain('Undo');

		// Act
		cx.undo();

		// Assert
		expect(cx.project?.marbles[0]?.hits.map((hit) => hit.id)).toEqual(['m0', 'm1', 'm2', 'r0', 'own']);
		expect(cx.project?.songs[0]?.backing).toEqual([]);
	});

	it('should say where the notes went in plain words', () => {
		const base = project();
		const [first, second] = base.marbles;
		if (first == null || second == null) throw new Error('No marbles');
		expect(deleteMarblesNotice(base, [second])).toBe('Deleted Marble 2. Its note is Backing now.');
		expect(deleteMarblesNotice(base, [{ ...first, hits: first.hits.slice(0, 3) }])).toBe('Deleted Marble 1. Its 3 notes are Backing now.');
		expect(deleteMarblesNotice(base, [{ ...first, hits: first.hits.slice(3) }])).toBe('Deleted Marble 1.');
		expect(deleteMarblesNotice(base, [first, second])).toBe('Deleted 2 marbles. 4 of their notes are Backing now.');
	});
});
