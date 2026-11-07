import { describe, expect, it } from 'vitest';
import { emptyProject, type TCore } from '@/environment/core';
import { applyCommands, type TCommandCall } from '@/modules/project/commands';
import { partOf, samplePack } from '@/test-packs';
import { describeChanges, diffProjects } from './changes';

function applied(project: TCore.Project, commands: TCommandCall[]): TCore.Project {
	const [isOk, error, next] = applyCommands(project, commands);
	if (!isOk) {
		throw new Error(error.message);
	}
	return next;
}

function withBattery(): TCore.Project {
	return applied(emptyProject(), [
		{ name: 'part.add', input: { id: 'battery', definition: partOf(samplePack(), 'core-sample/battery') } },
		{ name: 'placement.add', input: { id: 'a', canvasId: 'canvas-1', partId: 'battery', x: 0, y: 0 } }
	]);
}

describe('diffProjects function', () => {
	it('should say what was added, moved and removed', () => {
		const before = withBattery();
		const moved = applied(before, [
			{ name: 'placement.move', input: { id: 'a', x: 10, y: 0 } },
			{ name: 'placement.add', input: { id: 'b', canvasId: 'canvas-1', partId: 'battery', x: 0, y: 0 } }
		]);
		expect(diffProjects(before, moved)).toEqual({ placements: { added: ['b'], removed: [], changed: ['a'] } });

		const removed = applied(before, [{ name: 'placement.remove', input: { id: 'a' } }]);
		expect(diffProjects(before, removed)?.placements?.removed).toEqual(['a']);
	});

	it('should answer null when an edit leaves the project as it was', () => {
		const before = withBattery();
		expect(diffProjects(before, before)).toBeNull();
		const same = applied(before, [{ name: 'placement.move', input: { id: 'a', x: 0, y: 0 } }]);
		expect(same).not.toBe(before);
		expect(diffProjects(before, same)).toBeNull();
	});

	it('should notice the scenario, dismissals and canvases', () => {
		const before = withBattery();
		const on = applied(before, [{ name: 'scenario.setOn', input: { placementId: 'a', isOn: true } }]);
		expect(diffProjects(before, on)).toEqual({ scenario: true });
		const dismissed = applied(before, [{ name: 'finding.dismiss', input: { instanceKey: 'x' } }]);
		expect(diffProjects(before, dismissed)).toEqual({ dismissed: true });
		const conditions = applied(before, [{ name: 'project.setConditions', input: { conditions: { ambient: { value: 40, unit: 'degC', source: null } } } }]);
		expect(diffProjects(before, conditions)).toEqual({ conditions: true });
		const canvas = applied(before, [{ name: 'canvas.add', input: { id: 'c2', name: 'Water' } }]);
		expect(diffProjects(before, canvas)?.canvases?.added).toEqual(['c2']);
	});
});

describe('describeChanges function', () => {
	it('should read as plain words', () => {
		expect(describeChanges({ placements: { added: ['a', 'b'], removed: [], changed: [] }, runs: { added: ['r'], removed: [], changed: [] } })).toBe('Added 2 placed parts, 1 connection');
		expect(describeChanges({ placements: { added: [], removed: ['a'], changed: ['b'] } })).toBe('Changed 1 placed part. Removed 1 placed part');
		expect(describeChanges({ scenario: true })).toBe('Changed the simulation');
	});
});
