import React from 'react';
import type { TKernelEditorHandle } from '../editor';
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
 */
export function usePageReload(options: TPageReloadOptions): () => void {
	const { path, flush, editorRef, fileRef, lastWrittenRef, diskTextRef, pendingRef } = options;
	const { setFile, setLoadCount } = options;
	const workspace = useWorkspace();
	const stateRef = React.useRef({ isMounted: true, running: false, isQueued: false });

	const load = React.useCallback(async (): Promise<void> => {
		const state = stateRef.current;
		for (let tries = 0; tries < MAX_TRIES && state.isMounted; tries++) {
			let text: string | null;
			do {
				await flush();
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
			// Unchanged since this page wrote it: nothing to take
			if (text != null && fileRef.current != null && text === lastWrittenRef.current) {
				diskTextRef.current = text;
				return;
			}
			const parsed = text == null ? null : parsePageFile(text);
			const receive = editorRef.current?.receive;
			if (receive == null || parsed == null || fileRef.current == null) {
				diskTextRef.current = text;
				lastWrittenRef.current = text;
				fileRef.current = parsed;
				setFile(parsed);
				setLoadCount((n) => n + 1);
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
			// The header and properties follow the file; the editor keeps its own state
			setFile(parsed);
			return;
		}
	}, [
		workspace,
		path,
		flush,
		editorRef,
		fileRef,
		lastWrittenRef,
		diskTextRef,
		pendingRef,
		setFile,
		setLoadCount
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
		const isNamed = change.paths.some((p) => p === '' || p === path || path.startsWith(`${p}/`));
		if (change.external && isNamed) {
			reload();
		}
	});

	return reload;
}

interface TPageReloadOptions {
	path: string;
	flush: () => Promise<void>;
	editorRef: React.RefObject<TKernelEditorHandle | null>;
	fileRef: React.RefObject<TPageFile | null>;
	lastWrittenRef: React.RefObject<string | null>;
	diskTextRef: React.RefObject<string | null>;
	pendingRef: React.RefObject<{ timer: number; text: string } | null>;
	setFile: (file: TPageFile | null) => void;
	setLoadCount: React.Dispatch<React.SetStateAction<number>>;
}

// Reads again while the editor reported text in between, a few times at most
const MAX_TRIES = 10;
