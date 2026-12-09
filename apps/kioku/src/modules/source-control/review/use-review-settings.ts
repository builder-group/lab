import React from 'react';
import { deviceSetting, isOneOf, type TDeviceSetting } from '@/environment';
import type { TCompareWith } from '../history/CompareWith';
import type { TPageMode } from './PageModeTabs';

/** How a review shows a change: the page with its changes highlighted, or the line diff of its Markdown */
export type TReviewMode = TPageMode;
export type TDiffStyle = 'unified' | 'split';

export interface TReviewSettings {
	mode: TReviewMode;
	diffStyle: TDiffStyle;
	/** What a version's changes are marked against, or nothing, to show it as it was */
	compareWith: TCompareWith;
	setMode: (mode: TReviewMode) => void;
	setDiffStyle: (style: TDiffStyle) => void;
	setCompareWith: (compareWith: TCompareWith) => void;
}

/**
 * The review view's mode, the line diff's style and what a version is compared with, the version before it until
 * the person picks another: settings of the person's on this device, like the code blocks' wrap
 */
export function useReviewSettings(): TReviewSettings {
	const [mode, setMode] = useSetting(REVIEW_MODE);
	const [diffStyle, setDiffStyle] = useSetting(DIFF_STYLE);
	const [compareWith, setCompareWith] = useSetting(COMPARE_WITH);
	return { mode, diffStyle, compareWith, setMode, setDiffStyle, setCompareWith };
}

/** A setting as React state that follows other windows */
function useSetting<T>(setting: TDeviceSetting<T>): [T, (value: T) => void] {
	const [value, setValue] = React.useState(setting.read);
	React.useEffect(() => setting.listen((next) => setValue(() => next)), [setting]);
	const set = React.useCallback(
		(next: T) => {
			setting.write(next);
			setValue(() => next);
		},
		[setting]
	);
	return [value, set];
}

const REVIEW_MODE = deviceSetting<TReviewMode>({
	name: 'reviewMode',
	is: isOneOf(['page', 'markdown']),
	fallback: 'page'
});
const DIFF_STYLE = deviceSetting<TDiffStyle>({
	name: 'reviewDiffStyle',
	is: isOneOf(['unified', 'split']),
	fallback: 'unified'
});
const COMPARE_WITH = deviceSetting<TCompareWith>({
	name: 'reviewCompareWith',
	is: isOneOf(['previous', 'now', 'nothing']),
	fallback: 'previous'
});
