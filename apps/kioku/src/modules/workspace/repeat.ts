import { WEEKDAYS, type TRepeat } from './template-settings';
import { isoDate, periodRange, renderTemplate, type TDateRange, type TPeriod } from './templates';

/** The page a repeat makes for one occurrence */
export interface TOccurrence {
	/** The day it is due, which the template's variables mean */
	date: Date;
	/** The new page's name */
	title: string;
	/** For the database's date property: the day, or the period as a range */
	value: string | TDateRange;
}

/**
 * The page a repeat is due to have made by `now`: today's, or the current week's, month's, quarter's or year's,
 * once its day and time have come. `null` before then, since earlier periods aren't made up for.
 */
export function dueOccurrence(repeat: TRepeat, now: Date): TOccurrence | null {
	const date = dueDay(repeat, now);
	if (date == null || date > today(now)) {
		return null;
	}
	const isTimeDue = date < today(now) || repeat.at == null || clock(now) >= repeat.at;
	return isTimeDue ? occurrence(repeat, date) : null;
}

/** The repeat's page for the day `date`, due or not, as ⌘J opens it ahead of its time */
export function occurrence(repeat: TRepeat, date: Date): TOccurrence {
	const day = today(date);
	const range = periodRange(repeat.every, day);
	return {
		date: day,
		title: renderTemplate(repeat.title ?? DEFAULT_TITLES[repeat.every], day, ''),
		value: repeat.every === 'day' ? isoDate(day) : range
	};
}

/** A repeat in words, like Notion's: "Every week on Monday and Thursday at 08:00" */
export function describeRepeat(repeat: TRepeat): string {
	const on =
		repeat.every === 'week'
			? ` on ${listOf((repeat.weekdays ?? ['monday']).map((d) => d[0]?.toUpperCase() + d.slice(1)))}`
			: repeat.every === 'month'
				? ` on the ${ordinal(repeat.day ?? 1)}`
				: '';
	return `Every ${repeat.every}${on}${repeat.at != null ? ` at ${repeat.at}` : ''}`;
}

/** Page names when a repeat has no `title:`, matching how Kioku names day and week pages */
export const DEFAULT_TITLES: Record<TPeriod, string> = {
	day: '{{date:iso}}',
	week: '{{week}}',
	month: '{{month}}',
	quarter: '{{quarter}}',
	year: '{{year}}'
};

// The day in the current period the repeat is due on: the latest chosen weekday of this week up to today, or
// the period's first day, the month's chosen day
function dueDay(repeat: TRepeat, now: Date): Date | null {
	const day = today(now);
	const [y, m] = [day.getFullYear(), day.getMonth()];
	switch (repeat.every) {
		case 'day':
			return day;
		case 'week': {
			const weekday = (day.getDay() + 6) % 7;
			const chosen = (repeat.weekdays ?? ['monday'])
				.map((d) => WEEKDAYS.indexOf(d))
				.filter((i) => i <= weekday);
			if (!chosen.length) {
				return null;
			}
			return new Date(y, m, day.getDate() - weekday + Math.max(...chosen));
		}
		case 'month': {
			const last = new Date(y, m + 1, 0).getDate();
			return new Date(y, m, Math.min(repeat.day ?? 1, last));
		}
		case 'quarter':
			return new Date(y, m - (m % 3), 1);
		case 'year':
			return new Date(y, 0, 1);
	}
}

function today(now: Date): Date {
	return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

function clock(now: Date): string {
	return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}

function listOf(items: string[]): string {
	return items.length <= 1
		? (items[0] ?? '')
		: `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

function ordinal(n: number): string {
	const suffix =
		n % 10 === 1 && n !== 11
			? 'st'
			: n % 10 === 2 && n !== 12
				? 'nd'
				: n % 10 === 3 && n !== 13
					? 'rd'
					: 'th';
	return `${n}${suffix}`;
}
