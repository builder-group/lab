import type { TProblemSummary } from '@/modules/building';

/**
 * The summary's words, counting built notes so open ones never read as failures: "11 built · all on time",
 * "16 notes on time · 1 other problem" (never "all on time" beside a problem), "2 need attention · 1 other problem",
 * "Nothing built yet", and the tips last, as Xcode counts its warnings: "11 built · all on time · 1 tip"
 */
export function summaryWords(summary: Pick<TProblemSummary, 'hitProblems' | 'otherProblems' | 'onTime' | 'total'>, built: number, tips = 0): string {
	const { hitProblems, otherProblems, onTime, total } = summary;
	const onTimeWords = otherProblems > 0 ? `${Math.min(onTime, built)} ${built === 1 ? 'note' : 'notes'} on time` : `${built} built · ${onTime >= built ? 'all' : onTime} on time`;
	const hits = hitProblems > 0 ? `${hitProblems} need attention` : built > 0 ? onTimeWords : total > 0 ? 'Nothing built yet' : '';
	const others = otherProblems > 0 ? `${otherProblems} ${hits === '' ? '' : 'other '}${otherProblems === 1 ? 'problem' : 'problems'}` : '';
	const tipWords = tips > 0 ? `${tips} ${tips === 1 ? 'tip' : 'tips'}` : '';
	return [hits, others, tipWords].filter(Boolean).join(' · ') || 'No notes yet';
}
