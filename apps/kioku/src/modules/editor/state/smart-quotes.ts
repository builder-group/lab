import { useFeatureState } from 'feature-react/state';
import { isBoolean, settingState } from '@/environment';

/*
 * Whether typed quotes curl on this device, as Notion's do: "a" becomes “a” and it's becomes it’s. On unless the
 * person turned it off in Kioku settings. It is a setting of the person's on this device, never written to a workspace's
 * file.
 */

const SMART_QUOTES = settingState({
	name: 'smartQuotes',
	is: isBoolean,
	fallback: true
});

export const $smartQuotes = SMART_QUOTES.$value;

/** Whether typed quotes curl, and how to change it, for Settings */
export function useSmartQuotes(): { isOn: boolean; set: (isOn: boolean) => void } {
	return { isOn: useFeatureState($smartQuotes), set: SMART_QUOTES.set };
}
