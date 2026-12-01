import { useFeatureState } from 'feature-react/state';
import React from 'react';
import {
	Dialog,
	DialogContent,
	HouseIcon,
	SearchList,
	toastWithUndo,
	tryOrTell,
	type TSearchListItem
} from '@/components';
import { PageIcon, pageTitle, parentPath, useWorkspace, type TTreeNode } from '../workspace';
import type { ShellCx } from './ShellCx';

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
	const tree = useFeatureState(workspace.$pageTree);
	const [query, setQuery] = React.useState('');
	const current = parentPath(path);
	// A page can't go inside itself or its subpages
	const own = path.replace(/\.md$/i, '');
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
							<span className="text-subtle truncate text-xs">
								{parentPath(d.folder).split('/').map(pageTitle).join(' / ')}
							</span>
						) : null}
					</>
				)
			}))
	];

	const move = (folder: string): void => {
		onDone();
		void tryOrTell("Couldn't move the page", async () => {
			const moved = workspace.move(path, folder);
			// The move's step, recorded as it is asked for, which the toast's Undo takes back as ⌘Z does
			const step = parentPath(path) !== folder ? workspace.history.latest : null;
			await moved;
			toastWithUndo({
				title: `Moved “${pageTitle(path)}” to ${folder === '' ? 'the top level' : pageTitle(folder)}`,
				type: 'success',
				undo: () => (step != null ? workspace.history.undoStep(step) : Promise.resolve()),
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
			placeholder={`Move “${pageTitle(path)}” to…`}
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
		const folder = node.kind === 'page' ? (node.companion ?? node.path.slice(0, -3)) : node.path;
		return [{ node, folder }, ...destinations(node.children)];
	});
}
