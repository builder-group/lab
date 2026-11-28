import { describe, expect, it } from 'vitest';
import type { TVersion } from '@/environment';
import { graphRows } from './version-graph';

function version(id: string, author = 'Benno', agents: string[] = []): TVersion {
	return { id, message: id, author, time: 0, agents, files: [], fileCount: 0 };
}

function shape(versions: TVersion[]): string[] {
	return graphRows(versions, 'Benno').map((row) =>
		row.kind === 'run'
			? `${row.versions.length} by ${row.by}`
			: `${row.version.id}${row.isTip ? ' (tip)' : ''}`
	);
}

describe('graphRows function', () => {
	it('should fold versions in a row by the same person, keeping the tip apart', () => {
		const versions = ['v6', 'v5', 'v4', 'v3', 'v2'].map((id) => version(id));

		expect(shape(versions)).toEqual(['v6 (tip)', '4 by you']);
	});

	it('should keep short runs and agents’ versions as their own rows', () => {
		const versions = [
			version('v5'),
			version('v4'),
			version('v3', 'Benno', ['Claude Code']),
			version('v2'),
			version('v1', 'Ana')
		];

		expect(shape(versions)).toEqual(['v5 (tip)', 'v4', 'v3', 'v2', 'v1']);
	});

	it('should end a run where another person saved', () => {
		const versions = [
			version('v7'),
			...['v6', 'v5', 'v4'].map((id) => version(id, 'Ana')),
			...['v3', 'v2', 'v1'].map((id) => version(id))
		];

		expect(shape(versions)).toEqual(['v7 (tip)', '3 by Ana', '3 by you']);
	});
});
