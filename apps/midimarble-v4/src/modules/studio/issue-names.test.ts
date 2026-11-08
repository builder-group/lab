import { describe, expect, it } from 'vitest';
import type { TExportPreflight, TPreflightIssue } from '@/modules/building';
import { createProject, type TPiece, type TProject } from '@/modules/project';
import { layerName, withLayerNames } from './issue-names';

function projectWithCurvedRail(): TProject {
	const project = createProject();
	const rail = { id: 'r1', type: 'rail', name: 'Rail 1', params: {} } as unknown as TPiece;
	const rail12 = { id: 'r12', type: 'rail', name: 'Rail 12', params: {} } as unknown as TPiece;
	const group = { id: 'g1', name: 'Curved Rail', pieceIds: ['r1'], pattern: { kind: 'longRail', hitIds: [] } } as unknown as TProject['track']['groups'][number];
	return { ...project, track: { ...project.track, pieces: [rail, rail12], groups: [group] } };
}

describe('layerName', () => {
	it('names the piece of a one-piece Pattern by its Pattern, as Layers and the timeline show it', () => {
		const project = projectWithCurvedRail();
		expect(layerName(project, 'r1')).toBe('Curved Rail');
		expect(layerName(project, 'r12')).toBe('Rail 12');
	});
});

describe('withLayerNames', () => {
	it('names a Curved Rail in a tip as Layers does, and leaves a longer name with the same start alone', () => {
		const project = projectWithCurvedRail();
		const back = { id: 'return:r1', kind: 'strike', severity: 'info', title: 'Melody bounces back onto Rail 1', detail: 'After its note it lands on Rail 1 again.', target: { ids: ['p4', 'r1'] } } as TPreflightIssue;
		const other = { id: 'strike:r12', kind: 'strike', severity: 'warning', title: 'Melody strikes Rail 12 twice', target: { ids: ['r12'] } } as TPreflightIssue;
		const preflight: TExportPreflight = { state: 'checked', issues: [back, other], summary: '', warnings: 1, notes: 1, hitCount: 0, onTimeCount: 0 };
		const named = withLayerNames(project, preflight);
		expect(named.issues.map((issue) => issue.title)).toEqual(['Melody bounces back onto Curved Rail', 'Melody strikes Rail 12 twice']);
		expect(named.issues[0]?.detail).toBe('After its note it lands on Curved Rail again.');
		expect(named.issues[1]).toBe(other);
		expect(withLayerNames(project, preflight)).toBe(named);
	});
});
