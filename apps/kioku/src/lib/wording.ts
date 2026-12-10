import { addDays, isoDay, twoDigits, type TDateRange } from '@/components';

export { capitalize } from '@/components';

/*
 * How the window writes dates, times and numbers, one style on every device whatever its region: American English,
 * the month before the day, "Dec 2, 2026", and a 24-hour clock, "09:24", see docs/writing-ui.md. Dates are
 * written from the names below rather than by `Intl`, whose words change with the engine's ICU version ("Sept" or
 * "Sep", "," or "at"); numbers use `Intl` in `LOCALE`.
 */

/** A moment in milliseconds, or a day as Kioku stores it: `YYYY-MM-DD`, with `THH:MM` when it has a time */
export type TWhen = number | string;

// MARK: - Days

/** "Dec 2, 2026" */
export function fullDay(when: TWhen): string {
	const day = dayParts(when);
	return day == null ? String(when) : monthDay(day, true);
}

/** "Dec 2", with the year in another year than `now`'s: "Dec 2, 2025" */
export function shortDay(when: TWhen, now = Date.now()): string {
	const day = dayParts(when);
	if (day == null) {
		return String(when);
	}
	return monthDay(day, day.year !== new Date(now).getFullYear());
}

/** "Wednesday" */
export function weekday(when: TWhen): string {
	const day = dayParts(when);
	return day == null ? String(when) : (WEEKDAYS[day.weekday] ?? '');
}

/** A calendar's month: "Dec 2026" */
export function monthTitle(when: TWhen): string {
	const day = dayParts(when);
	return day == null ? String(when) : `${MONTHS[day.month]} ${day.year}`;
}

/** "Today", "Tomorrow" or "Yesterday" for those days, from `today` as `YYYY-MM-DD`, else `null` */
export function nearDay(when: TWhen, today: string): string | null {
	const day = typeof when === 'number' ? isoDay(new Date(when)) : when.slice(0, 10);
	return NEAR_DAYS.find((near) => addDays(today, near.offset) === day)?.label ?? null;
}

/** The days named rather than written, as the @ menu offers them */
export const NEAR_DAYS: readonly { label: string; offset: number }[] = [
	{ label: 'Today', offset: 0 },
	{ label: 'Tomorrow', offset: 1 },
	{ label: 'Yesterday', offset: -1 }
];

// MARK: - Moments

/** "09:24" */
export function clock(when: TWhen): string {
	if (typeof when === 'string') {
		return dayParts(when)?.time ?? '';
	}
	const date = new Date(when);
	return `${twoDigits(date.getHours())}:${twoDigits(date.getMinutes())}`;
}

/** A moment in full, "Dec 2, 2026 at 09:24": in tooltips, menus and the page panel */
export function fullTime(ms: number): string {
	return `${fullDay(ms)} at ${clock(ms)}`;
}

/** A day of History: "Today", "Yesterday", "Oct 17", or "Oct 17, 2025" in another year */
export function recentDay(ms: number, now = Date.now()): string {
	return nearDay(ms, isoDay(new Date(now))) ?? shortDay(ms, now);
}

/** When a version was made, as its header says it: "Today at 09:24", "Oct 17 at 09:24" */
export function recentTime(ms: number, now = Date.now()): string {
	return `${recentDay(ms, now)} at ${clock(ms)}`;
}

/** "just now", "5 min ago", "3 h ago", then the day: "Nov 12" */
export function relativeTime(ms: number, now = Date.now()): string {
	const seconds = Math.round((now - ms) / 1000);
	if (seconds < 45) {
		return 'just now';
	}
	const minutes = Math.round(seconds / 60);
	if (minutes < 60) {
		return `${minutes} min ago`;
	}
	const hours = Math.round(minutes / 60);
	if (hours < 24) {
		return `${hours} h ago`;
	}
	return shortDay(ms, now);
}

/** An age for a narrow place: "now", "5m", "2h", "3d", then the day: "Oct 17" */
export function shortAge(ms: number, now = Date.now()): string {
	const minutes = Math.round((now - ms) / 60_000);
	if (minutes < 1) {
		return 'now';
	}
	if (minutes < 60) {
		return `${minutes}m`;
	}
	const hours = Math.round(minutes / 60);
	if (hours < 24) {
		return `${hours}h`;
	}
	const days = Math.round(hours / 24);
	if (days < 7) {
		return `${days}d`;
	}
	return shortDay(ms, now);
}

// MARK: - Date values

/** A date property's Date format, as `format:` names it; `null` is the default */
export type TDateStyle = 'full' | 'short' | 'iso' | 'relative';

/**
 * A stored day or range as a date property or a date mention shows it, with each day's time after it, like Notion:
 * "Oct 12, 2026 14:30" and "Jul 1 → Sep 30, 2026" by default, the start's year only when it differs. In other styles:
 * "October 12, 2026" full, "10/12/2026" short, "2026-10-12" ISO, and Today, Tomorrow or Yesterday relative on those
 * days, from `today`. A value that isn't a stored day shows as written.
 */
export function dateText(
	date: TDateRange,
	style: TDateStyle | null = null,
	today = isoDay(new Date())
): string {
	if (date.end == null) {
		return dateValueDay(date.start, true, style, today);
	}
	const isSameYear = date.start.slice(0, 4) === date.end.slice(0, 4);
	return `${dateValueDay(date.start, !isSameYear, style, today)} → ${dateValueDay(date.end, true, style, today)}`;
}

function dateValueDay(
	value: string,
	withYear: boolean,
	style: TDateStyle | null,
	today: string
): string {
	const day = dayParts(value);
	if (day == null) {
		return value;
	}
	const time = day.time != null ? ` ${day.time}` : '';
	const [month, date] = [twoDigits(day.month + 1), twoDigits(day.date)];
	switch (style) {
		case 'full':
			return `${FULL_MONTHS[day.month]} ${day.date}, ${day.year}${time}`;
		case 'short':
			return `${month}/${date}/${day.year}${time}`;
		case 'iso':
			return `${day.year}-${month}-${date}${time}`;
		default: {
			const near = style === 'relative' ? nearDay(value, today) : null;
			return `${near ?? monthDay(day, withYear)}${time}`;
		}
	}
}

// MARK: - Numbers

/** "1,234" */
export function count(n: number): string {
	return COUNT.format(n);
}

/** "1 page", "1,234 pages" */
export function counted(n: number, one: string, many: string): string {
	return `${count(n)} ${n === 1 ? one : many}`;
}

/** "1,234.57", with at most two decimals */
export function decimal(n: number): string {
	return DECIMAL.format(n);
}

/** A share as a percent: "76%", or "75.6%" with one fraction digit */
export function percent(share: number, fractionDigits = 0): string {
	return new Intl.NumberFormat(LOCALE, {
		style: 'percent',
		maximumFractionDigits: fractionDigits
	}).format(share);
}

/** "$1,234.50" for `USD`, or the code and the amount for a code `Intl` doesn't know: "nope 3" */
export function currency(value: number, code: string): string {
	try {
		return new Intl.NumberFormat(LOCALE, { style: 'currency', currency: code }).format(value);
	} catch {
		return `${code} ${Math.round(value * 100) / 100}`.trim();
	}
}

/**
 * A file's size as Finder writes it, in decimal units: "512 bytes", "18 KB", "4.2 MB", "1.3 GB". One decimal below
 * ten of a unit, none above.
 */
export function fileSize(bytes: number): string {
	if (bytes < 1000) {
		return bytes === 1 ? '1 byte' : `${String(Math.max(0, Math.round(bytes)))} bytes`;
	}
	const units = ['KB', 'MB', 'GB', 'TB'];
	let value = bytes / 1000;
	let unit = 0;
	while (value >= 999.5 && unit < units.length - 1) {
		value /= 1000;
		unit += 1;
	}
	const shown = value < 9.95 ? value.toFixed(1).replace(/\.0$/, '') : String(Math.round(value));
	return `${shown} ${units[unit] ?? 'TB'}`;
}

/** A file's name as it shows: the last part of its path or address, without `%` escapes */
export function fileName(file: string): string {
	const last = file.split(/[?#]/)[0]?.split('/').filter(Boolean).pop() ?? file;
	try {
		return decodeURIComponent(last);
	} catch {
		return last;
	}
}

/** A folder's name, the last part of its path, which names a workspace that isn't open */
export function folderName(path: string): string {
	return path.split('/').findLast(Boolean) ?? path;
}

// MARK: - Names

// Grouping and currency follow American English, the app's words: "1,234.5", "$1,234.50"
const LOCALE = 'en-US';
const COUNT = new Intl.NumberFormat(LOCALE);
const DECIMAL = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 2 });

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const FULL_MONTHS = [
	'January',
	'February',
	'March',
	'April',
	'May',
	'June',
	'July',
	'August',
	'September',
	'October',
	'November',
	'December'
];
// From Sunday, as `Date.getDay` counts
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const STORED_DAY = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/;

interface TDayParts {
	year: number;
	/** January 0 */
	month: number;
	date: number;
	/** Sunday 0 */
	weekday: number;
	/** `HH:MM`, `null` for a stored day without a time */
	time: string | null;
}

/** "Dec 2", with its year "Dec 2, 2026" */
function monthDay(day: TDayParts, withYear: boolean): string {
	const monthAndDay = `${MONTHS[day.month]} ${day.date}`;
	return withYear ? `${monthAndDay}, ${day.year}` : monthAndDay;
}

/** A moment's local day, or a stored day's parts; `null` for text that isn't a stored day */
function dayParts(when: TWhen): TDayParts | null {
	if (typeof when === 'number') {
		const date = new Date(when);
		return {
			year: date.getFullYear(),
			month: date.getMonth(),
			date: date.getDate(),
			weekday: date.getDay(),
			time: `${twoDigits(date.getHours())}:${twoDigits(date.getMinutes())}`
		};
	}
	const match = STORED_DAY.exec(when);
	if (match == null) {
		return null;
	}
	const [year, month, date] = [Number(match[1]), Number(match[2]) - 1, Number(match[3])];
	return {
		year,
		month,
		date,
		weekday: new Date(year, month, date).getDay(),
		time: match[4] != null ? `${match[4]}:${match[5]}` : null
	};
}
