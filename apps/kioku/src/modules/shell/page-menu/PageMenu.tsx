import { useCompute, useFeatureState } from 'feature-react/state';
import React from 'react';
import {
	EllipsisIcon,
	EmptyState,
	IconButton,
	ListRow,
	MenuFoot,
	MenuSearch,
	MenuShortcut,
	MenuTrailing,
	Popover,
	PopoverContent,
	PopoverSeparator,
	PopoverTrigger,
	SwitchMark,
	useListNavigation
} from '@/components';
import { capitalize, foldText, fullTime, rankMatch } from '@/lib';
import {
	$markdownPlaces,
	editAuthor,
	markdownPlace,
	toggleMarkdownMode,
	useLastEdit
} from '../../page';
import { nodeOf, useTabPage, useWorkspace } from '../../workspace';
import type { ShellCx } from '../ShellCx';
import { pageActions, type TPageAction } from './page-actions';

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
			onOpenChange={setIsOpen}
		>
			<PopoverTrigger
				render={
					<IconButton label="Page actions" size="large">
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
					<ActionList groups={groups} onClose={() => setIsOpen(false)}>
						<LastEditedFooter path={path} />
					</ActionList>
				) : null}
			</PopoverContent>
		</Popover>
	);
};

/**
 * The search field over the actions, in groups with a rule between them while nothing is typed, and the matches alone
 * once something is. `children` is the foot, shown while nothing is typed.
 */
const ActionList: React.FC<{
	groups: TPageAction[][];
	onClose: () => void;
	children?: React.ReactNode;
}> = (props) => {
	const { groups, onClose, children } = props;
	const [query, setQuery] = React.useState('');
	const listId = React.useId();
	const needle = foldText(query.trim());
	const shownGroups =
		needle === ''
			? groups.filter((group) => group.length > 0)
			: [groups.flat().filter((action) => rankMatch(action.label, needle) != null)].filter(
					(group) => group.length > 0
				);
	const shown = shownGroups.flat();
	// Nothing is highlighted until typing or ↓, as in Notion; typing highlights the first match
	const listRef = React.useRef<HTMLDivElement>(null);
	const navigation = useListNavigation({
		listRef,
		count: shown.length,
		resetKey: needle,
		initial: needle === '' ? -1 : 0,
		isDisabled: (i) => shown[i]?.isDisabled === true
	});
	const active = navigation.active;

	const choose = (action: TPageAction | undefined): void => {
		if (action == null || action.isDisabled === true) {
			return;
		}
		if (action.checked == null) {
			onClose();
		}
		action.run();
	};

	const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>): void => {
		if (event.nativeEvent.isComposing) {
			return;
		}
		if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			event.preventDefault();
			navigation.move(event.key === 'ArrowDown' ? 1 : -1);
		} else if (event.key === 'Enter') {
			event.preventDefault();
			choose(shown[active]);
		}
	};

	let index = 0;
	return (
		<>
			<MenuSearch
				autoFocus
				value={query}
				placeholder="Search actions…"
				aria-label="Search actions"
				role="combobox"
				aria-expanded
				aria-controls={listId}
				aria-activedescendant={active === -1 ? undefined : `${listId}-${String(active)}`}
				onChange={(e) => setQuery(e.target.value)}
				onKeyDown={onKeyDown}
				className="mb-1 shrink-0"
			/>
			<div
				ref={listRef}
				id={listId}
				role="menu"
				aria-label="Page actions"
				data-menu-list=""
				className="-mx-1 min-h-0 overflow-y-auto px-1"
			>
				{shownGroups.map((group, g) => (
					<React.Fragment key={group[0]?.label}>
						{g > 0 ? <PopoverSeparator /> : null}
						{group.map((action) => {
							const i = index++;
							const Icon = action.icon;
							return (
								<ListRow
									key={action.label}
									id={`${listId}-${String(i)}`}
									role={action.checked == null ? 'menuitem' : 'menuitemcheckbox'}
									aria-checked={action.checked}
									isDisabled={action.isDisabled === true}
									intent={action.isDanger === true ? 'error' : 'neutral'}
									{...navigation.row(i, { isClearedOnLeave: true })}
									onClick={() => choose(action)}
									className="group/switch"
								>
									<Icon />
									{action.label}
									{action.shortcut != null ? <MenuShortcut>{action.shortcut}</MenuShortcut> : null}
									{action.checked != null ? <RowSwitch isOn={action.checked} /> : null}
								</ListRow>
							);
						})}
					</React.Fragment>
				))}
				{!shown.length ? <EmptyState variant="list" title="No actions" /> : null}
			</div>
			{needle === '' ? children : null}
		</>
	);
};

/** The switch at a row's end, as `MenuSwitchItem` draws it */
const RowSwitch: React.FC<{ isOn: boolean }> = (props) => {
	const { isOn } = props;
	return (
		<MenuTrailing>
			<SwitchMark isOn={isOn} />
		</MenuTrailing>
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
