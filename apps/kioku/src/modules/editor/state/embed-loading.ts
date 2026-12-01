import { useFeatureState } from 'feature-react/state';
import { createState } from 'feature-state';
import { deviceRecord, isOneOf } from '@/environment';

/*
 * When embeds of live content, such as a map or a widget, load their frame: `auto` once they scroll into view, or
 * `click` only when the person asks, so opening a page contacts no other site. Videos always show their poster first
 * and load on a click. Device state, Settings › Preferences, never written to a file.
 */

export type TEmbedLoading = 'auto' | 'click';

const EMBED_LOADING = deviceRecord<TEmbedLoading>({
	name: 'embed-loading',
	version: 1,
	is: isOneOf(['auto', 'click']),
	fallback: 'auto'
});

export const $embedLoading = createState<TEmbedLoading>(EMBED_LOADING.read());

/** When live embeds load, for a block's part */
export function useEmbedLoading(): TEmbedLoading {
	return useFeatureState($embedLoading);
}

export function setEmbedLoading(next: TEmbedLoading): void {
	$embedLoading.set(next);
	EMBED_LOADING.write(next);
}
