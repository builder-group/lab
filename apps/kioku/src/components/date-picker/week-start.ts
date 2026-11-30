import { useFeatureState } from 'feature-react/state';
import { createState } from 'feature-state';

/*
 * Whether weeks start on Monday or Sunday on this device, Notion's "Start week on Monday": the calendar's first
 * column and the day a new weekly repeat starts on. Monday unless the person turned it off. It is device state,
 * never written to a file, so the workspace's own weeks, such as `2026-W49` pages and the "this week" filter, stay
 * ISO weeks from Monday on every device.
 */

const WEEK_START_KEY = 'kioku:week-starts-on-monday';

export const $weekStartsOnMonday = createState(readWeekStart());

/** Whether weeks start on Monday, and how to change it, for Settings */
export function useWeekStart(): { isMonday: boolean; set: (isMonday: boolean) => void } {
	return { isMonday: useFeatureState($weekStartsOnMonday), set: setWeekStart };
}

/** The first day of a week, as a weekly repeat names it */
export function firstWeekday(): 'monday' | 'sunday' {
	return $weekStartsOnMonday.get() ? 'monday' : 'sunday';
}

function setWeekStart(isMonday: boolean): void {
	$weekStartsOnMonday.set(isMonday);
	try {
		localStorage.setItem(WEEK_START_KEY, isMonday ? 'true' : 'false');
	} catch {
		// Not kept when storage is unavailable
	}
}

function readWeekStart(): boolean {
	try {
		return localStorage.getItem(WEEK_START_KEY) !== 'false';
	} catch {
		return true;
	}
}
