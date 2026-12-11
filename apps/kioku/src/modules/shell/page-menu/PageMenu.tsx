import { useCompute, useFeatureState } from 'feature-react/state';
import React from 'react';
import {
	ActionMenu,
	EllipsisIcon,
	IconButton,
	MenuFoot,
	Popover,
	PopoverContent,
	PopoverSeparator,
	PopoverTrigger
} from '@/components';
import { capitalize, fullTime } from '@/lib';
import {
	$markdownPlaces,
	editAuthor,
	markdownPlace,
	toggleMarkdownMode,
	useLastEdit
} from '../../page';
import { nodeOf, useTabPage, useWorkspace } from '../../workspace';
import type { ShellCx } from '../ShellCx';
import { pageActions } from './page-actions';

/**
 * The page's or database's actions behind "…", like Notion's: a "Search actions…" field over the actions every page
 * menu shares (`pageActions`), and "Last edited" at its foot. Typing narrows the actions with the first highlighted;
 * ↑ and ↓ move the highlight and Enter runs it.
 */
export const PageMenu: React.FC<{ path: string; shell: ShellCx; isPeek?: boolean }> = (props) => {
	const { path, shell, isPeek = false } = props;
	const workspace = useWorkspace();
	// Markdown mode is the page's in the tab in front; the peek's page always shows as a page
	const tab = useFeatureState(workspace.tabs.$current);
	const place = isPeek ? null : markdownPlace(tab.id, workspace.paths.pageKey(path));
	const isMarkdownMode = useCompute(
		$markdownPlaces,
		(places) => place != null && places.has(place),
		[place]
	);
	// The open page, whose settings it reads from its file; absent for a database
	const page = useTabPage(path, isPeek);
	const settings = useFeatureState(page?.$settings);
	const [isOpen, setIsOpen] = React.useState(false);

	const groups = pageActions({
		workspace,
		shell,
		path,
		place: isPeek ? 'peek' : 'page',
		kind: nodeOf(workspace, path).kind,
		isFavorite: false,
		page: page ?? null,
		settings: settings ?? null,
		isMarkdownMode,
		toggleMarkdownMode: place != null ? () => toggleMarkdownMode(place) : undefined
	});

	return (
		<Popover
			// Like Notion's, the page under the open menu doesn't scroll away from it
			modal
			open={isOpen}
			opener="trigger"
			onOpenChange={setIsOpen}
		>
			<PopoverTrigger
				render={
					<IconButton label="Page actions">
						<EllipsisIcon />
					</IconButton>
				}
			/>
			<PopoverContent
				align="end"
				aria-label="Page actions"
				className="flex w-(--w-menu) flex-col overflow-hidden p-(--menu-inset)"
			>
				{isOpen ? (
					<ActionMenu label="Page actions" groups={groups} onClose={() => setIsOpen(false)}>
						<LastEditedFooter path={path} />
					</ActionMenu>
				) : null}
			</PopoverContent>
		</Popover>
	);
};

/** Notion's foot of a page's menus, the page menu's and its sidebar row's: who edited the page last, and when in full */
export const LastEditedFooter: React.FC<{ path: string }> = (props) => {
	const { path } = props;
	const workspace = useWorkspace();
	const edit = useLastEdit(path);
	if (edit == null) {
		return null;
	}
	const by = capitalize(editAuthor(edit, workspace.info.user));
	const at = fullTime(edit.time * 1000);
	return (
		<>
			<PopoverSeparator />
			{/* The menu's foot, its two lines one under the other as Notion's */}
			<MenuFoot
				role="note"
				aria-label="Last edited"
				className="shrink-0 flex-col items-stretch gap-0 py-1"
			>
				<span aria-hidden>Last edited</span>
				<span>
					{by} · {at}
				</span>
			</MenuFoot>
		</>
	);
};
