import { useFeatureState } from 'feature-react/state';
import { createState } from 'feature-state';
import { deviceSetting, isBoolean } from '@/environment';

/*
 * Whether ⌘K shows the highlighted row's preview beside the results: on by default, as Notion's search does, and
 * turned off by the toggle at the field's right end. A setting of the person's on this device, as Kioku's own
 * settings are, with no row of its own in Kioku settings, since the toggle is where it is changed.
 */

const SEARCH_PREVIEW = deviceSetting({ name: 'searchPreview', is: isBoolean, fallback: true });

const $searchPreview = createState(SEARCH_PREVIEW.read());
SEARCH_PREVIEW.listen((isShown) => $searchPreview.set(isShown));

/** Whether ⌘K's preview shows, and how to show or hide it */
export function useSearchPreview(): { isShown: boolean; toggle: () => void } {
	return { isShown: useFeatureState($searchPreview), toggle: toggleSearchPreview };
}

function toggleSearchPreview(): void {
	const next = !$searchPreview.get();
	$searchPreview.set(next);
	SEARCH_PREVIEW.write(next);
}
