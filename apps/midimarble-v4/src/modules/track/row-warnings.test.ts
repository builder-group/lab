import { describe, expect, it } from 'vitest';
import type { TPreflightIssue } from '@/modules/building';
import { rowWarnings } from './warnings';

const issue = (id: string, ids: string[]): TPreflightIssue => ({ id, kind: 'touching', severity: 'warning', title: id, detail: '', target: { ids } }) as TPreflightIssue;

describe('rowWarnings', () => {
	it('marks one Layers row per issue, so three problems show three red rows', () => {
		const touching = issue('Platform 7 touches Platform 8', ['p7', 'p8']);
		const strike = issue('Melody strikes Platform 9 twice', ['p9']);
		const rows = rowWarnings(
			new Map([
				['p7', [touching]],
				['p8', [touching]],
				['p9', [strike]]
			])
		);
		expect([...rows.keys()]).toEqual(['p7', 'p9']);
	});
});
