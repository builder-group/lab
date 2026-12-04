import { useFeatureState } from 'feature-react/state';
import { createState } from 'feature-state';
import { deviceRecord, isOneOf } from '@/environment';
import type { TFrameLoading, TWatched } from '../spec/host';

/*
 * When embeds load their frame, every kind alike, a video, a map, a playlist or any page: `auto` as they come into
 * view, as Notion's do, or `click` only when the person asks, so opening a page contacts no other site. Device state,
 * Settings › Preferences › Load embeds, never written to a file.
 */

export type TEmbedLoading = TFrameLoading;

const EMBED_LOADING_RECORD = deviceRecord<TEmbedLoading>({
	name: 'embed-loading',
	version: 1,
	is: isOneOf(['auto', 'click']),
	fallback: 'auto'
});

const $embedLoading = createState<TEmbedLoading>(EMBED_LOADING_RECORD.read());

/** When embeds load, for a block's part */
export function useEmbedLoading(): TEmbedLoading {
	return useFeatureState($embedLoading);
}

/** When embeds load, as the frames capability gives it to blocks */
export const EMBED_LOADING: TWatched<TEmbedLoading> = {
	get: () => $embedLoading.get(),
	watch: (listener) => $embedLoading.listen(() => listener())
};

export function setEmbedLoading(next: TEmbedLoading): void {
	$embedLoading.set(next);
	EMBED_LOADING_RECORD.write(next);
}
