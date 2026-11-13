import { beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { emptyProject, initCoreSync, type TCore } from '@/environment/core';
import { applyCommands } from '@/modules/project';
import { alignCommands, clipOf, deleteCommands, distributeCommands, moveToCommands, findSplice, groupCommands, moveCommands, moveSetOf, pasteCommands, rotateCommands, spliceCommands, ungroupCommands } from './edits';
import { shortMaterialName } from './looks';
import { planRolls, rollOut, rollsOf } from './rolls';
import { buildScene, type TItemRef, type TScene } from './scene';

const fact = <T,>(value: T, unit: string | null = null): TCore.KnownFact<T> => ({ value, unit, source: null });

function definition(id: string, width: number, height: number, ports: [string, string, number, number][], material: TCore.Material | null = null): TCore.PartDefinition {
	return {
		id,
		name: id,
		brand: null,
		model: null,
		category: null,
		unit: 'piece',
		body: material != null ? null : { width: fact(width, 'mm'), height: fact(height, 'mm'), depth: null },
		art: null,
		image: null,
		referenceImage: null,
		ports: ports.map(([portId, kind, x, y]) => ({ id: portId, name: portId, kind, x, y })),
		material,
		price: null
	};
}

const KINDS = new Map<string, TCore.PortKind>([['power', { id: 'power', name: 'Power', domain: 'd', connectsTo: ['power'] }]]);

function sceneOf(project: TCore.Project): TScene {
	return buildScene(project, project.canvases[0]?.id as string, KINDS, 1);
}

function run(project: TCore.Project, commands: { name: string; input: unknown }[]): TCore.Project {
	const [isOk, error, next] = applyCommands(project, commands);
	if (!isOk) {
		throw new Error(JSON.stringify(error));
	}
	return next;
}

let base: TCore.Project;
let canvasId: string;

beforeAll(() => {
	initCoreSync(readFileSync('src/environment/core/wasm/core_bg.wasm'));
	const empty = emptyProject();
	canvasId = empty.canvases[0]?.id as string;
	base = run(empty, [
		{ name: 'part.add', input: { id: 'box', definition: definition('box', 100, 50, [['a', 'power', 0, 25], ['b', 'power', 100, 25]]) } },
		{ name: 'part.add', input: { id: 'fuse', definition: definition('fuse', 40, 20, [['in', 'power', 0, 10], ['out', 'power', 40, 10]]) } },
		{ name: 'placement.add', input: { id: 'one', canvasId, partId: 'box', x: 0, y: 0 } },
		{ name: 'placement.add', input: { id: 'two', canvasId, partId: 'box', x: 400, y: 0 } },
		{ name: 'placement.add', input: { id: 'small', canvasId, partId: 'fuse', x: 200, y: 400 } },
		{
			name: 'run.add',
			input: {
				id: 'link',
				canvasId,
				route: [
					{ x: 100, y: 25 },
					{ x: 400, y: 25 }
				],
				conductors: [{ a: { placementId: 'one', portId: 'b' }, b: { placementId: 'two', portId: 'a' } }]
			}
		}
	]);
});

describe('moving', () => {
	it('should stretch a connection with one end moved and carry one with both', () => {
		const scene = sceneOf(base);
		const oneEnd = run(base, moveCommands(scene, moveSetOf(scene, [{ kind: 'placement', id: 'two' }]), 0, 100));
		expect(oneEnd.runs['link']?.route.at(-1)).toEqual({ x: 400, y: 125 });
		expect(oneEnd.runs['link']?.route[0]).toEqual({ x: 100, y: 25 });
		const both = run(base, moveCommands(scene, moveSetOf(scene, [{ kind: 'placement', id: 'one' }, { kind: 'placement', id: 'two' }]), 10, 20));
		expect(both.runs['link']?.route).toEqual([
			{ x: 110, y: 45 },
			{ x: 410, y: 45 }
		]);
	});

	it('should carry what a frame holds, and nested frames, with the frame', () => {
		const framed = run(base, [
			{ name: 'frame.add', input: { id: 'outer', canvasId, name: 'Outer', x: -50, y: -50, width: 300, height: 200 } },
			{ name: 'frame.add', input: { id: 'inner', canvasId, name: 'Inner', x: -20, y: -20, width: 200, height: 100, parentId: 'outer' } },
			{ name: 'placement.update', input: { id: 'one', frameId: 'inner' } }
		]);
		const scene = sceneOf(framed);
		const moved = run(framed, moveCommands(scene, moveSetOf(scene, [{ kind: 'frame', id: 'outer' }]), 100, 0));
		expect(moved.frames['outer']?.x).toBe(50);
		expect(moved.frames['inner']?.x).toBe(80);
		expect(moved.placements['one']?.x).toBe(100);
		expect(moved.placements['two']?.x).toBe(400);
		expect(moved.runs['link']?.route[0]).toEqual({ x: 200, y: 25 });
	});
});

describe('copying', () => {
	it('should copy parts with the connections between them, with fresh IDs', () => {
		const scene = sceneOf(base);
		const refs: TItemRef[] = [{ kind: 'placement', id: 'one' }, { kind: 'placement', id: 'two' }];
		const clip = clipOf(scene, moveSetOf(scene, refs), { x: 0, y: 0, width: 500, height: 50 });
		const pasted = pasteCommands(base, clip, canvasId, 0, 200);
		const next = run(base, pasted.commands);
		expect(Object.keys(next.placements)).toHaveLength(5);
		expect(Object.keys(next.runs)).toHaveLength(2);
		const copy = Object.entries(next.runs).find(([id]) => id !== 'link')?.[1];
		expect(copy?.route[0]).toEqual({ x: 100, y: 225 });
		expect(pasted.refs.filter((ref) => ref.kind === 'placement')).toHaveLength(2);
	});

	it('should leave out a connection with an end outside the copy', () => {
		const scene = sceneOf(base);
		const clip = clipOf(scene, moveSetOf(scene, [{ kind: 'placement', id: 'one' }]), { x: 0, y: 0, width: 100, height: 50 });
		expect(Object.keys(clip.runs)).toHaveLength(0);
	});
});

describe('rotating', () => {
	it('should turn a part in place, keeping its middle', () => {
		const scene = sceneOf(base);
		const next = run(base, rotateCommands(scene, [{ kind: 'placement', id: 'one' }], 1));
		expect(next.placements['one']).toMatchObject({ rotation: 1, x: 25, y: -25 });
		// Its port moved with it, and the connection still starts there
		expect(next.runs['link']?.route[0]).toEqual({ x: 50, y: 75 });
	});
});

describe('grouping', () => {
	it('should group loose things, nest whole groups, and ungroup one level', () => {
		const scene = sceneOf(base);
		const first = groupCommands(scene, [{ kind: 'placement', id: 'one' }, { kind: 'placement', id: 'two' }]);
		const grouped = run(base, first?.commands ?? []);
		const inner = grouped.placements['one']?.groupId as string;
		expect(grouped.placements['two']?.groupId).toBe(inner);

		const groupedScene = sceneOf(grouped);
		const second = groupCommands(groupedScene, [{ kind: 'placement', id: 'one' }, { kind: 'placement', id: 'two' }, { kind: 'placement', id: 'small' }]);
		const nested = run(grouped, second?.commands ?? []);
		expect(nested.groups[inner]?.parentId).toBe(second?.id);
		expect(nested.placements['small']?.groupId).toBe(second?.id);

		const undone = run(nested, ungroupCommands(sceneOf(nested), [{ kind: 'placement', id: 'small' }]));
		expect(undone.groups[inner]?.parentId).toBeNull();
		expect(undone.placements['small']?.groupId).toBeNull();
	});
});

describe('deleting', () => {
	it('should take connections with their parts, without failing on either order', () => {
		const scene = sceneOf(base);
		const next = run(base, deleteCommands(scene, [{ kind: 'placement', id: 'one' }, { kind: 'run', id: 'link' }]));
		expect(Object.keys(next.runs)).toHaveLength(0);
		expect(next.placements['one']).toBeUndefined();
		expect(next.parts['box']).toBeDefined();
	});
});

describe('splicing', () => {
	it('should find the connection under a part and place the part on its line', () => {
		const scene = sceneOf(base);
		const fuse = base.parts['fuse']?.definition as TCore.PartDefinition;
		const splice = findSplice(scene, fuse, { x: 220, y: 22, width: 40, height: 20 }, new Set());
		expect(splice).toMatchObject({ runId: 'link', inPort: 'in', outPort: 'out', x: 220, y: 15 });
	});

	it('should not splice a part with no second port', () => {
		const scene = sceneOf(base);
		const single = definition('single', 40, 20, [['only', 'power', 0, 10]]);
		expect(findSplice(scene, single, { x: 220, y: 15, width: 40, height: 20 }, new Set())).toBeNull();
	});

	it('should split the connection in two, keeping both far ends', () => {
		const scene = sceneOf(base);
		const fuse = base.parts['fuse']?.definition as TCore.PartDefinition;
		const splice = findSplice(scene, fuse, { x: 220, y: 22, width: 40, height: 20 }, new Set());
		if (splice == null) {
			throw new Error('No splice');
		}
		const placement = { ...(base.placements['small'] as TCore.Placement), x: splice.x, y: splice.y };
		const moved = run(base, [{ name: 'placement.move', input: { id: 'small', x: splice.x, y: splice.y } }]);
		const next = run(moved, spliceCommands(sceneOf(moved), splice, 'small', placement, fuse));
		const runs = Object.values(next.runs);
		expect(runs).toHaveLength(2);
		expect(runs.map((one) => one.conductors[0]?.a.placementId).sort()).toEqual(['one', 'small']);
		expect(runs.map((one) => one.conductors[0]?.b.placementId).sort()).toEqual(['small', 'two']);
		const lengths = runs.map((one) => one.length.metres ?? 0);
		expect(lengths.reduce((sum, value) => sum + value, 0)).toBeCloseTo(0.26);
	});
});

describe('rolls', () => {
	it('should always offer the undecided roll, and the materials on the list', () => {
		const withCable = run(base, [{ name: 'part.add', input: { id: 'cable', definition: definition('cable', 0, 0, [], { kind: 'cable', rollLengths: [10] }) } }]);
		const rolls = rollsOf(withCable, null, KINDS);
		expect(rolls.map((roll) => roll.materialId)).toEqual([null, 'cable']);
		expect(rolls[1]?.left).toBe(10);
	});

	const plainRoll = { materialId: 'cable', name: 'Cable', shortName: 'Cable', definition: null, look: { color: '', tint: '', pattern: 'solid' as const, stripes: [] }, used: 0, isEstimate: true };

	it('should tick down, then open a new roll as one connection cannot be joined from leftovers', () => {
		const roll = { ...plainRoll, lengths: [10], rollLength: 10, left: 1, demands: [9], rollCount: 1 };
		expect(rollOut(roll, 0.4)).toEqual({ left: 0.5999999999999996, rollLength: 10, opensNewRoll: false, isTooLong: false });
		expect(rollOut(roll, 3)).toEqual({ left: 7, rollLength: 10, opensNewRoll: true, isTooLong: false });
		expect(rollOut(roll, 12)).toEqual({ left: 0, rollLength: 10, opensNewRoll: true, isTooLong: true });
	});

	it('should grow a roll to a longer size before opening another, as the plan does', () => {
		const roll = { ...plainRoll, lengths: [5, 10], rollLength: 5, left: 4, demands: [1], rollCount: 1 };
		expect(rollOut(roll, 6)).toEqual({ left: 3, rollLength: 10, opensNewRoll: false, isTooLong: false });
		expect(rollOut(roll, 9.5)).toEqual({ left: 4, rollLength: 10, opensNewRoll: true, isTooLong: false });
	});

	it('should plan as the analysis does: longest first, onto the first with room, each shrunk to fit', () => {
		expect(planRolls([6, 6, 6], [10]).map((roll) => roll.used)).toEqual([6, 6, 6]);
		expect(planRolls([1, 9], [10]).map((roll) => roll.used)).toEqual([10]);
		expect(planRolls([1], [5, 10]).map((roll) => roll.length)).toEqual([5]);
		expect(planRolls([7, 1], [5, 10]).map((roll) => roll.length)).toEqual([10]);
	});

	it('should have nothing to count on the undecided roll or one cut to length', () => {
		const roll = { ...plainRoll, materialId: null, name: 'Undecided', isEstimate: false, lengths: [], rollLength: null, left: null, demands: [], rollCount: 0 };
		expect(rollOut(roll, 3)).toEqual({ left: null, rollLength: null, opensNewRoll: false, isTooLong: false });
	});
});

describe('shortMaterialName', () => {
	it('should say a material in a few characters, from any pack', () => {
		expect(shortMaterialName('Battery cable 2/0 AWG')).toBe('2/0 AWG');
		expect(shortMaterialName('H07V-K 25 mm2')).toBe('25 mm²');
		expect(shortMaterialName('PEX-A pipe 1/2"')).toBe('1/2"');
		expect(shortMaterialName('AC cable 3G2.5')).toBe('3G2.5');
		expect(shortMaterialName('Cable 6 mm², red')).toBe('6 mm²');
		expect(shortMaterialName('VE.Direct cable')).toBe('VE.Direct cable');
	});
});

describe('alignCommands and distributeCommands', () => {
	function three(): TCore.Project {
		const part = definition('box', 100, 50, [['a', 'power', 0, 25], ['b', 'power', 100, 25]]);
		const start = emptyProject();
		const canvasId = start.canvases[0]?.id as string;
		return run(start, [
			{ name: 'part.add', input: { id: 'box', definition: part } },
			{ name: 'placement.add', input: { id: 'one', canvasId, partId: 'box', x: 0, y: 0 } },
			{ name: 'placement.add', input: { id: 'two', canvasId, partId: 'box', x: 300, y: 80 } },
			{ name: 'placement.add', input: { id: 'three', canvasId, partId: 'box', x: 1000, y: 200 } },
			{ name: 'run.add', input: { id: 'wire', canvasId, route: [{ x: 100, y: 25 }, { x: 300, y: 25 }, { x: 300, y: 105 }], conductors: [{ a: { placementId: 'one', portId: 'b' }, b: { placementId: 'two', portId: 'a' } }] } }
		]);
	}
	const refs: TItemRef[] = ['one', 'two', 'three'].map((id) => ({ kind: 'placement', id }));

	it('should line up to the outermost edge, and the outermost stays', () => {
		const project = three();
		const next = run(project, alignCommands(sceneOf(project), refs, 'bottom'));
		expect(next.placements['three']?.y).toBe(200);
		expect(next.placements['one']?.y).toBe(200);
		expect(next.placements['two']?.y).toBe(200);
	});

	it('should keep a connection on the ports of both ends when they move by different amounts', () => {
		const project = three();
		const next = run(project, alignCommands(sceneOf(project), refs, 'right'));
		const route = next.runs['wire']?.route ?? [];
		expect(route[0]).toEqual({ x: 100 + 1000, y: 25 });
		expect(route.at(-1)).toEqual({ x: 300 + 700, y: 105 });
	});

	it('should even out the gaps, with the first and last staying', () => {
		const project = three();
		const next = run(project, distributeCommands(sceneOf(project), refs, 'x'));
		expect(next.placements['one']?.x).toBe(0);
		expect(next.placements['three']?.x).toBe(1000);
		expect(next.placements['two']?.x).toBe(500);
	});

	it('should move what is selected as one to a spot', () => {
		const project = three();
		const next = run(project, moveToCommands(sceneOf(project), refs.slice(0, 2), { x: 50 }));
		expect(next.placements['one']?.x).toBe(50);
		expect(next.placements['two']?.x).toBe(350);
		expect(next.placements['three']?.x).toBe(1000);
	});
});
