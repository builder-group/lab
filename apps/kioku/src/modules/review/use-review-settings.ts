import React from 'react';

/** How a review shows a change: the page with its changes highlighted, or the line diff of its Markdown */
export type TReviewMode = 'page' | 'markdown';
export type TDiffStyle = 'unified' | 'split';

export interface TReviewSettings {
	mode: TReviewMode;
	diffStyle: TDiffStyle;
	setMode: (mode: TReviewMode) => void;
	setDiffStyle: (style: TDiffStyle) => void;
}

/** The review view's mode and the line diff's style, kept per device like the code blocks' wrap */
export function useReviewSettings(): TReviewSettings {
	const [mode, setMode] = React.useState<TReviewMode>(() =>
		read(MODE_KEY) === 'markdown' ? 'markdown' : 'page'
	);
	const [diffStyle, setDiffStyle] = React.useState<TDiffStyle>(() =>
		read(STYLE_KEY) === 'split' ? 'split' : 'unified'
	);
	return {
		mode,
		diffStyle,
		setMode: (next) => {
			write(MODE_KEY, next);
			setMode(next);
		},
		setDiffStyle: (next) => {
			write(STYLE_KEY, next);
			setDiffStyle(next);
		}
	};
}

const MODE_KEY = 'kioku:review-mode';
const STYLE_KEY = 'kioku:review-diff-style';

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
