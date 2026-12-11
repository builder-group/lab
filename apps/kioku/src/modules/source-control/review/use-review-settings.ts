import { useFeatureState } from 'feature-react/state';
import { isOneOf, settingState } from '@/environment';
import type { TCompareWith } from '../history/CompareWith';
import type { TPageMode } from './PageModeTabs';

export type TDiffStyle = 'unified' | 'split';

export interface TReviewSettings {
	/** The page with its changes highlighted, or the line diff of its Markdown */
	mode: TPageMode;
	diffStyle: TDiffStyle;
	/** What a version's changes are marked against, or nothing, to show it as it was */
	compareWith: TCompareWith;
	setMode: (mode: TPageMode) => void;
	setDiffStyle: (style: TDiffStyle) => void;
	setCompareWith: (compareWith: TCompareWith) => void;
}

/**
 * The review view's mode, the line diff's style and what a version is compared with, the version before it until
 * the person picks another: settings of the person's on this device, like the code blocks' wrap
 */
export function useReviewSettings(): TReviewSettings {
	return {
		mode: useFeatureState(REVIEW_MODE.$value),
		diffStyle: useFeatureState(DIFF_STYLE.$value),
		compareWith: useFeatureState(COMPARE_WITH.$value),
		setMode: REVIEW_MODE.set,
		setDiffStyle: DIFF_STYLE.set,
		setCompareWith: COMPARE_WITH.set
	};
}

const REVIEW_MODE = settingState<TPageMode>({
	name: 'reviewMode',
	is: isOneOf(['page', 'markdown']),
	fallback: 'page'
});
const DIFF_STYLE = settingState<TDiffStyle>({
	name: 'reviewDiffStyle',
	is: isOneOf(['unified', 'split']),
	fallback: 'unified'
});
const COMPARE_WITH = settingState<TCompareWith>({
	name: 'reviewCompareWith',
	is: isOneOf(['previous', 'now', 'nothing']),
	fallback: 'previous'
});
