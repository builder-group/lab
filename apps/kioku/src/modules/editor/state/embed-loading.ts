import { useFeatureState } from 'feature-react/state';
import { createState } from 'feature-state';
import { deviceSetting, isOneOf } from '@/environment';
import type { TFrameLoading, TWatched } from '../spec/host';

/*
 * When embeds load their frame, every kind alike, a video, a map, a playlist or any page: `auto` as they come into
 * view, as Notion's do, or `click` only when the person asks, so opening a page contacts no other site. A setting of
 * the person's on this device, Kioku settings › General › Load embeds.
 */

const EMBED_LOADING_SETTING = deviceSetting<TFrameLoading>({
	name: 'embedLoading',
	is: isOneOf(['auto', 'click']),
	fallback: 'auto'
});

const $embedLoading = createState<TFrameLoading>(EMBED_LOADING_SETTING.read());
EMBED_LOADING_SETTING.listen((loading) => $embedLoading.set(loading));

/** When embeds load, for a block's part */
export function useEmbedLoading(): TFrameLoading {
	return useFeatureState($embedLoading);
}

/** When embeds load, as the frames capability gives it to blocks */
export const EMBED_LOADING: TWatched<TFrameLoading> = {
	get: () => $embedLoading.get(),
	watch: (listener) => $embedLoading.listen(() => listener())
};

export function setEmbedLoading(next: TFrameLoading): void {
	$embedLoading.set(next);
	EMBED_LOADING_SETTING.write(next);
}
