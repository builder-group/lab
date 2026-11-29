import { useFeatureState } from 'feature-react/state';
import { createState } from 'feature-state';

/*
 * Whether code blocks wrap long lines: one setting for every code block on this device, like Capy's, which the
 * editor shows as `data-code-wrap` and `blocks/code/code.css` applies to `.kioku-code`. It is device state, never
 * written to a file.
 */

/** Whether code blocks wrap long lines, for the editor's element */
export const $codeWrap = createState(readCodeWrap());

/** Whether code blocks wrap and how to flip it, for a block's part such as the code toolbar */
export function useCodeWrap(): { isWrapped: boolean; toggle: () => void } {
	return { isWrapped: useFeatureState($codeWrap), toggle: toggleCodeWrap };
}

function toggleCodeWrap(): void {
	const next = !$codeWrap.get();
	$codeWrap.set(next);
	try {
		localStorage.setItem(CODE_WRAP_KEY, next ? 'true' : 'false');
	} catch {
		// Not kept when storage is unavailable
	}
}

function readCodeWrap(): boolean {
	try {
		return localStorage.getItem(CODE_WRAP_KEY) === 'true';
	} catch {
		return false;
	}
}

const CODE_WRAP_KEY = 'kioku:code-wrap';
