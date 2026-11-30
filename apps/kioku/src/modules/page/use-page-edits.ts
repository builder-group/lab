import { useCompute, useFeatureState } from 'feature-react/state';
import React from 'react';
import { commands, type LastEdit } from '@/environment';
import { useWorkspace } from '../workspace';

/**
 * When a page or database last changed and who changed it, read again when its files' changes come, go or change hands
 * and when a version is made. A save of a page with changes not in a version yet moves its last edit to now without
 * asking Rust again. `isOutside` while a change made outside Kioku waits for review.
 */
export function useLastEdit(path: string): { edit: LastEdit | null; isOutside: boolean } {
	const workspace = useWorkspace();
	const { changeKey, reload } = useEditKeys(path);
	const loaded = useLoaded(path, reload, () => workspace.lastEdit(path));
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
	const edit =
		loaded?.isUnsaved === true && moved?.reload === reload && moved.at > loaded.time
			? { ...loaded, time: moved.at }
			: loaded;
	return { edit, isOutside: changeKey.includes(':outside') };
}

/** When a page was made and who made it, see `commands.pageCreated`, read again as `useLastEdit` is */
export function usePageCreated(path: string): LastEdit | null {
	const workspace = useWorkspace();
	const { reload } = useEditKeys(path);
	return useLoaded(path, reload, () => commands.pageCreated(workspace.root, path));
}

/** Who saved or wrote an edit: its agents, else you or whoever saved the version, such as through a sync */
export function editAuthor(edit: LastEdit, user: string): string {
	if (edit.agents.length > 0) {
		return [...new Set(edit.agents)].join(', ');
	}
	return edit.author == null || edit.author === user ? 'you' : edit.author;
}

/*
 * A page's entries in the change list: `changeKey` moves with every write, and `reload`, what its edits are read again
 * on, when an entry comes or goes, is the person's or an outside change or gets an agent, and with versions
 */
function useEditKeys(path: string): { changeKey: string; reload: string } {
	const workspace = useWorkspace();
	const entries = useCompute(
		workspace.versions.$changes,
		(changes) => changes.filter((c) => c.path === path || c.path.startsWith(`${path}/`)),
		[path]
	);
	const changeKey = entries.map((c) => `${c.path}:${c.id ?? ''}:${c.origin}`).join('\n');
	const whose = entries
		.map((c) => `${c.path}:${c.origin}:${c.agents.map((a) => a.session).join(',')}`)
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
