import { describe, expect, it } from 'vitest';
import type { TExportPreflight, TPreflightIssue } from '@/modules/building';
import { worstBadge } from './status';
import { pieceWarnings, warningCounts, warningsOf, warningStatus } from './warnings';

const issue = (id: string, patch: Partial<TPreflightIssue>): TPreflightIssue => ({ id, kind: 'strike', severity: 'warning', title: id, target: { ids: [] }, ...patch });
const preflight = (issues: TPreflightIssue[]): TExportPreflight => ({ state: 'checked', issues, summary: '', warnings: 0, notes: 0, hitCount: 0, onTimeCount: 0 });

describe('pieceWarnings', () => {
	const back = issue('back', { severity: 'info', title: 'Melody bounces back onto Rail', label: 'Back on Rail', target: { ids: ['platform-4', 'rail-1'] } });
	const twice = issue('twice', { title: 'Melody strikes Platform 5 twice', label: 'Struck Twice', target: { ids: ['platform-5'] } });
	const hit = issue('hit', { kind: 'contact', by: 'Bass', marbleId: 'melody', title: 'Bass hits Rail 1 of Melody', target: { ids: ['rail-1'] } });
	const warnings = pieceWarnings(preflight([back, twice, hit]));

	it('puts a piece\'s Problems before its tips, and a tip on every piece it names', () => {
		expect(warnings.get('rail-1')?.map((item) => item.id)).toEqual(['hit', 'back']);
		expect(warnings.get('platform-4')?.map((item) => item.id)).toEqual(['back']);
	});

	it('gives a Pattern the worst warning of its pieces, each once', () => {
		expect(warningsOf(warnings, ['platform-4', 'rail-1']).map((item) => item.id)).toEqual(['hit', 'back']);
	});

	it('counts each Problem and tip once for the summary', () => {
		expect(warningCounts(warnings)).toEqual({ problems: 2, tips: 1 });
	});

	it('shows a Problem in red and a tip in amber with its triangle, in the same words everywhere', () => {
		expect(warningStatus(null, warnings.get('rail-1'))).toEqual(expect.objectContaining({ tone: 'bad', isTip: false, label: 'Hit by Bass' }));
		expect(warningStatus(null, warnings.get('platform-4'))).toEqual(expect.objectContaining({ tone: 'warn', isTip: true, label: 'Back on Rail' }));
		// A note early or late keeps its own status over a tip, and a Blocked one over anything
		const late = { tone: 'warn' as const, label: 'Late' };
		expect(warningStatus(late, warnings.get('platform-4'))).toBe(late);
		const blocked = { tone: 'bad' as const, label: 'Blocked' };
		expect(warningStatus(blocked, warnings.get('rail-1'))).toBe(blocked);
	});

	it('badges a row by the worst of its statuses', () => {
		expect(worstBadge([null, 'tip', 'drifting'])).toBe('drifting');
		expect(worstBadge(['tip', 'problem'])).toBe('problem');
		expect(worstBadge(['problem', 'blocked'])).toBe('blocked');
		expect(worstBadge([null])).toBeNull();
	});
});
