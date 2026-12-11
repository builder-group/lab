import React from 'react';
import { commands as host, type SearchHit } from '@/environment';
import { useWorkspace } from '../../workspace';

/** Each page's and database's place by its last edit, the latest 0, read when the palette opens */
export function useEditOrder(): ReadonlyMap<string, number> {
	const workspace = useWorkspace();
	const [edited, setEdited] = React.useState<ReadonlyMap<string, number>>(() => new Map());
	React.useEffect(() => {
		let isCurrent = true;
		host
			.pagesByEdit(workspace.root)
			.then((paths) => {
				if (isCurrent) {
					setEdited(new Map(paths.map((path, i) => [path, i])));
				}
			})
			.catch((error: unknown) => console.error(error));
		return () => {
			isCurrent = false;
		};
	}, [workspace]);
	return edited;
}

// Short enough to feel instant, long enough not to query on every key while typing fast
const SEARCH_DELAY_MS = 80;

/** Pages whose text, title or properties contain the words, from the index */
export function useTextSearch(query: string): { hits: SearchHit[]; isSearching: boolean } {
	const workspace = useWorkspace();
	const [result, setResult] = React.useState<{ query: string; hits: SearchHit[] }>({
		query: '',
		hits: []
	});
	const text = query.trim();

	React.useEffect(() => {
		if (text.length < 2) {
			return;
		}
		let isCurrent = true;
		const timer = window.setTimeout(() => {
			host
				.search(workspace.root, text, 20)
				.catch((error: unknown) => {
					console.error(error);
					return [];
				})
				.then((hits) => {
					if (isCurrent) {
						setResult({ query: text, hits });
					}
				});
		}, SEARCH_DELAY_MS);
		return () => {
			isCurrent = false;
			window.clearTimeout(timer);
		};
	}, [workspace, text]);

	if (text.length < 2) {
		return { hits: [], isSearching: false };
	}
	// Only hits for exactly this text show, so Enter never opens a result of an earlier query
	const isSearching = result.query !== text;
	return { hits: isSearching ? [] : result.hits, isSearching };
}
