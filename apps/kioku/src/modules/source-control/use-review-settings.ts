import React from 'react';
import type { TCompareWith } from './CompareWith';

/** How a review shows a change: the page with its changes highlighted, or the line diff of its Markdown */
export type TReviewMode = 'page' | 'markdown';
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
	const [mode, setMode] = React.useState<TReviewMode>(() =>
		read(MODE_KEY) === 'markdown' ? 'markdown' : 'page'
	);
	const [diffStyle, setDiffStyle] = React.useState<TDiffStyle>(() =>
		read(STYLE_KEY) === 'split' ? 'split' : 'unified'
	);
	const [compareWith, setCompareWith] = React.useState<TCompareWith>(() => {
		const stored = read(COMPARE_KEY);
		return stored === 'now' || stored === 'nothing' ? stored : 'previous';
	});
	return {
		mode,
		diffStyle,
		compareWith,
		setMode: (next) => {
			write(MODE_KEY, next);
			setMode(next);
		},
		setDiffStyle: (next) => {
			write(STYLE_KEY, next);
			setDiffStyle(next);
		},
		setCompareWith: (next) => {
			write(COMPARE_KEY, next);
			setCompareWith(next);
		}
	};
}

const MODE_KEY = 'kioku:review-mode';
const STYLE_KEY = 'kioku:review-diff-style';
const COMPARE_KEY = 'kioku:review-compare-with';

function read(key: string): string | null {
	try {
		return localStorage.getItem(key);
	} catch {
		return null;
	}
}

function write(key: string, value: string): void {
	try {
		localStorage.setItem(key, value);
	} catch {
		// Storage can be full or blocked; the choice then lasts until the window closes
	}
}
