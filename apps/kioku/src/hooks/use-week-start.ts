import { useFeatureState } from 'feature-react/state';
import { isBoolean, settingState } from '@/environment';

/*
 * Whether weeks start on Monday or Sunday on this device, which the UI library's calendar takes from `KiokuLibrary`,
 * Notion's "Start week on Monday": the calendar's first column and the day a new weekly repeat starts on. Monday unless
 * the person turned it off. It is a setting of the person's on this device, never written to a workspace's file, so the
 * workspace's own weeks, such as a weekly repeat's and the "this week" filter, stay ISO weeks from Monday on every
 * device.
 */

const WEEK_STARTS_ON_MONDAY = settingState({
	name: 'weekStartsOnMonday',
	is: isBoolean,
	fallback: true
});

/** Whether weeks start on Monday, and how to change it, for Settings */
export function useWeekStart(): { isMonday: boolean; set: (isMonday: boolean) => void } {
	return {
		isMonday: useFeatureState(WEEK_STARTS_ON_MONDAY.$value),
		set: WEEK_STARTS_ON_MONDAY.set
	};
}

/** The first day of a week, as a weekly repeat names it */
export function firstWeekday(): 'monday' | 'sunday' {
	return WEEK_STARTS_ON_MONDAY.$value.get() ? 'monday' : 'sunday';
}
