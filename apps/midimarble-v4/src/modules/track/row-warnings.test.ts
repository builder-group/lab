import { describe, expect, it } from 'vitest';
import type { TExportPreflight, TPreflightIssue } from '@/modules/building';
import { pieceWarnings, rowWarnings, touchingPieces } from './warnings';

const issue = (title: string, ids: string[], kind: TPreflightIssue['kind'] = 'touching', severity: TPreflightIssue['severity'] = 'warning'): TPreflightIssue => ({ id: title, kind, severity, title, detail: '', target: { ids } }) as TPreflightIssue;
const names: Record<string, string> = { p4: 'Platform 4', p6: 'Platform 6', p7: 'Platform 7', p8: 'Platform 8', p9: 'Platform 9', r1: 'Curved Rail' };
const nameOf = (id: string): string | undefined => names[id];
const preflight = (issues: TPreflightIssue[]): TExportPreflight => ({ state: 'checked', issues, summary: '', warnings: 0, notes: 0, hitCount: 0, onTimeCount: 0 });

describe('rowWarnings', () => {
	it('marks one Layers row per issue, the first piece its title names, so three problems show three red rows', () => {
		// The check targets the pair the other way round, the piece it moves first
		const touching = issue('Platform 7 touches Platform 8', ['p8', 'p7']);
		const strike = issue('Melody strikes Platform 9 twice', ['p9'], 'strike');
		const rows = rowWarnings(pieceWarnings(preflight([touching, strike])), nameOf);
		expect([...rows.keys()].sort()).toEqual(['p7', 'p9']);
	});

	it('marks every tip the summary counts: a bounce back on the rail it names, a long fall on the note it starts at', () => {
		const back = issue('Melody bounces back onto Curved Rail', ['p4', 'r1'], 'strike', 'info');
		const fall = issue('Melody falls 70 cm at 0:04: a Curved Rail fills that rest', ['p6', 'melody'], 'fall', 'info');
		const rows = rowWarnings(pieceWarnings(preflight([back, { ...fall, marbleId: 'melody' }])), nameOf);
		expect([...rows.keys()].sort()).toEqual(['p6', 'r1']);
	});

	it('finds a whole name, so Platform 1 is not found in Platform 12', () => {
		const touching = issue('Platform 12 touches Platform 1', ['p1', 'p12']);
		const rows = rowWarnings(pieceWarnings(preflight([touching])), (id) => ({ p1: 'Platform 1', p12: 'Platform 12' })[id]);
		expect([...rows.keys()]).toEqual(['p12']);
	});
});

describe('touchingPieces', () => {
	it('gives both pieces of a touching pair for either one selected', () => {
		const warnings = pieceWarnings(preflight([issue('Platform 7 touches Platform 8', ['p8', 'p7'])]));
		expect(touchingPieces(warnings, ['p7']).sort()).toEqual(['p7', 'p8']);
		expect(touchingPieces(warnings, ['p9'])).toEqual([]);
	});
});
