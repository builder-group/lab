import { describe, expect, it } from 'vitest';
import type { TCore } from '@/environment/core';
import { pinMarks, pinThings, type TPinThing } from './pins';
import type { TScene, TScenePlacement, TSceneRun } from './scene';

function placement(id: string, x: number, y: number, width: number, height: number): TScenePlacement {
	return {
		id,
		placement: { canvasId: 'c', partId: 'p', x, y, rotation: 0, frameId: null, groupId: null, label: null },
		definition: { id: 'p', name: 'p', ports: [] } as unknown as TCore.PartDefinition,
		shape: { width, height, isTrueScale: true, ports: [] },
		ports: new Map()
	} as unknown as TScenePlacement;
}

function run(id: string, route: { x: number; y: number }[]): TSceneRun {
	return { id, route, drawn: route, box: { x: 0, y: 0, width: 0, height: 0 } } as unknown as TSceneRun;
}

function sceneOf(placements: TScenePlacement[], runs: TSceneRun[]): TScene {
	return { zoom: 1, placements, placementById: new Map(placements.map((item) => [item.id, item])), runs, runById: new Map(runs.map((item) => [item.id, item])) } as unknown as TScene;
}

function finding(severity: TCore.Severity, placementIds: string[], runIds: string[], isDismissed = false): TCore.Finding {
	return { severity, placementIds, runIds, isDismissed, instanceKey: `${severity}:${placementIds.join()}:${runIds.join()}`, title: severity } as unknown as TCore.Finding;
}

describe('pinThings', () => {
	it('should give every thing a gathering finding concerns its own mark, worst first', () => {
		const scene = sceneOf([placement('a', 0, 0, 100, 100)], [run('r', [{ x: 200, y: 0 }, { x: 400, y: 0 }])]);
		const things = pinThings(scene, [finding('not-verified', ['a'], ['r']), finding('error', ['a'], [])]);

		expect(things.map((thing) => [thing.key, thing.worst])).toEqual([
			['p:a', 'error'],
			['r:r', 'not-verified']
		]);
	});

	it('should leave out notes, what is dismissed and what is not on this canvas', () => {
		const scene = sceneOf([placement('a', 0, 0, 100, 100)], []);

		expect(pinThings(scene, [finding('info', ['a'], []), finding('error', ['a'], [], true), finding('error', ['elsewhere'], [])])).toEqual([]);
	});
});

describe('pinThings on what follows from a fault', () => {
	const scene = sceneOf([placement('a', 0, 0, 100, 100), placement('b', 200, 0, 100, 100)], []);
	const origin = { ...finding('error', ['a'], []), instanceKey: 'origin' };
	const follower = { ...finding('error', ['b'], []), instanceKey: 'follows', consequenceOf: 'origin' };

	it('should mark only what follows as quieter, at its own severity', () => {
		const things = pinThings(scene, [origin, follower]);

		expect(things.map((thing) => [thing.key, thing.worst, thing.isConsequence])).toEqual([
			['p:a', 'error', false],
			['p:b', 'error', true]
		]);
	});

	it('should mark it fully with the fault dismissed, or with a problem of its own as bad', () => {
		expect(pinThings(scene, [{ ...origin, isDismissed: true }, follower]).map((thing) => thing.isConsequence)).toEqual([false]);
		const things = pinThings(scene, [origin, follower, { ...finding('error', ['b'], []), instanceKey: 'own' }]);
		expect(things.find((thing) => thing.key === 'p:b')?.findings[0]?.instanceKey).toBe('own');
		expect(things.find((thing) => thing.key === 'p:b')?.isConsequence).toBe(false);
	});
});

describe('pinMarks', () => {
	const thing = (key: string, kind: 'placement' | 'run', id: string): TPinThing => ({ key, ref: { kind, id }, findings: [], worst: 'error' });

	it('should put a connection\'s mark on a stretch no part covers', () => {
		const scene = sceneOf([placement('a', 400, -50, 200, 100)], [run('r', [{ x: 0, y: 0 }, { x: 1000, y: 0 }])]);
		const [mark] = pinMarks(scene, [thing('r:r', 'run', 'r')], 1);

		expect(mark?.y).toBe(0);
		expect((mark?.x ?? 0) < 390 || (mark?.x ?? 0) > 610).toBe(true);
	});

	it('should sit on a part\'s own corner, and try another when a neighbour takes the first', () => {
		const scene = sceneOf([placement('a', 0, 100, 100, 100), placement('b', 100, 0, 100, 100)], []);
		const [mark] = pinMarks(scene, [thing('p:a', 'placement', 'a')], 1);

		expect(mark?.x).toBe(0);
		expect(mark?.y).toBe(100);
	});

	it('should keep a part\'s mark off a line passing it', () => {
		const scene = sceneOf([placement('a', 0, 0, 100, 100)], [run('passing', [{ x: 100, y: -50 }, { x: 100, y: 40 }])]);
		const [mark] = pinMarks(scene, [thing('p:a', 'placement', 'a')], 1);

		expect(mark).toMatchObject({ x: 0, y: 0 });
	});

	it('should collapse marks close together on screen, and part them as the zoom grows', () => {
		const scene = sceneOf([], [run('r1', [{ x: 0, y: 0 }, { x: 100, y: 0 }]), run('r2', [{ x: 0, y: 50 }, { x: 100, y: 50 }])]);
		const things = [thing('r:r1', 'run', 'r1'), thing('r:r2', 'run', 'r2')];

		expect(pinMarks(scene, things, 0.2)).toHaveLength(1);
		expect(pinMarks(scene, things, 0.2)[0]?.things).toHaveLength(2);
		expect(pinMarks(scene, things, 1)).toHaveLength(2);
	});

	it('should keep what the person is looking at apart', () => {
		const scene = sceneOf([], [run('r1', [{ x: 0, y: 0 }, { x: 100, y: 0 }]), run('r2', [{ x: 0, y: 50 }, { x: 100, y: 50 }])]);
		const things = [thing('r:r1', 'run', 'r1'), thing('r:r2', 'run', 'r2')];

		expect(pinMarks(scene, things, 0.2, new Set(['r:r2']))).toHaveLength(2);
	});
});
