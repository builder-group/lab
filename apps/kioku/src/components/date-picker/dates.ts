/*
 * Days as Kioku stores them: `YYYY-MM-DD`, or `YYYY-MM-DDTHH:MM` with a time, in the person's own time zone.
 * The date picker, date mentions and the @ menu read and write days through these helpers.
 */

/** A day or a range, as date properties and date mentions hold them */
export interface TDateRange {
	start: string;
	end: string | null;
}

/** `YYYY-MM-DD` of a local date */
export function isoDay(date: Date): string {
	const pad = (n: number): string => String(n).padStart(2, '0');
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Local midnight of a `YYYY-MM-DD` day */
export function dayDate(day: string): Date {
	const [year = 0, month = 1, date = 1] = day.slice(0, 10).split('-').map(Number);
	return new Date(year, month - 1, date);
}

export function addDays(day: string, days: number): string {
	const date = dayDate(day);
	date.setDate(date.getDate() + days);
	return isoDay(date);
}

/** The same day `months` months later, or the month's last day when it is shorter */
export function addMonths(day: string, months: number): string {
	const date = dayDate(day);
	const last = new Date(date.getFullYear(), date.getMonth() + months + 1, 0).getDate();
	return isoDay(
		new Date(date.getFullYear(), date.getMonth() + months, Math.min(date.getDate(), last))
	);
}

/** Monday 0 to Sunday 6 */
export function weekdayIndex(day: string): number {
	return (dayDate(day).getDay() + 6) % 7;
}

/** The time of a stored date, `HH:MM`, or `null` for a whole day */
export function timeOf(date: string): string | null {
	return /T(\d{2}:\d{2})/.exec(date)?.[1] ?? null;
}

/** A day with `time` set, or without a time when it is `null` */
export function withTime(date: string, time: string | null): string {
	return time == null ? date.slice(0, 10) : `${date.slice(0, 10)}T${time}`;
}

// MARK: - Reading typed text

/**
 * The day typed text means, `null` when it isn't one. Reads what Notion's date field reads: `today`, `tomorrow`,
 * `yesterday`, weekdays (`fri` is the next Friday, `next fri` the Friday of next week, `last fri` of last week),
 * `in 3 days`, `2 weeks ago`, `dec 2`, `2 December 2026`, `2026-12-02` and `2.12.2026`. A month and day without
 * a year are in `today`'s year.
 */
export function parseDateText(text: string, today: string): string | null {
	const words = text.trim().toLowerCase().replace(/[,]/g, ' ').replace(/\s+/g, ' ');
	if (words === '') {
		return null;
	}
	const relative = RELATIVE_WORDS[words];
	if (relative != null) {
		return addDays(today, relative);
	}

	const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(words);
	if (iso != null) {
		return validDay(Number(iso[1]), Number(iso[2]), Number(iso[3]));
	}
	// Day first, as written in Europe: 2.12.2026, 2/12/2026
	const numeric = /^(\d{1,2})[./](\d{1,2})[./](\d{4})$/.exec(words);
	if (numeric != null) {
		return validDay(Number(numeric[3]), Number(numeric[2]), Number(numeric[1]));
	}

	const offset = /^(?:in (\d+) (day|week|month)s?|(\d+) (day|week|month)s? ago)$/.exec(words);
	if (offset != null) {
		const count = Number(offset[1] ?? offset[3]) * (offset[1] != null ? 1 : -1);
		const unit = offset[2] ?? offset[4];
		return unit === 'month'
			? addMonths(today, count)
			: addDays(today, unit === 'week' ? count * 7 : count);
	}

	const weekday = /^(?:(next|last|this) )?([a-z]+)$/.exec(words);
	const weekdayNumber = weekday != null ? findPrefix(WEEKDAYS, weekday[2] ?? '', 2) : null;
	if (weekday != null && weekdayNumber != null) {
		const which = weekday[1];
		if (which == null) {
			// The next one after today
			return addDays(today, ((weekdayNumber - weekdayIndex(today) + 6) % 7) + 1);
		}
		const monday = addDays(today, -weekdayIndex(today));
		const week = which === 'next' ? 7 : which === 'last' ? -7 : 0;
		return addDays(monday, week + weekdayNumber);
	}

	const year = Number(today.slice(0, 4));
	const monthFirst = /^([a-z]+)\.? (\d{1,2})(?:st|nd|rd|th)?(?: (\d{4}))?$/.exec(words);
	const dayFirst = /^(\d{1,2})(?:st|nd|rd|th)?\.? ([a-z]+)\.?(?: (\d{4}))?$/.exec(words);
	const named =
		monthFirst != null
			? { month: monthFirst[1], day: monthFirst[2], year: monthFirst[3] }
			: dayFirst != null
				? { month: dayFirst[2], day: dayFirst[1], year: dayFirst[3] }
				: null;
	const month = named != null ? findPrefix(MONTHS, named.month ?? '', 3) : null;
	if (named != null && month != null) {
		return validDay(named.year != null ? Number(named.year) : year, month + 1, Number(named.day));
	}
	return null;
}

/** A time typed as `9`, `9:30`, `930`, `9am`, `9:30 pm` or `14:30`, as `HH:MM`; `null` when it isn't one */
export function parseTimeText(text: string): string | null {
	const match = /^(\d{1,2})(?::?(\d{2}))?\s*(am|pm|a|p)?$/.exec(text.trim().toLowerCase());
	if (match == null) {
		return null;
	}
	let hours = Number(match[1]);
	const minutes = Number(match[2] ?? '0');
	const half = match[3]?.[0];
	if (half != null && (hours < 1 || hours > 12)) {
		return null;
	}
	if (half === 'p' && hours < 12) {
		hours += 12;
	} else if (half === 'a' && hours === 12) {
		hours = 0;
	}
	if (hours > 23 || minutes > 59) {
		return null;
	}
	return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

const RELATIVE_WORDS: Record<string, number> = {
	today: 0,
	now: 0,
	tomorrow: 1,
	tmr: 1,
	tmrw: 1,
	yesterday: -1
};

const WEEKDAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];

const MONTHS = [
	'january',
	'february',
	'march',
	'april',
	'may',
	'june',
	'july',
	'august',
	'september',
	'october',
	'november',
	'december'
];

/** The index of the name `word` starts, at least `min` letters long, such as `fri` or `sept` */
function findPrefix(names: string[], word: string, min: number): number | null {
	if (word.length < min) {
		return null;
	}
	const index = names.findIndex((name) => name.startsWith(word));
	return index >= 0 ? index : null;
}

function validDay(year: number, month: number, day: number): string | null {
	const date = new Date(year, month - 1, day);
	const isReal =
		date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
	return isReal ? isoDay(date) : null;
}

// MARK: - Showing days

const SHORT_MONTHS = [
	'Jan',
	'Feb',
	'Mar',
	'Apr',
	'May',
	'Jun',
	'Jul',
	'Aug',
	'Sep',
	'Oct',
	'Nov',
	'Dec'
];

/** "2 Dec 2026", the app's date style */
export function formatDay(date: string): string {
	const [year, month, day] = date.slice(0, 10).split('-');
	return `${Number(day)} ${SHORT_MONTHS[Number(month) - 1] ?? month} ${year}`;
}

/** "Dec 2026" */
export function formatMonth(day: string): string {
	return `${SHORT_MONTHS[Number(day.slice(5, 7)) - 1] ?? ''} ${day.slice(0, 4)}`;
}

/**
 * A date as a mention reads, like Notion's: Today, Tomorrow or Yesterday for those days, otherwise the day, then
 * the time: "Today 09:00", "2 Dec 2026", "Today → 4 Dec 2026"
 */
export function dateLabel(date: TDateRange, today: string): string {
	const one = (value: string): string => {
		const day = value.slice(0, 10);
		// Rounded, since a day across a clock change is an hour shorter or longer
		const near =
			NEAR_DAYS[Math.round((dayDate(day).getTime() - dayDate(today).getTime()) / DAY_MS)];
		const time = timeOf(value);
		return `${near ?? formatDay(day)}${time != null ? ` ${time}` : ''}`;
	};
	return date.end == null ? one(date.start) : `${one(date.start)} → ${one(date.end)}`;
}

const DAY_MS = 86_400_000;

const NEAR_DAYS: Record<number, string> = { [-1]: 'Yesterday', 0: 'Today', 1: 'Tomorrow' };
