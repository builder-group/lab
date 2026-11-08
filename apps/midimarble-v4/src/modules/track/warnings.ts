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
	for (const source of [struckPieces(preflight), pieceProblems(preflight), stretchTips(preflight)]) {
		for (const [id, issues] of source) warnings.set(id, [...(warnings.get(id) ?? []), ...issues]);
	}
	for (const [id, issues] of warnings) warnings.set(id, worstFirst(issues));
	return warnings;
}

/**
 * Tips about the stretch after a note, a long fall or a rest's rail off the pace, on the piece of the note they start
 * at, so every tip the summary counts sits on a piece the inspector and Layers can show
 */
function stretchTips(preflight: TExportPreflight): Map<string, TPreflightIssue[]> {
	const tips = new Map<string, TPreflightIssue[]>();
	for (const issue of preflight.issues) {
		if (issue.kind !== 'fall' && issue.kind !== 'pace') continue;
		const id = issue.target?.ids[0];
		if (id != null && id !== issue.marbleId) tips.set(id, [...(tips.get(id) ?? []), issue]);
	}
	return tips;
}

/**
 * `pieceWarnings` for Layers, where each issue marks one row, as Xcode's issue navigator lists an issue once: the
 * first piece its title names, "Platform 7" in "Platform 7 touches Platform 8", or its first piece when it names none,
 * so Layers' marks match the summary's count. `nameOf` names a piece as the titles do
 */
export function rowWarnings(warnings: ReadonlyMap<string, readonly TPreflightIssue[]>, nameOf: (id: string) => string | undefined): Map<string, TPreflightIssue[]> {
	const rows = new Map<string, TPreflightIssue[]>();
	for (const [id, issues] of warnings) {
		const own = issues.filter((issue) => markedPiece(issue, nameOf) === id);
		if (own.length > 0) rows.set(id, own);
	}
	return rows;
}

/** The piece an issue marks in Layers: the one named first in its title, else its target's first */
function markedPiece(issue: TPreflightIssue, nameOf: (id: string) => string | undefined): string | undefined {
	const ids = issue.target?.ids ?? [];
	let first: { id: string; at: number } | null = null;
	for (const id of ids) {
		const at = namedAt(issue.title, nameOf(id));
		if (at >= 0 && (first == null || at < first.at)) first = { id, at };
	}
	return first?.id ?? ids[0];
}

/** Where `name` stands in `title` as a whole name, so "Platform 1" isn't found in "Platform 12"; -1 when it doesn't */
function namedAt(title: string, name: string | undefined): number {
	if (name == null || name === '') return -1;
	for (let at = title.indexOf(name); at >= 0; at = title.indexOf(name, at + 1)) {
		const before = title[at - 1];
		const after = title[at + name.length];
		if ((before == null || !/[\p{L}\p{N}]/u.test(before)) && (after == null || !/[\p{L}\p{N}]/u.test(after))) return at;
	}
	return -1;
}

/**
 * The pieces that touch any of `pieceIds`, from their "Platform 7 touches Platform 8" Problems: the wall marks them
 * beside a selected piece, as Xcode marks both lines an issue names
 */
export function touchingPieces(warnings: ReadonlyMap<string, readonly TPreflightIssue[]>, pieceIds: readonly string[]): string[] {
	const touching = new Set<string>();
	for (const id of pieceIds) {
		for (const issue of warnings.get(id) ?? []) if (issue.kind === 'touching') for (const other of issue.target?.ids ?? []) touching.add(other);
	}
	return [...touching];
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
