import { useFeatureState } from 'feature-react/state';
import React from 'react';
import {
	Dialog,
	DialogContent,
	HouseIcon,
	SearchList,
	tryOrTell,
	type TSearchListItem
} from '@/components';
import { PageIcon, parentPath, useWorkspace, type TTreeNode } from '../../workspace';
import type { ShellCx } from '../ShellCx';

/**
 * "Move to…": picks a page or database to put a page or database inside, or the top level, like Notion's. A page
 * moved into a database becomes one of its rows.
 */
export const MoveDialog: React.FC<{ shell: ShellCx }> = (props) => {
	const { shell } = props;
	const path = useFeatureState(shell.$movingPath);
	return (
		<Dialog open={path != null} onOpenChange={(open) => !open && shell.$movingPath.set(null)}>
			<DialogContent size="palette" aria-label="Move to" className="max-h-[min(420px,60vh)]">
				{path != null ? <MoveList path={path} onDone={() => shell.$movingPath.set(null)} /> : null}
			</DialogContent>
		</Dialog>
	);
};

const MoveList: React.FC<{ path: string; onDone: () => void }> = (props) => {
	const { path, onDone } = props;
	const workspace = useWorkspace();
	const tree = useFeatureState(workspace.tree.$tree);
	const [query, setQuery] = React.useState('');
	const current = parentPath(path);
	// A page can't go inside itself or its subpages, the folder Rust lists beside it
	const own = workspace.tree.entry(path)?.companion ?? path;
	// Each place's title by its folder, for the folders above a place and the toast
	const titles = new Map(destinations(tree).map((d) => [d.folder, d.node.title]));
	const placeTitle = (folder: string): string =>
		titles.get(folder) ?? folder.split('/').pop() ?? folder;
	const above = (folder: string): string => {
		const parts = parentPath(folder).split('/');
		return parts.map((_, i) => placeTitle(parts.slice(0, i + 1).join('/'))).join(' / ');
	};
	const items: TSearchListItem<string>[] = [
		{
			value: '',
			label: 'Top level',
			isSelected: current === '',
			content: (
				<>
					<HouseIcon className="text-faint" />
					Top level
				</>
			)
		},
		...destinations(tree)
			.filter((d) => d.folder !== own && !d.folder.startsWith(`${own}/`))
			.map((d) => ({
				value: d.folder,
				label: d.node.title,
				isSelected: d.folder === current,
				content: (
					<>
						<PageIcon path={d.node.path} companion={d.node.companion} kind={d.node.kind} />
						<span className="truncate">{d.node.title}</span>
						{parentPath(d.folder) !== '' ? (
							<span className="text-subtle truncate text-xs">{above(d.folder)}</span>
						) : null}
					</>
				)
			}))
	];

	const move = (folder: string): void => {
		onDone();
		// Read before the move, which takes the page's title away from its old path
		const title = workspace.tree.pageTitle(path);
		void tryOrTell("Couldn't move the page", async () => {
			// The move's step, which the toast's Undo takes back as ⌘Z does
			const step = await workspace.history.action(() => workspace.pages.move(path, folder));
			workspace.history.toast(step, {
				title: `Moved “${title}” to ${folder === '' ? 'the top level' : placeTitle(folder)}`,
				type: 'success',
				failure: "Couldn't move the page back"
			});
		});
	};

	return (
		<SearchList
			items={items}
			query={query}
			onQueryChange={setQuery}
			onSelect={move}
			placeholder={`Move “${workspace.tree.pageTitle(path)}” to…`}
			emptyText="No pages match"
			className="max-h-[inherit]"
		/>
	);
};

/**
 * Pages, folders and databases that can hold pages, each with the folder its pages go in, in sidebar order. A
 * database's rows are its pages, which the sidebar leaves out.
 */
function destinations(nodes: TTreeNode[]): { node: TTreeNode; folder: string }[] {
	return nodes.flatMap((node) => {
		if (node.kind === 'database') {
			return [{ node, folder: node.path }];
		}
		return [{ node, folder: node.folder }, ...destinations(node.children)];
	});
}
