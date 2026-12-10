import { useFeatureState } from 'feature-react/state';
import { isOneOf, settingState } from '@/environment';
import type { TFrameLoading, TWatched } from '../spec/host';

/*
 * When embeds load their frame, every kind alike, a video, a map, a playlist or any page: `auto` as they come into
 * view, as Notion's do, or `click` only when the person asks, so opening a page contacts no other site. A setting of
 * the person's on this device, Kioku settings › General › Load embeds.
 */

const EMBED_LOADING_SETTING = settingState<TFrameLoading>({
	name: 'embedLoading',
	is: isOneOf(['auto', 'click']),
	fallback: 'auto'
});

/** When embeds load, for a block's part */
export function useEmbedLoading(): TFrameLoading {
	return useFeatureState(EMBED_LOADING_SETTING.$value);
}

/** When embeds load, as the frames capability gives it to blocks */
export const EMBED_LOADING: TWatched<TFrameLoading> = {
	get: () => EMBED_LOADING_SETTING.$value.get(),
	watch: (listener) => EMBED_LOADING_SETTING.$value.listen(() => listener())
};

export function setEmbedLoading(next: TFrameLoading): void {
	EMBED_LOADING_SETTING.set(next);
}
