import { useFeatureState } from 'feature-react/state';
import { isBoolean, settingState } from '@/environment';

/*
 * Whether Settings lists the pages for people who build Kioku, such as Components, the component library in its
 * states, and ⌘K finds them. Off for everyone else, so a Notion person never meets developer UI; on by default in a
 * development build. The pages ship in release builds too, loaded only when opened, since production CSS and the
 * native bundle are where class strings break. A setting of the person's on this device.
 */

const DEVELOPER_TOOLS = settingState({
	name: 'developerTools',
	is: isBoolean,
	fallback: import.meta.env.DEV
});

/** Whether the developer pages show, and how to change it, for Settings */
export function useDeveloperTools(): { isOn: boolean; set: (isOn: boolean) => void } {
	return { isOn: useFeatureState(DEVELOPER_TOOLS.$value), set: DEVELOPER_TOOLS.set };
}
