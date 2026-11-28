import { useFeatureState } from 'feature-react/state';
import { FolderPlus } from 'lucide-react';
import React from 'react';
import { Dialog, DialogContent, SearchList, type TSearchListItem } from '@/components';
import {
	JOURNAL_FOLDER,
	PageIcon,
	pageTitle,
	parentPath,
	tryOrTell,
	useWorkspace,
	type TTreeNode
} from '../workspace';

/**
 * Asked for by Today or ⌘J while kioku.yaml names no daily journal: picks the database or folder that holds one
 * page per day, or a new Journal folder, writes it as `journal: daily:` and opens today's page
 */
export const JournalSetupDialog: React.FC = () => {
	const workspace = useWorkspace();
	const isOpen = useFeatureState(workspace.$isJournalSetupOpen);
	return (
		<Dialog open={isOpen} onOpenChange={(open) => workspace.$isJournalSetupOpen.set(open)}>
			<DialogContent
				size="palette"
				aria-label="Set up a daily journal"
				// Today's page takes the caret, so closing gives the focus back to nothing
				finalFocus={false}
				className="h-[min(420px,60vh)]"
			>
				{isOpen ? <JournalList /> : null}
			</DialogContent>
		</Dialog>
	);
};

const JournalList: React.FC = () => {
	const workspace = useWorkspace();
	const tree = useFeatureState(workspace.$tree);
	const [query, setQuery] = React.useState('');
	const hasJournalFolder = workspace.exists(JOURNAL_FOLDER);
	const items: TSearchListItem<string>[] = [
		...(hasJournalFolder
			? []
			: [
					{
						value: JOURNAL_FOLDER,
						label: `New folder “${JOURNAL_FOLDER}”`,
						content: (
							<>
								<FolderPlus className="text-icon-muted" />
								New folder “{JOURNAL_FOLDER}”
							</>
						)
					}
				]),
		...candidates(tree).map((node) => ({
			value: node.path,
			label: node.title,
			content: (
				<>
					<PageIcon path={node.path} kind={node.kind} />
					<span className="truncate">{node.title}</span>
					{parentPath(node.path) !== '' ? (
						<span className="text-muted-foreground-2 truncate text-xs">
							{parentPath(node.path).split('/').slice(-2).map(pageTitle).join(' / ')}
						</span>
					) : null}
				</>
			)
		}))
	];

	const pick = (folder: string): void => {
		workspace.$isJournalSetupOpen.set(false);
		void tryOrTell("Couldn't set up the journal", async () => {
			await workspace.setJournal('daily', folder);
			await workspace.openToday();
		});
	};

	return (
		<SearchList
			items={items}
			query={query}
			onQueryChange={setQuery}
			onSelect={pick}
			placeholder="Where should Today keep a page per day?"
			emptyText="No databases or folders match"
			className="h-full"
		/>
	);
};

/** Databases, then plain folders, that can hold a page per day */
function candidates(nodes: TTreeNode[]): TTreeNode[] {
	const all = (list: TTreeNode[]): TTreeNode[] =>
		list.flatMap((node) => [node, ...all(node.children)]);
	const flat = all(nodes);
	return [
		...flat.filter((node) => node.kind === 'database'),
		...flat.filter((node) => node.kind === 'folder')
	];
}
