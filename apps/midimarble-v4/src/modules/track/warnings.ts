import { pieceProblems, struckPieces, type TExportPreflight, type TPreflightIssue } from '@/modules/building';
import type { TTimingStatus } from './timing-status';

/**
 * Whether an issue is a tip, which can be ignored and never blocks, rather than a Problem, which breaks what was asked:
 * a tip shows as Xcode's amber triangle, a Problem in red
 */
export function isTip(issue: TPreflightIssue): boolean {
	return issue.severity === 'info';
}

/**
 * The warnings about each piece, by piece ID, Problems before tips: another marble's hit, a strike twice, a roll, a
 * bounce back onto a rail, a pass, touching. The one source the bar's mark, Layers, the inspector and the timeline
 * summary read, so a warning shows the same way in each
 */
export function pieceWarnings(preflight: TExportPreflight | null): Map<string, TPreflightIssue[]> {
	const warnings = new Map<string, TPreflightIssue[]>();
	if (preflight == null) return warnings;
	for (const source of [struckPieces(preflight), pieceProblems(preflight)]) {
		for (const [id, issues] of source) warnings.set(id, [...(warnings.get(id) ?? []), ...issues]);
	}
	for (const [id, issues] of warnings) warnings.set(id, worstFirst(issues));
	return warnings;
}

/**
 * `pieceWarnings` for Layers, where each issue marks one row, as Xcode's issue navigator lists an issue once: one about
 * two pieces, such as "Platform 7 touches Platform 8", marks the first it names, so the marks match the summary's count
 */
export function rowWarnings(warnings: ReadonlyMap<string, readonly TPreflightIssue[]>): Map<string, TPreflightIssue[]> {
	const rows = new Map<string, TPreflightIssue[]>();
	for (const [id, issues] of warnings) {
		const own = issues.filter((issue) => (issue.target?.ids?.[0] ?? id) === id);
		if (own.length > 0) rows.set(id, own);
	}
	return rows;
}

/**
 * The Camera's mark, like Xcode's issue navigator badging the file an issue is in: red for a marble out of frame long
 * enough to be a Problem, amber for a short miss, with the worst framing issue's words; null with none
 */
export function cameraBadge(preflight: TExportPreflight | null): { status: 'problem' | 'tip'; label: string } | null {
	const framing = worstFirst((preflight?.issues ?? []).filter((issue) => issue.kind === 'framing'));
	const worst = framing[0];
	if (worst == null) return null;
	const more = framing.length > 1 ? ` and ${framing.length - 1} more` : '';
	return { status: isTip(worst) ? 'tip' : 'problem', label: `${worst.title}${more}` };
}

/** The warnings about any of these pieces, Problems first: what a Pattern's or a Group's row and inspector show */
export function warningsOf(warnings: ReadonlyMap<string, readonly TPreflightIssue[]>, pieceIds: readonly string[]): TPreflightIssue[] {
	const seen = new Set<string>();
	const all = pieceIds.flatMap((id) => warnings.get(id) ?? []).filter((issue) => !seen.has(issue.id) && seen.add(issue.id));
	return worstFirst(all);
}

/** How many Problems and tips the pieces carry, each issue once, for the timeline summary */
export function warningCounts(warnings: ReadonlyMap<string, readonly TPreflightIssue[]>): { problems: number; tips: number } {
	const issues = new Map<string, TPreflightIssue>();
	for (const list of warnings.values()) for (const issue of list) issues.set(issue.id, issue);
	const tips = [...issues.values()].filter(isTip).length;
	return { problems: issues.size - tips, tips };
}

/**
 * The status a piece's warnings give it where its own says nothing worse, in the same words everywhere: "Hit by Bass",
 * "Struck Twice", "Back on Rail". A Problem is red, as a Blocked note is; a tip amber, with Xcode's triangle. A note
 * that's early or late keeps its own status over a tip
 */
export function warningStatus(status: TTimingStatus | null, issues: readonly TPreflightIssue[] | undefined): TTimingStatus | null {
	const first = issues?.[0];
	if (first == null || status?.tone === 'bad') return status;
	const tip = isTip(first);
	if (tip && status?.tone === 'warn') return status;
	const label = first.kind === 'contact' && first.by != null ? `Hit by ${first.by}` : (first.label ?? first.title);
	const detail = issues?.map((issue) => `${issue.title}. ${issue.detail ?? ''}`.trim()).join('\n') ?? '';
	return { tone: tip ? 'warn' : 'bad', isTip: tip, label, detail };
}

function worstFirst(issues: readonly TPreflightIssue[]): TPreflightIssue[] {
	return [...issues].sort((a, b) => Number(isTip(a)) - Number(isTip(b)));
}
