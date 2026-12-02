import { useCompute, useFeatureState } from 'feature-react/state';
import React from 'react';
import { commands, type LastEdit } from '@/environment';
import { useWorkspace } from '../workspace';

/**
 * When a page or database last changed and who changed it, read again when its files' changes come, go or change hands
 * and when a version is made. A save of a page with changes not in a version yet moves its last edit to now without
 * asking Rust again.
 */
export function useLastEdit(path: string): LastEdit | null {
	const workspace = useWorkspace();
	const { changeKey, reload } = useEditKeys(path);
	const loaded = useLoaded(path, reload, () => commands.lastEdit(workspace.root, path));
	// When the page's change last moved, in Unix seconds, and what the last edit was read on then
	const [moved, setMoved] = React.useState<{ reload: string; at: number } | null>(null);
	const reloadRef = React.useRef(reload);
	const isFirstRef = React.useRef(true);
	React.useEffect(() => {
		reloadRef.current = reload;
	});
	React.useEffect(() => {
		if (isFirstRef.current) {
			isFirstRef.current = false;
			return;
		}
		setMoved({ reload: reloadRef.current, at: Math.floor(Date.now() / 1000) });
	}, [changeKey]);
	return loaded?.isUnsaved === true && moved?.reload === reload && moved.at > loaded.time
		? { ...loaded, time: moved.at }
		: loaded;
}

/** When a page was made and who made it, see `commands.pageCreated`, read again as `useLastEdit` is */
export function usePageCreated(path: string): LastEdit | null {
	const workspace = useWorkspace();
	const { reload } = useEditKeys(path);
	return useLoaded(path, reload, () => commands.pageCreated(workspace.root, path));
}

/**
 * Who saved or wrote an edit: its agents and Outside Kioku, else you or whoever saved the version, such as through a
 * sync
 */
export function editAuthor(edit: LastEdit, user: string): string {
	const credited = [...new Set(edit.agents), ...(edit.outside ? ['Outside Kioku'] : [])];
	if (credited.length > 0) {
		return credited.join(', ');
	}
	return edit.author == null || edit.author === user ? 'you' : edit.author;
}

/*
 * A page's entries in the change list: `changeKey` moves with every write, and `reload`, what its edits are read again
 * on, when an entry comes or goes or gets a credit, and with versions
 */
function useEditKeys(path: string): { changeKey: string; reload: string } {
	const workspace = useWorkspace();
	const entries = useCompute(
		workspace.versions.$changes,
		(changes) => changes.filter((c) => c.path === path || c.path.startsWith(`${path}/`)),
		[path]
	);
	const changeKey = entries.map((c) => `${c.path}:${c.id ?? ''}`).join('\n');
	const whose = entries
		.map((c) => `${c.path}:${c.agents.map((a) => a.session).join(',')}`)
		.join('\n');
	const history = useFeatureState(workspace.versions.$history);
	return { changeKey, reload: `${whose}\u0000${String(history)}` };
}

function useLoaded<T>(path: string, reload: string, load: () => Promise<T | null>): T | null {
	const [result, setResult] = React.useState<{ path: string; value: T | null } | null>(null);
	const loadRef = React.useRef(load);
	React.useEffect(() => {
		loadRef.current = load;
	});
	React.useEffect(() => {
		let isCurrent = true;
		loadRef.current().then(
			(value) => {
				if (isCurrent) {
					setResult({ path, value });
				}
			},
			(error: unknown) => console.error(error)
		);
		return () => {
			isCurrent = false;
		};
	}, [path, reload]);
	return result?.path === path ? result.value : null;
}
