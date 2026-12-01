import { useFeatureState } from 'feature-react/state';
import React from 'react';
import {
	EllipsisIcon,
	IconButton,
	Input,
	MenuShortcut,
	MenuTrailing,
	Popover,
	PopoverContent,
	PopoverTrigger,
	SwitchMark
} from '@/components';
import { OVERLAY_ROW, OVERLAY_SEPARATOR } from '@/components/overlay';
import { cn, foldText, fullTime, rankMatch, scrollIntoList } from '@/lib';
import { $isMarkdownMode, editAuthor, toggleMarkdownMode, useLastEdit } from '../../page';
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
	// Markdown mode is the tab's; the peek's page always shows as a page
	const isMarkdownMode = useFeatureState($isMarkdownMode) && !isPeek;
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
		toggleMarkdownMode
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
					<IconButton label="Page actions">
						<EllipsisIcon />
					</IconButton>
				}
			/>
			<PopoverContent
				align="end"
				aria-label="Page actions"
				className="flex w-(--w-menu) flex-col overflow-hidden p-1"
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
	// Nothing is highlighted until typing or ↓, as in Notion
	const [highlight, setHighlight] = React.useState(-1);
	const listRef = React.useRef<HTMLDivElement>(null);
	const listId = React.useId();
	const needle = foldText(query.trim());
	const shownGroups =
		needle === ''
			? groups.filter((group) => group.length > 0)
			: [groups.flat().filter((action) => rankMatch(action.label, needle) != null)].filter(
					(group) => group.length > 0
				);
	const shown = shownGroups.flat();
	const enabled = shown.flatMap((action, i) => (action.isDisabled === true ? [] : [i]));
	const active = enabled.includes(highlight) ? highlight : needle === '' ? -1 : (enabled[0] ?? -1);

	React.useEffect(() => {
		scrollIntoList(listRef.current, listRef.current?.querySelector('[data-highlighted]'));
	}, [active]);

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
		if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && enabled.length > 0) {
			event.preventDefault();
			const at = enabled.indexOf(active);
			const step = event.key === 'ArrowDown' ? 1 : -1;
			const next = at === -1 ? (step === 1 ? 0 : enabled.length - 1) : at + step;
			setHighlight(enabled[(next + enabled.length) % enabled.length] ?? -1);
		} else if (event.key === 'Enter') {
			event.preventDefault();
			choose(shown[active]);
		}
	};

	let index = 0;
	return (
		<>
			<Input
				size="sm"
				autoFocus
				value={query}
				placeholder="Search actions…"
				aria-label="Search actions"
				role="combobox"
				aria-expanded
				aria-controls={listId}
				aria-activedescendant={active === -1 ? undefined : `${listId}-${String(active)}`}
				onChange={(e) => {
					setQuery(e.target.value);
					setHighlight(-1);
				}}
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
						{g > 0 ? <div role="separator" className={OVERLAY_SEPARATOR} /> : null}
						{group.map((action) => {
							const i = index++;
							const Icon = action.icon;
							return (
								<div
									key={action.label}
									id={`${listId}-${String(i)}`}
									role={action.checked == null ? 'menuitem' : 'menuitemcheckbox'}
									aria-checked={action.checked}
									aria-disabled={action.isDisabled === true ? true : undefined}
									data-disabled={action.isDisabled === true ? '' : undefined}
									data-highlighted={i === active ? '' : undefined}
									data-intent={action.isDanger === true ? 'error' : undefined}
									onPointerMove={() => setHighlight(i)}
									onPointerLeave={() => setHighlight(-1)}
									// The field keeps focus, so typing goes on there
									onPointerDown={(e) => e.preventDefault()}
									onClick={() => choose(action)}
									className={cn(OVERLAY_ROW, 'group/switch')}
								>
									<Icon />
									{action.label}
									{action.shortcut != null ? <MenuShortcut>{action.shortcut}</MenuShortcut> : null}
									{action.checked != null ? <RowSwitch isOn={action.checked} /> : null}
								</div>
							);
						})}
					</React.Fragment>
				))}
				{!shown.length ? <div className="text-subtle px-2 py-1.5 text-sm">No actions</div> : null}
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

/** Notion's foot of the page menu: who edited the page last, and when in full */
const LastEditedFooter: React.FC<{ path: string }> = (props) => {
	const { path } = props;
	const workspace = useWorkspace();
	const { edit, isOutside } = useLastEdit(path);
	if (edit == null) {
		return null;
	}
	const by = isOutside ? 'Outside Kioku' : capitalize(editAuthor(edit, workspace.info.user));
	const at = fullTime(edit.time * 1000);
	return (
		<>
			<div role="separator" className={OVERLAY_SEPARATOR} />
			<div
				role="note"
				aria-label="Last edited"
				className="text-subtle flex shrink-0 flex-col gap-0.5 px-2 pt-1 pb-1.5 text-xs"
			>
				<span aria-hidden className="text-faint">
					Last edited
				</span>
				<span>
					{by} · {at}
				</span>
			</div>
		</>
	);
};

function capitalize(text: string): string {
	return text.charAt(0).toUpperCase() + text.slice(1);
}
