import React from 'react';
import { EmptyState } from '../display/EmptyState';
import type { TIcon } from '../display/icons';
import { SwitchMark } from '../input/Switch';
import { useAnchorPressCloses } from '../internal/anchor-press';
import { cn, foldText, rankMatch } from '../lib';
import { useLibrary } from '../provider/LibraryProvider';
import { ListRow, useListNavigation } from './List';
import { MenuShortcut, MenuTrailing } from './Menu';
import { MenuSearch } from './MenuSearch';
import { Popover, PopoverContent, PopoverSeparator } from './Popover';

/**
 * One menu of actions for every gesture that opens one, Notion's: a "Search actions…" field first, then the actions in
 * groups with a rule between them while nothing is typed, and the matches alone once something is, the first
 * highlighted. ↑ and ↓ move the highlight and Enter runs it; nothing is highlighted until typing or a key, as in
 * Notion. An action with `checked` is a switch, which keeps the menu open as it flips. It is the body of a popup:
 * a page's ⋯ puts it in its popover, and `PointerActionMenu` at a point, as a row's ⋮⋮ and right-click do.
 * `children` is the menu's foot, shown while nothing is typed.
 */
export const ActionMenu: React.FC<TActionMenuProps> = (props) => {
	const { label, groups, onClose, children } = props;
	const { labels } = useLibrary();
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
	const listRef = React.useRef<HTMLDivElement>(null);
	const navigation = useListNavigation({
		listRef,
		count: shown.length,
		resetKey: needle,
		initial: needle === '' ? -1 : 0,
		isDisabled: (i) => shown[i]?.isDisabled === true
	});
	const active = navigation.active;

	const choose = (action: TAction | undefined): void => {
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
				placeholder={labels.searchActionsPlaceholder}
				aria-label={labels.searchActions}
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
				aria-label={label}
				data-menu-list=""
				className="-mx-1 min-h-0 overflow-y-auto px-1"
			>
				{shownGroups.map((group, g) => (
					<React.Fragment key={group[0]?.id}>
						{g > 0 ? <PopoverSeparator /> : null}
						{group.map((action) => {
							const i = index++;
							const Icon = action.icon;
							return (
								<ListRow
									key={action.id}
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
									{action.checked != null ? (
										<MenuTrailing>
											<SwitchMark isOn={action.checked} />
										</MenuTrailing>
									) : null}
								</ListRow>
							);
						})}
					</React.Fragment>
				))}
				{!shown.length ? <EmptyState variant="list" title={labels.noActions} /> : null}
			</div>
			{needle === '' ? children : null}
		</>
	);
};

export interface TActionMenuProps {
	/** Names the list of actions, such as "Page actions" */
	label: string;
	/** The actions in groups, a rule between two groups */
	groups: TAction[][];
	/** Closes the popup it is in, after an action that isn't a switch */
	onClose: () => void;
	/** The menu's foot, such as who edited a page last */
	children?: React.ReactNode;
}

/** An action of an `ActionMenu` */
export interface TAction {
	id: string;
	label: string;
	icon: TIcon;
	run: () => void;
	/** A key or click that does the same, shown at the row's end as Notion's menus do */
	shortcut?: string;
	/** A switch's state; flipping it keeps the menu open, as Notion's Full width and Lock page do */
	checked?: boolean;
	isDisabled?: boolean;
	isDanger?: boolean;
}

/**
 * An `ActionMenu` at a point, such as where a row was right-clicked or under the ⋮⋮ that was clicked. Open while `at`
 * is set; `onClose` clears it. `at.owner`, the item it belongs to, is marked with `data-context-open` while it is
 * open, which draws macOS's accent ring inside it, as `PointerMenu` does.
 */
export const PointerActionMenu: React.FC<TPointerActionMenuProps> = (props) => {
	const { at, onClose, className, ...menu } = props;
	const anchor = React.useMemo(
		() => (at == null ? null : { getBoundingClientRect: () => new DOMRect(at.x, at.y, 0, 0) }),
		[at]
	);
	const owner = at?.owner ?? null;
	const popupRef = React.useRef<HTMLDivElement | null>(null);
	// The owner outlives `at`, which clears as the press on it closes the menu, so that press's click still finds it
	const ownerRef = React.useRef<Element | null>(null);
	React.useLayoutEffect(() => {
		if (owner != null) {
			ownerRef.current = owner;
		}
	}, [owner]);
	React.useEffect(() => {
		if (owner == null) {
			return;
		}
		owner.setAttribute('data-context-open', '');
		return () => owner.removeAttribute('data-context-open');
	}, [owner]);
	return (
		<Popover open={at != null} onOpenChange={(isOpen) => !isOpen && onClose()}>
			<OwnerPressCloses owner={ownerRef} popup={popupRef} />
			<PopoverContent
				ref={popupRef}
				anchor={anchor}
				sideOffset={2}
				aria-label={menu.label}
				className={cn('flex flex-col overflow-hidden p-(--menu-inset)', className)}
			>
				{at != null ? <ActionMenu {...menu} onClose={onClose} /> : null}
			</PopoverContent>
		</Popover>
	);
};

/** The item a pointer menu belongs to is its trigger, so a press on it closes the menu, as `PointerMenu`'s */
const OwnerPressCloses: React.FC<{
	owner: React.RefObject<Element | null>;
	popup: React.RefObject<HTMLElement | null>;
}> = (props) => {
	useAnchorPressCloses(props.owner, props.popup);
	return null;
};

export type TPointerActionMenuProps = Omit<TActionMenuProps, 'onClose'> & {
	/** Where it opens, and the item it belongs to; `null` while closed */
	at: { x: number; y: number; owner?: Element | null } | null;
	onClose: () => void;
	/** Its width, such as `w-(--w-menu)` */
	className?: string;
};
