import React from 'react';
import type { TKernelEditorHandle } from '../editor';

/**
 * A value worked out from the editor's document, again a moment after typing pauses, so a long page's keys never
 * wait for it. `null` until the editor is ready.
 */
export function useEditorValue<T>(
	editor: TKernelEditorHandle | null,
	read: (editor: TKernelEditorHandle) => T
): T | null {
	const readRef = React.useRef(read);
	React.useEffect(() => {
		readRef.current = read;
	});
	const [value, setValue] = React.useState<{ editor: TKernelEditorHandle; value: T } | null>(null);
	React.useEffect(() => {
		if (editor == null) {
			return;
		}
		setValue({ editor, value: readRef.current(editor) });
		let timer = 0;
		const stop = editor.onDocChange(() => {
			window.clearTimeout(timer);
			timer = window.setTimeout(() => setValue({ editor, value: readRef.current(editor) }), 150);
		});
		return () => {
			window.clearTimeout(timer);
			stop();
		};
	}, [editor]);
	return value != null && value.editor === editor ? value.value : null;
}
