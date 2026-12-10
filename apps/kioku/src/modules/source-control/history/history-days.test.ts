import { describe, expect, it } from 'vitest';
import type { Version } from '@/environment';
import { historyDays, runTimes } from './history-days';

const NOW = new Date(2026, 10, 29, 15, 0).getTime();

function version(id: string, author = 'Ada', agents: string[] = [], at = NOW): Version {
	return {
		id,
		message: `Edited ${id}`,
		author,
		time: at / 1000,
		agents,
		outside: [],
		files: [],
		fileCount: 0,
		pageCount: 0,
		added: 0,
		modified: 0,
		deleted: 0
	};
}

/** Each day as its label and its rows, a run as "3 by you" and the newest marked */
function shape(versions: Version[]): string[][] {
	return historyDays(versions, 'Ada', NOW).map((day) => [
		`${day.label} (${day.count})`,
		...day.rows.map((row) =>
			row.kind === 'run'
				? `${row.versions.length} by ${row.by}`
				: `${row.version.id}${row.isNewest ? ' (newest)' : ''}`
		)
	]);
}

describe('historyDays function', () => {
	it('should group versions under their day, newest first', () => {
		const versions = [
			version('v3', 'Ada', [], NOW),
			version('v2', 'Ada', [], new Date(2026, 10, 28, 9, 0).getTime()),
			version('v1', 'Ada', [], new Date(2026, 9, 17, 9, 0).getTime())
		];

		expect(shape(versions)).toEqual([
			['Today (1)', 'v3 (newest)'],
			['Yesterday (1)', 'v2'],
			['Oct 17 (1)', 'v1']
		]);
	});

	it('should fold versions in a row by the same person, keeping the newest apart', () => {
		const versions = ['v6', 'v5', 'v4', 'v3', 'v2'].map((id) => version(id));

		expect(shape(versions)).toEqual([['Today (5)', 'v6 (newest)', '4 by you']]);
	});

	it('should keep a version someone named out of a run, which would hide its name', () => {
		const versions = ['v9', 'v8', 'v7', 'v6', 'v5', 'v4', 'v3', 'v2'].map((id) => version(id));
		versions[4] = { ...version('v5'), message: 'Before the trip' };

		expect(shape(versions)).toEqual([['Today (8)', 'v9 (newest)', '3 by you', 'v5', '3 by you']]);
	});

	it('should keep short runs and agents’ versions as their own rows', () => {
		const versions = [
			version('v5'),
			version('v4'),
			version('v3', 'Ada', ['Claude Code']),
			version('v2'),
			version('v1', 'Ana')
		];

		expect(shape(versions)).toEqual([['Today (5)', 'v5 (newest)', 'v4', 'v3', 'v2', 'v1']]);
	});

	it('should end a run where another person saved or the day ends', () => {
		const yesterday = new Date(2026, 10, 28, 12, 0).getTime();
		const versions = [
			version('v8'),
			...['v7', 'v6', 'v5'].map((id) => version(id, 'Ana')),
			...['v4', 'v3'].map((id) => version(id)),
			...['v2', 'v1'].map((id) => version(id, 'Ada', [], yesterday))
		];

		expect(shape(versions)).toEqual([
			['Today (6)', 'v8 (newest)', '3 by Ana', 'v4', 'v3'],
			['Yesterday (2)', 'v2', 'v1']
		]);
	});
});

describe('runTimes function', () => {
	it('should span a run from its earliest to its latest version, whatever their order', () => {
		const at = (hour: number, minute: number): number =>
			new Date(2026, 10, 29, hour, minute).getTime();
		// git lists by commit time, so a rebased version can sit above a later one
		const versions = [
			version('v3', 'Ada', [], at(21, 35)),
			version('v2', 'Ada', [], at(21, 50)),
			version('v1', 'Ada', [], at(22, 18))
		];

		expect(runTimes(versions)).toEqual({ from: at(21, 35) / 1000, to: at(22, 18) / 1000 });
		expect(runTimes([])).toBeNull();
	});
});
