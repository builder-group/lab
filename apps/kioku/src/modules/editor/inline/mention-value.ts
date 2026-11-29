import type { TDateRange } from '@/components';

/** The value of a mention in a template that becomes the day a page is made from it */
export const TEMPLATE_TODAY = '{{date:iso}}';

/** The day or range a mention's value holds, `null` for one that isn't a date, such as `TEMPLATE_TODAY` */
export function readDateMention(value: string): TDateRange | null {
	const [start = '', end, ...rest] = value.split('/');
	if (!rest.length && isDate(start) && (end == null || isDate(end))) {
		return { start, end: end ?? null };
	}
	return null;
}

/** A mention's value for a day or range: `2026-12-02`, or `start/end` */
export function writeDateMention(date: TDateRange): string {
	return date.end == null || date.end === date.start ? date.start : `${date.start}/${date.end}`;
}

function isDate(text: string): boolean {
	const match = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/.exec(text);
	if (match == null) {
		return false;
	}
	const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
	const date = new Date(year, month - 1, day);
	const isDay = date.getMonth() === month - 1 && date.getDate() === day;
	return isDay && Number(match[4] ?? 0) < 24 && Number(match[5] ?? 0) < 60;
}
