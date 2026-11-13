import type { TProblemSummary } from '@/modules/building';

/**
 * The summary's words, two tiers like Xcode's errors and warnings: Problems, which break a note or the film, and tips,
 * which can be ignored. It counts built notes, so open ones never read as failures: "11 built · all on time",
 * "9 of 11 on time · 3 problems" (never "all on time" beside a problem), "Nothing built yet", and the tips last:
 * "11 built · all on time · 1 tip"
 */
export function summaryWords(summary: Pick<TProblemSummary, 'hitProblems' | 'otherProblems' | 'onTime' | 'total'>, built: number, tips = 0): string {
	const { hitProblems, otherProblems, onTime, total } = summary;
	const problems = hitProblems + otherProblems;
	const notes = built > 0 ? (problems > 0 ? `${Math.min(onTime, built)} of ${built} on time` : `${built} built · ${onTime >= built ? 'all' : onTime} on time`) : total > 0 ? 'Nothing built yet' : '';
	const problemWords = problems > 0 ? `${problems} ${problems === 1 ? 'problem' : 'problems'}` : '';
	const tipWords = tips > 0 ? `${tips} ${tips === 1 ? 'tip' : 'tips'}` : '';
	return [notes, problemWords, tipWords].filter(Boolean).join(' · ') || 'No notes yet';
}
