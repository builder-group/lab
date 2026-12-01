import { useFeatureState } from 'feature-react/state';
import { createState } from 'feature-state';

/*
 * When embeds of live content, such as a map or a widget, load their frame: `auto` once they scroll into view, or
 * `click` only when the person asks, so opening a page contacts no other site. Videos always show their poster first
 * and load on a click. Device state, Settings › Preferences, never written to a file.
 */

export type TEmbedLoading = 'auto' | 'click';

const EMBED_LOADING_KEY = 'kioku:embed-loading';

export const $embedLoading = createState<TEmbedLoading>(readEmbedLoading());

/** When live embeds load, for a block's part */
export function useEmbedLoading(): TEmbedLoading {
	return useFeatureState($embedLoading);
}

export function setEmbedLoading(next: TEmbedLoading): void {
	$embedLoading.set(next);
	try {
		localStorage.setItem(EMBED_LOADING_KEY, next);
	} catch {
		// Not kept when storage is unavailable
	}
}

function readEmbedLoading(): TEmbedLoading {
	try {
		return localStorage.getItem(EMBED_LOADING_KEY) === 'click' ? 'click' : 'auto';
	} catch {
		return 'auto';
	}
}
