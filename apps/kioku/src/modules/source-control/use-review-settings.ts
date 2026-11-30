import React from 'react';

/** How a review shows a change: the page with its changes highlighted, or the line diff of its Markdown */
export type TReviewMode = 'page' | 'markdown';
export type TDiffStyle = 'unified' | 'split';

export interface TReviewSettings {
	mode: TReviewMode;
	diffStyle: TDiffStyle;
	/** Whether a version shows its changes marked or the page as it was, Google Docs' Show changes */
	isShowingChanges: boolean;
	setMode: (mode: TReviewMode) => void;
	setDiffStyle: (style: TDiffStyle) => void;
	setShowingChanges: (isShowing: boolean) => void;
}

/** The review view's mode, the line diff's style and Show changes, kept per device like the code blocks' wrap */
export function useReviewSettings(): TReviewSettings {
	const [mode, setMode] = React.useState<TReviewMode>(() =>
		read(MODE_KEY) === 'markdown' ? 'markdown' : 'page'
	);
	const [diffStyle, setDiffStyle] = React.useState<TDiffStyle>(() =>
		read(STYLE_KEY) === 'split' ? 'split' : 'unified'
	);
	const [isShowingChanges, setIsShowingChanges] = React.useState(() => read(CHANGES_KEY) !== 'off');
	return {
		mode,
		diffStyle,
		isShowingChanges,
		setMode: (next) => {
			write(MODE_KEY, next);
			setMode(next);
		},
		setDiffStyle: (next) => {
			write(STYLE_KEY, next);
			setDiffStyle(next);
		},
		setShowingChanges: (isShowing) => {
			write(CHANGES_KEY, isShowing ? 'on' : 'off');
			setIsShowingChanges(isShowing);
		}
	};
}

const MODE_KEY = 'kioku:review-mode';
const STYLE_KEY = 'kioku:review-diff-style';
const CHANGES_KEY = 'kioku:review-show-changes';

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
