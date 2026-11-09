import type { TExportPreflight, TPreflightIssue } from '@/modules/building';

// Shared by the examples' tests; not part of the module's barrel

/**
 * Every Problem and tip an example opens with, but one: at the default camera a marble is 5.5 to 5.8 % of the first
 * frame's width, under the 6 % the opening-frame note asks for, so every project at that camera opens with it as
 * "1 tip" (progress.md, Known problems)
 */
export function calmIssues(preflight: TExportPreflight): TPreflightIssue[] {
	return preflight.issues.filter((issue) => !(issue.kind === 'opening' && issue.title === 'The first frame has one thing to look at' && issue.detail?.includes("of the frame's width") === true));
}
