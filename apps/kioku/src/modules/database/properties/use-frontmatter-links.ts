import React from 'react';
import { linkTarget, useWorkspace } from '../../workspace';
import { linkTitle, type TLinkedRow } from './format';

/**
 * The links of relations read from the page at `from`'s own frontmatter, by property name, each as the page Rust's
 * link resolver finds (`LinkResolver`), for a page the index hasn't read yet, such as today's just made by its repeat:
 * its relations show as the pages they are rather than as the links' text. A link that names no page keeps its text.
 */
export function useFrontmatterLinks(
	from: string,
	values: Readonly<Record<string, unknown>>
): Readonly<Record<string, TLinkedRow[]>> {
	const workspace = useWorkspace();
	const key = JSON.stringify(values);
	const [resolved, setResolved] = React.useState<{
		key: string;
		links: Record<string, TLinkedRow[]>;
	} | null>(null);
	React.useEffect(() => {
		let isCurrent = true;
		const read = Object.entries(JSON.parse(key) as Record<string, unknown>).map(
			async ([name, value]) => {
				const items = (Array.isArray(value) ? value : [value]).filter(
					(item): item is string => typeof item === 'string' && item.trim() !== ''
				);
				const rows = await Promise.all(
					items.map(async (item): Promise<TLinkedRow> => {
						const inner = /^\[\[([^\]]*)\]\]$/.exec(item.trim())?.[1] ?? item.trim();
						const target = await workspace.links.resolve(from, linkTarget(inner)).catch(() => null);
						const path = target?.kind === 'page' ? target.path : null;
						return { path, title: linkTitle(item) };
					})
				);
				return [name, rows] as const;
			}
		);
		void Promise.all(read).then((entries) => {
			if (isCurrent) {
				setResolved({ key, links: Object.fromEntries(entries) });
			}
		});
		return () => {
			isCurrent = false;
		};
	}, [workspace, from, key]);
	return resolved?.key === key ? resolved.links : NO_LINKS;
}

const NO_LINKS: Readonly<Record<string, TLinkedRow[]>> = {};
