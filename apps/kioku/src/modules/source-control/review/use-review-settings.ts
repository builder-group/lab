import React from 'react';
import { deviceRecord, isOneOf } from '@/environment';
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
 * the person picks another, kept per device like the code blocks' wrap
 */
export function useReviewSettings(): TReviewSettings {
	const [mode, setMode] = React.useState(REVIEW_MODE.read);
	const [diffStyle, setDiffStyle] = React.useState(DIFF_STYLE.read);
	const [compareWith, setCompareWith] = React.useState(COMPARE_WITH.read);
	return {
		mode,
		diffStyle,
		compareWith,
		setMode: (next) => {
			REVIEW_MODE.write(next);
			setMode(next);
		},
		setDiffStyle: (next) => {
			DIFF_STYLE.write(next);
			setDiffStyle(next);
		},
		setCompareWith: (next) => {
			COMPARE_WITH.write(next);
			setCompareWith(next);
		}
	};
}

const REVIEW_MODE = deviceRecord<TReviewMode>({
	name: 'review-mode',
	version: 1,
	is: isOneOf(['page', 'markdown']),
	fallback: 'page'
});
const DIFF_STYLE = deviceRecord<TDiffStyle>({
	name: 'review-diff-style',
	version: 1,
	is: isOneOf(['unified', 'split']),
	fallback: 'unified'
});
const COMPARE_WITH = deviceRecord<TCompareWith>({
	name: 'review-compare-with',
	version: 1,
	is: isOneOf(['previous', 'now', 'nothing']),
	fallback: 'previous'
});
