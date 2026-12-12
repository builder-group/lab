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
import type { FileEntry } from '@/environment';
import { rankMatch } from '@/lib';
import { PageIcon, parentPath, useWorkspace, type TTreeNode } from '../../workspace';

/**
 * "Move to…": picks a page or database to put pages or databases inside, or the top level, like Notion's, one or
 * several selected rows at once, as one step for ⌘Z. A page moved into a database becomes one of its rows. The sidebar's pages and databases are listed; a database's rows,
 * which the sidebar leaves out, and the pages inside them are found by typing, as in Notion.
 */
export const MoveDialog: React.FC = () => {
	const workspace = useWorkspace();
	const paths = useFeatureState(workspace.$moving);
	return (
		<Dialog open={paths != null} onOpenChange={(open) => !open && workspace.$moving.set(null)}>
			<DialogContent
				variant="palette"
				aria-label="Move to"
				// size: as tall as ⌘K at most, the palette it reads as
				className="max-h-[min(420px,60vh)]"
			>
				{paths != null && paths.length > 0 ? (
					<MoveList paths={paths} onDone={() => workspace.$moving.set(null)} />
				) : null}
			</DialogContent>
		</Dialog>
	);
};

const MoveList: React.FC<{ paths: readonly string[]; onDone: () => void }> = (props) => {
	const { paths, onDone } = props;
	const [path = ''] = paths;
	const workspace = useWorkspace();
	const tree = useFeatureState(workspace.tree.$tree);
	const files = useFeatureState(workspace.tree.$files);
	const [query, setQuery] = React.useState('');
	// Where they are, when all are in one place
	const current = paths.every((p) => parentPath(p) === parentPath(path)) ? parentPath(path) : null;
	// A page can't go inside itself or its subpages, the folder Rust lists beside it
	const owns = paths.map((p) => workspace.tree.entry(p)?.companion ?? p);
	const isOwn = (folder: string): boolean =>
		owns.some((own) => folder === own || folder.startsWith(`${own}/`));
	// Each place's title by its folder, for the folders above a place and the toast
	const titles = new Map(destinations(tree).map((d) => [d.folder, d.node.title]));
	// A row's folder of subpages is named by its page beside it, as Rust lists it, which the sidebar doesn't list
	const placeTitle = (folder: string): string => {
		const page = workspace.tree.entry(folder)?.companion;
		return (
			titles.get(folder) ??
			(page != null && workspace.tree.has(page)
				? workspace.tree.pageTitle(page)
				: (folder.split('/').pop() ?? folder))
		);
	};
	const above = (folder: string): string => {
		const parts = parentPath(folder).split('/');
		return parts.map((_, i) => placeTitle(parts.slice(0, i + 1).join('/'))).join(' / ');
	};
	const items: TSearchListItem<string>[] = [
		{
			value: '',
			label: 'Top level',
			isChecked: current === '',
			content: (
				<>
					<HouseIcon className="text-faint" />
					Top level
				</>
			)
		},
		...destinations(tree)
			.filter((d) => !isOwn(d.folder))
			.map((d) => ({
				value: d.folder,
				label: d.node.title,
				isChecked: d.folder === current,
				content: (
					<>
						<PageIcon path={d.node.path} />
						<span className="truncate">{d.node.title}</span>
						{parentPath(d.folder) !== '' ? (
							<span className="text-subtle truncate text-xs">{above(d.folder)}</span>
						) : null}
					</>
				)
			})),
		...pagesOffTree(files, tree, query, (path) => workspace.tree.pageTitle(path))
			.filter((d) => !isOwn(d.folder))
			.map((d) => ({
				value: d.folder,
				label: d.title,
				isChecked: d.folder === current,
				content: (
					<>
						<PageIcon path={d.path} />
						<span className="truncate">{d.title}</span>
						<span className="text-subtle truncate text-xs">{above(d.folder)}</span>
					</>
				)
			}))
	];

	const moved =
		paths.length === 1 ? `“${workspace.tree.pageTitle(path)}”` : `${paths.length} pages`;
	const move = (folder: string): void => {
		onDone();
		// Read before the move, which takes the page's title away from its old path
		const what = moved;
		const pages = paths.length === 1 ? 'the page' : 'the pages';
		void tryOrTell(`Couldn't move ${pages}`, async () => {
			// The move's step, which the toast's Undo takes back as ⌘Z does
			const step = await workspace.history.action(async () => {
				for (const each of paths) {
					await workspace.pages.move(each, folder);
				}
			});
			workspace.history.toast(step, {
				title: `Moved ${what} to ${folder === '' ? 'the top level' : placeTitle(folder)}`,
				type: 'success',
				failure: `Couldn't move ${pages} back`
			});
		});
	};

	return (
		<SearchList
			items={items}
			query={query}
			onQueryChange={setQuery}
			onSelect={move}
			placeholder={`Move ${moved} to…`}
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

/**
 * The pages the sidebar doesn't list, a database's rows and the pages inside them, whose titles match `query`, at
 * most `ROW_LIMIT`, each with the folder its subpages go in. None before anything is typed, as a database can hold
 * thousands.
 */
function pagesOffTree(
	files: readonly FileEntry[],
	tree: TTreeNode[],
	query: string,
	title: (path: string) => string
): { path: string; title: string; folder: string }[] {
	if (query.trim() === '') {
		return [];
	}
	const listed = new Set(destinations(tree).map((d) => d.node.path));
	const found: { path: string; title: string; folder: string }[] = [];
	for (const file of files) {
		if (file.kind !== 'page' || file.isHidden || file.templateOf != null || listed.has(file.path)) {
			continue;
		}
		const shown = title(file.path);
		if (rankMatch(shown, query) == null) {
			continue;
		}
		found.push({ path: file.path, title: shown, folder: file.companion ?? file.path });
		if (found.length === ROW_LIMIT) {
			break;
		}
	}
	return found;
}

// Rows listed at most as typing finds them, more than a person reads before typing on
const ROW_LIMIT = 50;
