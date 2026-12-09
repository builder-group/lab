import React from 'react';
import type { PropertyLink } from '@/environment';
import { useWorkspace } from '../../workspace';
import type { TLinkedRow } from './format';

/**
 * The links of relations read from the page at `from`'s own frontmatter (`PageFile.links`), by property name, each
 * as the page Rust's link resolver finds (`LinkResolver`), for a page the index hasn't read yet, such as today's just
 * made by its repeat: its relations show as the pages they are rather than as the links' text. A link shows by the
 * name of the page it names until it is resolved, and not at all once it turns out to name no page, as the index
 * leaves out a link that names no row.
 */
export function useFrontmatterLinks(
	from: string,
	links: Readonly<Record<string, PropertyLink[]>>
): Readonly<Record<string, TLinkedRow[]>> {
	const workspace = useWorkspace();
	const key = JSON.stringify(links);
	const [resolved, setResolved] = React.useState<{
		key: string;
		links: Record<string, TLinkedRow[]>;
	} | null>(null);
	React.useEffect(() => {
		let isCurrent = true;
		const read = Object.entries(JSON.parse(key) as Record<string, PropertyLink[]>).map(
			async ([name, items]) => {
				const rows = await Promise.all(
					items.map(async (link): Promise<TLinkedRow[]> => {
						const target = await workspace.links.resolve(from, link.text).catch(() => null);
						return target?.kind === 'page' ? [{ path: target.path, title: link.name }] : [];
					})
				);
				return [name, rows.flat()] as const;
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
	if (resolved?.key === key) {
		return resolved.links;
	}
	return Object.fromEntries(
		Object.entries(links).map(([name, items]) => [
			name,
			items.map((link) => ({ path: null, title: link.name }))
		])
	);
}
