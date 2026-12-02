import type { Repeat, Weekday } from '@/environment';

/*
 * The `templates:` section of a database's database.yaml: the default template New uses and the templates that
 * repeat. Rust reads it, into a database's `defaultTemplate` and `repeats`, and changes it (`DatabaseEdit`'s
 * `setDefaultTemplate` and `setRepeat`).
 *
 *   templates:
 *     default: Daily
 *     repeat:
 *       - template: Daily
 *         every: day
 *       - template: Weekly review
 *         every: week
 *         on: [monday]
 */

export const WEEKDAYS: readonly TWeekday[] = [
	'monday',
	'tuesday',
	'wednesday',
	'thursday',
	'friday',
	'saturday',
	'sunday'
];

export type TWeekday = Weekday;

/** A template that makes a page every day, week, month, quarter or year */
export type TRepeat = Repeat;
