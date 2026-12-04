import { useFeatureState } from 'feature-react/state';
import { createState } from 'feature-state';
import { deviceRecord, isBoolean } from '@/environment';

/*
 * Whether Settings lists the pages for people who build Kioku, such as Components, the component library in its
 * states, and ⌘K finds them. Off for everyone else, so a Notion person never meets developer UI; on by default in a
 * development build. The pages ship in release builds too, loaded only when opened, since production CSS and the
 * native bundle are where class strings break. Device state, never written to a file.
 */

const DEVELOPER_TOOLS = deviceRecord({
	name: 'developer-tools',
	version: 1,
	is: isBoolean,
	fallback: import.meta.env.DEV
});

export const $developerTools = createState(DEVELOPER_TOOLS.read());

/** Whether the developer pages show, and how to change it, for Settings */
export function useDeveloperTools(): { isOn: boolean; set: (isOn: boolean) => void } {
	return { isOn: useFeatureState($developerTools), set: setDeveloperTools };
}

function setDeveloperTools(isOn: boolean): void {
	$developerTools.set(isOn);
	DEVELOPER_TOOLS.write(isOn);
}
