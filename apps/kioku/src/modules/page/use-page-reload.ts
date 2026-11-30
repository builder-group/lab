import React from 'react';
import type { TKernelEditorHandle, TMarkdownTextHandle } from '../editor';
import { parsePageFile, useFilesChanged, useWorkspace, type TPageFile } from '../workspace';

/**
 * Reads the page's file again for its editor, which takes the new text in place: on `FilesChanged` naming
 * the page, such as an agent's write through `kioku mcp`, another editor or git, and whenever the page view calls the
 * returned function. One read at a time, and once more when asked during one.
 *
 * Each read first writes what the editor reported, so the file holds the person's typing and Rust has merged it with
 * the outside change (`save_page`). The text the page's next save is merged from moves on only once the editor took
 * the new text: a save of the editor's older text keeps the older base, so it merges with the change rather than
 * writing over it. On `conflict` the base stays too, so the next save, with the person's text in the blocks both
 * changed, merges with the change and its typing takes those lines, answering `replaced`.
 *
 * While Markdown mode has the page, the read goes to its text instead, keeping the selection, and the page's editor
 * falls behind. Once the mode is left, the next read hands the file to the editor, which keeps every block whose
 * bytes are the same, as for any outside change.
 */
export function usePageReload(options: TPageReloadOptions): () => void {
	const { pathRef, flush, editorRef, fileRef, lastWrittenRef, diskTextRef, pendingRef } = options;
	const { markdownRef, isMarkdownRef, isEditorBehindRef, setMarkdown, setFile } = options;
	const workspace = useWorkspace();
	const stateRef = React.useRef({ isMounted: true, running: false, isQueued: false });

	const load = React.useCallback(async (): Promise<void> => {
		const state = stateRef.current;
		for (let tries = 0; tries < MAX_TRIES && state.isMounted; tries++) {
			let text: string | null;
			do {
				await flush();
				// A read as the page is renamed, such as for the change list following the rename, waits for it
				const path = await workspace.pathAfterMoves(pathRef.current);
				text = await workspace.read(path).catch(() => null);
			} while (pendingRef.current != null && state.isMounted);
			if (!state.isMounted) {
				return;
			}
			// Deleted, such as by an agent or a pull: the editor keeps its text, typing a save couldn't write included,
			// until the tab closes
			if (text == null && fileRef.current != null) {
				return;
			}
			const parsed = text == null ? null : parsePageFile(text);
			if (isMarkdownRef.current && text != null && parsed != null) {
				// Every text Markdown mode had is written, so its text is what this page last wrote
				isEditorBehindRef.current = true;
				diskTextRef.current = text;
				lastWrittenRef.current = text;
				fileRef.current = parsed;
				setFile(parsed);
				const shown = markdownRef.current;
				if (shown != null) {
					shown.receive(text);
				} else {
					setMarkdown(text);
				}
				return;
			}
			// Unchanged since this page wrote it, and the editor has it: nothing to take
			const isEditorBehind = isEditorBehindRef.current;
			if (
				!isEditorBehind &&
				text != null &&
				fileRef.current != null &&
				text === lastWrittenRef.current
			) {
				diskTextRef.current = text;
				return;
			}
			const receive = editorRef.current?.receive;
			if (receive == null || parsed == null || fileRef.current == null) {
				diskTextRef.current = text;
				lastWrittenRef.current = text;
				fileRef.current = parsed;
				isEditorBehindRef.current = false;
				setFile(parsed);
				setMarkdown(null);
				return;
			}
			const received = await receive(parsed.body);
			if (!state.isMounted || received === 'stale') {
				continue;
			}
			if (received !== 'conflict') {
				diskTextRef.current = text;
			}
			lastWrittenRef.current = text;
			fileRef.current = parsed;
			isEditorBehindRef.current = false;
			// The header and properties follow the file; the editor keeps its own state
			setFile(parsed);
			setMarkdown(null);
			return;
		}
	}, [
		workspace,
		pathRef,
		flush,
		editorRef,
		fileRef,
		lastWrittenRef,
		diskTextRef,
		pendingRef,
		markdownRef,
		isMarkdownRef,
		isEditorBehindRef,
		setMarkdown,
		setFile
	]);

	const reload = React.useCallback(() => {
		const state = stateRef.current;
		if (state.running) {
			state.isQueued = true;
			return;
		}
		state.running = true;
		void (async () => {
			do {
				state.isQueued = false;
				await load().catch((error: unknown) => console.error(error));
			} while (state.isQueued && state.isMounted);
			state.running = false;
		})();
	}, [load]);

	React.useEffect(() => {
		const state = stateRef.current;
		state.isMounted = true;
		return () => {
			state.isMounted = false;
		};
	}, []);

	useFilesChanged((change) => {
		// The app's own writes reload through the page view: a save of this page needs nothing, others bump a revision
		const path = pathRef.current;
		const isNamed = change.paths.some((p) => p === '' || p === path || path.startsWith(`${p}/`));
		if (change.external && isNamed) {
			reload();
		}
	});

	return reload;
}

interface TPageReloadOptions {
	/** The page's path now, which a rename changes while the view stays */
	pathRef: React.RefObject<string>;
	flush: () => Promise<void>;
	editorRef: React.RefObject<TKernelEditorHandle | null>;
	fileRef: React.RefObject<TPageFile | null>;
	lastWrittenRef: React.RefObject<string | null>;
	diskTextRef: React.RefObject<string | null>;
	pendingRef: React.RefObject<{ timer: number; text: string } | null>;
	/** Markdown mode's text while it shows */
	markdownRef: React.RefObject<TMarkdownTextHandle | null>;
	/** Whether the page is to show in Markdown mode */
	isMarkdownRef: React.RefObject<boolean>;
	/** Whether the page's editor lacks the file's text, set while Markdown mode has the page */
	isEditorBehindRef: React.RefObject<boolean>;
	/** Shows Markdown mode on the file's text, or the page's editor again on `null` */
	setMarkdown: (text: string | null) => void;
	setFile: (file: TPageFile | null) => void;
}

// Reads again while the editor reported text in between, a few times at most
const MAX_TRIES = 10;
