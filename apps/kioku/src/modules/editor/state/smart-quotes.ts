import { useFeatureState } from 'feature-react/state';
import { createState } from 'feature-state';
import { deviceRecord, isBoolean } from '@/environment';

/*
 * Whether typed quotes curl on this device, as Notion's do: "a" becomes “a” and it's becomes it’s. On unless the
 * person turned it off in Preferences. It is device state, never written to a file.
 */

const SMART_QUOTES = deviceRecord({
	name: 'smart-quotes',
	version: 1,
	is: isBoolean,
	fallback: true
});

export const $smartQuotes = createState(SMART_QUOTES.read());

/** Whether typed quotes curl, and how to change it, for Settings */
export function useSmartQuotes(): { isOn: boolean; set: (isOn: boolean) => void } {
	return { isOn: useFeatureState($smartQuotes), set: setSmartQuotes };
}

function setSmartQuotes(isOn: boolean): void {
	$smartQuotes.set(isOn);
	SMART_QUOTES.write(isOn);
}
