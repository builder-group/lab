import { useFeatureState } from 'feature-react/state';
import { createState } from 'feature-state';

/*
 * Whether typed quotes curl on this device, as Notion's do: "a" becomes “a” and it's becomes it’s. On unless the
 * person turned it off in Preferences. It is device state, never written to a file.
 */

const SMART_QUOTES_KEY = 'kioku:smart-quotes';

export const $smartQuotes = createState(readSmartQuotes());

/** Whether typed quotes curl, and how to change it, for Settings */
export function useSmartQuotes(): { isOn: boolean; set: (isOn: boolean) => void } {
	return { isOn: useFeatureState($smartQuotes), set: setSmartQuotes };
}

function setSmartQuotes(isOn: boolean): void {
	$smartQuotes.set(isOn);
	try {
		localStorage.setItem(SMART_QUOTES_KEY, isOn ? 'true' : 'false');
	} catch {
		// Not kept when storage is unavailable
	}
}

function readSmartQuotes(): boolean {
	try {
		return localStorage.getItem(SMART_QUOTES_KEY) !== 'false';
	} catch {
		return true;
	}
}
