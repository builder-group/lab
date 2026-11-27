import { joinPath } from './page-file';

export const TEMPLATE_FOLDER = 'Templates';
export const JOURNAL_FOLDER = 'Journal';
export const REVIEW_FOLDER = 'Reviews';

export function isoDate(date: Date): string {
	const pad = (n: number): string => String(n).padStart(2, '0');
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** ISO 8601 week, for example `2026-W48` */
export function isoWeek(date: Date): string {
	const day = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
	const weekday = day.getUTCDay() === 0 ? 7 : day.getUTCDay();
	// The Thursday of this week decides the week's year
	day.setUTCDate(day.getUTCDate() + 4 - weekday);
	const yearStart = new Date(Date.UTC(day.getUTCFullYear(), 0, 1));
	const week = Math.ceil(((day.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
	return `${day.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

export function dailyPath(date: Date): string {
	return joinPath(JOURNAL_FOLDER, `${isoDate(date)}.md`);
}

export function weeklyReviewPath(date: Date): string {
	return joinPath(REVIEW_FOLDER, `${isoWeek(date)}.md`);
}

/** Fills `{{date}}`, `{{date:iso}}`, `{{weekday}}`, `{{week}}` and `{{title}}` */
export function renderTemplate(template: string, date: Date, title: string): string {
	const values: Record<string, string> = {
		'date': date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }),
		'date:iso': isoDate(date),
		'weekday': date.toLocaleDateString('en-GB', { weekday: 'long' }),
		'week': isoWeek(date),
		'title': title
	};
	return template.replace(/\{\{\s*([\w:]+)\s*\}\}/g, (match, key: string) => values[key] ?? match);
}
