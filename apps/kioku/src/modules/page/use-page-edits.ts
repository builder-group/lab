import { useCompute, useFeatureState } from 'feature-react/state';
import React from 'react';
import { commands, type LastEdit } from '@/environment';
import { useWorkspace } from '../workspace';

/**
 * When a page or database last changed and who changed it, read again whenever its changes do, a version is made or
 * files change on disk. `isOutside` while a change made outside Kioku waits for review.
 */
export function useLastEdit(path: string): { edit: LastEdit | null; isOutside: boolean } {
	const workspace = useWorkspace();
	const { changeKey, reload } = useEditKeys(path);
	const edit = useLoaded(path, reload, () => workspace.lastEdit(path));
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

// What a page's edits are read again on: its entries in the change list, files changing on disk and versions
function useEditKeys(path: string): { changeKey: string; reload: string } {
	const workspace = useWorkspace();
	const changeKey = useCompute(
		workspace.versions.$changes,
		(changes) =>
			changes
				.filter((c) => c.path === path || c.path.startsWith(`${path}/`))
				.map((c) => `${c.path}:${c.id ?? ''}:${c.origin}`)
				.join('\n'),
		[path]
	);
	const diskRevision = useFeatureState(workspace.$diskRevision);
	const history = useFeatureState(workspace.versions.$history);
	return { changeKey, reload: `${changeKey}\u0000${diskRevision}\u0000${String(history)}` };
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
