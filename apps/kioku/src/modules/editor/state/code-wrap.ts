import { useFeatureState } from 'feature-react/state';
import { createState } from 'feature-state';
import { deviceSetting, isBoolean } from '@/environment';

/*
 * Whether code blocks wrap long lines: one preference for every code block on this device, Settings › Wrap code, which
 * the editor shows as `data-code-wrap` and `blocks/code/code.css` applies to `.kioku-code`. On by default, as Notion's
 * code wraps. It is a setting of the person's on this device, never written to a workspace's file, so the page body's
 * grammar holds no wrap of its own.
 */

const CODE_WRAP = deviceSetting({ name: 'codeWrap', is: isBoolean, fallback: true });

/** Whether code blocks wrap long lines, for the editor's element */
export const $codeWrap = createState(CODE_WRAP.read());
CODE_WRAP.listen((isWrapped) => $codeWrap.set(isWrapped));

/** Whether code blocks wrap and how to flip it, for a block's part such as the code toolbar */
export function useCodeWrap(): { isWrapped: boolean; toggle: () => void } {
	return { isWrapped: useFeatureState($codeWrap), toggle: toggleCodeWrap };
}

function toggleCodeWrap(): void {
	const next = !$codeWrap.get();
	$codeWrap.set(next);
	CODE_WRAP.write(next);
}
