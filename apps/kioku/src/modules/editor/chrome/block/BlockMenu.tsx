import { useFeatureState } from 'feature-react/state';
import React from 'react';
import {
	ArrowDownIcon,
	ArrowUpIcon,
	CopyIcon,
	CornerUpRightIcon,
	EmptyState,
	FileCodeIcon,
	LinkIcon,
	ListRow,
	ListSubmenu,
	MenuFoot,
	MenuSearch,
	MenuShortcut,
	MenuTrailing,
	PaletteIcon,
	Popover,
	PopoverContent,
	PopoverLabel,
	PopoverSeparator,
	Repeat2Icon,
	RowCheck,
	SubmenuTrailing,
	TrashIcon,
	useListNavigation,
	useSubmenuAim,
	type TActionPress,
	type TIcon,
	type TPopoverContentProps,
	type TSubmenuAim
} from '@/components';
import { counted, focusOnMount, keysLabel, relativeTime } from '@/lib';
import type { TBlockRange } from '../../ops/blocks';
import { LAST_COLOR_KEYS } from '../../ops/marks';
import type { TBlockPanel } from '../../spec/actions';
import { BlockIcon, blockIcon } from '../../spec/icons';
import type { TBlockOption } from '../../spec/types';
import type { TMenuEntry } from '../catalog';
import type { TBlockEdit } from '../chrome-host';
import {
	COLOR_ROWS,
	COLOR_SECTIONS,
	ColorSwatch,
	isCurrentColor,
	useLastColorRow
} from '../ColorSwatch';
import { BLOCK_MENU, fitsLeftOf, POPOVER_EDGE } from '../placement';
import type { BlockChromeCx } from './BlockChromeCx';
import { BLOCK_KEYS } from './BlockKeys';
import type { TBlockMenu } from './BlockMenuCx';

/**
 * The block menu, from a click or right-click on the handle, ⌘/ or a block toolbar's ⋯: a search over its actions,
 * the block's own rows such as an image's Caption, its options such as Align, then Notion's order: Turn into, Color,
 * Copy link to block, Duplicate, Move to and Delete, with Kioku's Copy as Markdown after Copy link and Move up and down
 * after Move to, and who last edited the blocks and their word count at its foot, as Notion's. Typing filters
 * actions, Turn into and Color among them, Turn into's blocks and colors together; nothing is highlighted until an
 * arrow key or typing. Like Notion's it opens left of the handle, over the sidebar when it must. Where the window has
 * no room there, it opens below the blocks while it fits there whole, else above them when there is more room,
 * starting at the handle, so it never covers the blocks it acts on, the page's title or the top bar. Its footer
 * scrolls with the actions, so Delete at their end shows whenever the menu has room for it.
 */
export const BlockMenu: React.FC<TBlockMenuProps> = (props) => {
	const { chrome } = props;
	const menu = useFeatureState(chrome.menu.$menu);
	// The menu shown, kept while it fades out as every popup does. A menu opened anew mounts its popup anew, and one
	// that changes while open, as its search does, keeps it.
	const [shown, setShown] = React.useState<TShownMenu | null>(null);
	if (menu != null && menu !== shown?.menu) {
		const key = shown?.isOpen === true ? shown.key : (shown?.key ?? 0) + 1;
		setShown({ menu, key, isOpen: true });
	} else if (menu == null && shown?.isOpen === true) {
		setShown({ ...shown, isOpen: false });
	}
	return (
		<Popover
			open={menu != null}
			opener={menu?.opener ?? null}
			onOpenChange={(open) => {
				if (!open) {
					chrome.menu.close();
				}
			}}
			onOpenChangeComplete={(open) => {
				if (!open) {
					setShown(null);
				}
			}}
		>
			{shown != null ? <BlockMenuPopup key={shown.key} chrome={chrome} menu={shown.menu} /> : null}
		</Popover>
	);
};

interface TShownMenu {
	menu: TBlockMenu;
	key: number;
	isOpen: boolean;
}

interface TBlockMenuProps {
	chrome: BlockChromeCx;
}

const BlockMenuPopup: React.FC<{ chrome: BlockChromeCx; menu: TBlockMenu }> = (props) => {
	const { chrome, menu } = props;
	const { range, anchor, query } = menu;
	// Turn into's, Color's, an option's or a block action's submenu while it shows, the one asked for first
	const [submenu, setSubmenu] = React.useState<TSubmenu | null>(
		menu.panel != null ? `panel-${menu.panel}` : null
	);
	// Whether the keys opened the shown submenu, so a block action's rows take the focus
	const [isByKeys, setIsByKeys] = React.useState(false);
	const aim = useSubmenuAim();
	// Move to swaps the actions for a page search
	const [isMoving, setIsMoving] = React.useState(menu.isMoving === true);
	const lastColor = useLastColorRow();
	const [values] = React.useState(() => chrome.actions.optionValues(range));

	// What the menu acts on, read once when it opens
	const [info] = React.useState(() => {
		const { label, entry } = chrome.actions.describe(range);
		return {
			label,
			current: entry?.id ?? null,
			targets: chrome.actions.turnIntoTargets(range),
			// The block's own rows, such as an image's Caption
			own: chrome.actions.actionsOf(range),
			// Its options, such as an image's Align, each a submenu of its choices or a switch
			options: chrome.actions.optionsOf(range),
			// `null` when none of the blocks takes a color, such as code
			color: chrome.actions.colorOf(range),
			canCopyLink: chrome.actions.canCopyLink(range),
			canTurnIntoDatabase: chrome.actions.canTurnIntoDatabase(range)
		};
	});
	// Left of the handle, or else below or above the blocks from the handle on, read once like the blocks' place
	const [placement] = React.useState(() => {
		const { blocks } = menu;
		// Left of the handle it may cover the sidebar, as Notion's does, so the blocks it acts on stay in view
		const wide = { ...menu.bounds, left: POPOVER_EDGE };
		const isLeft = fitsLeftOf(anchor, wide, BLOCK_MENU.width, BLOCK_MENU.gap);
		const bounds = isLeft ? wide : menu.bounds;
		const box = isLeft
			? anchor
			: new DOMRect(
					anchor.left,
					blocks.top,
					Math.max(blocks.right - anchor.left, 0),
					blocks.height
				);
		// Below the blocks while the whole menu fits there or there is no more room above, so Delete at its end shows
		const below = bounds.bottom - blocks.bottom;
		const above = blocks.top - bounds.top;
		const side: 'left' | 'bottom' | 'top' = isLeft
			? 'left'
			: below >= BLOCK_MENU.height || below >= above
				? 'bottom'
				: 'top';
		return {
			isLeft,
			side,
			anchor: { getBoundingClientRect: () => box as DOMRect },
			boundary: {
				x: bounds.left,
				y: bounds.top,
				width: bounds.right - bounds.left,
				height: bounds.bottom - bounds.top
			}
		};
	});

	const run = (action: () => void): void => {
		chrome.menu.close();
		action();
	};
	const turnInto = (spec: TMenuEntry): void => run(() => chrome.actions.turnInto(range, spec));
	const optionOf = (kind: TSubmenu): TBlockOption | undefined =>
		info.options.find((option) => optionSubmenu(option) === kind);
	const subRows = (kind: TSubmenu): TSubRow[] => {
		if (isPanel(kind)) {
			return [];
		}
		const option = optionOf(kind);
		return option?.type === 'choice'
			? option.choices.map((choice) => ({
					id: `${option.key}-${choice.value}`,
					label: choice.label,
					icon: choice.icon != null ? <BlockIcon name={choice.icon} /> : null,
					isCurrent: values?.[option.key] === choice.value,
					run: () => run(() => chrome.actions.setOption(range, option, choice.value))
				}))
			: colorOrTurnRows(kind);
	};
	const colorOrTurnRows = (kind: TSubmenu): TSubRow[] =>
		kind === 'turn'
			? info.targets.map((spec) => ({
					id: spec.id,
					label: spec.label,
					icon: <spec.icon />,
					isCurrent: spec.id === info.current,
					run: () => turnInto(spec)
				}))
			: [
					...(lastColor != null
						? [
								{
									id: 'last-color',
									label: lastColor.label,
									name: `Last used: ${lastColor.label}`,
									icon: <ColorSwatch row={lastColor} />,
									section: 'Last used',
									group: 'Last used',
									shortcut: keysLabel(LAST_COLOR_KEYS),
									isCurrent: false,
									run: () =>
										run(() => chrome.actions.setColor(range, lastColor.key, lastColor.color))
								}
							]
						: []),
					...COLOR_ROWS.map((row, index) => ({
						id: `${row.key}-${row.color}`,
						label: row.label,
						icon: <ColorSwatch row={row} />,
						section: COLOR_ROWS[index - 1]?.key !== row.key ? COLOR_SECTIONS[row.key] : undefined,
						group: COLOR_SECTIONS[row.key],
						isCurrent: isCurrentColor(row, info.color),
						run: () => run(() => chrome.actions.setColor(range, row.key, row.color))
					}))
				];
	// From a search, such as "turn", the query clears so the submenu shows beside its row
	const openSubmenu = (kind: TSubmenu, byKeys = false): void => {
		setIsByKeys(byKeys);
		if (query !== '') {
			chrome.menu.setQuery('');
			navigation.setActive(
				actions.findIndex((action) => action.submenu === kind),
				''
			);
		}
		// It opens on what the block is now
		subNavigation.clear();
		setSubmenu(kind);
	};
	const actions: TAction[] = [
		...info.own.map((action): TAction => {
			if (action.panel === true) {
				const kind: TSubmenu = `panel-${action.id}`;
				return {
					id: `block-${action.id}`,
					label: action.label,
					icon: blockIcon(action.icon),
					submenu: kind,
					run: (press) => openSubmenu(kind, isKeyPress(press))
				};
			}
			return {
				id: `block-${action.id}`,
				label: action.label,
				icon: blockIcon(action.icon),
				shortcut: action.keys != null ? keysLabel(action.keys) : action.hint,
				run: (press) => run(() => chrome.actions.runAction(range, action.id, press))
			};
		}),
		...info.options.map((option): TAction => {
			if (option.type === 'boolean') {
				const isOn = values?.[option.key] === true;
				return {
					id: `option-${option.key}`,
					label: option.label,
					icon: blockIcon(option.icon),
					isOn,
					run: () => run(() => chrome.actions.setOption(range, option, !isOn))
				};
			}
			const submenu = optionSubmenu(option);
			return {
				id: `option-${option.key}`,
				label: option.label,
				icon: blockIcon(option.icon),
				submenu,
				run: () => openSubmenu(submenu)
			};
		}),
		...(info.canTurnIntoDatabase
			? [
					{
						id: 'turn-database',
						label: 'Turn into database',
						icon: Repeat2Icon,
						run: () => run(() => void chrome.actions.turnIntoDatabase(range))
					}
				]
			: []),
		...(info.targets.length > 0
			? [
					{
						id: 'turn',
						label: 'Turn into',
						icon: Repeat2Icon,
						submenu: 'turn' as const,
						run: () => openSubmenu('turn')
					}
				]
			: []),
		...(info.color != null
			? [
					{
						id: 'color',
						label: 'Color',
						icon: PaletteIcon,
						submenu: 'color' as const,
						run: () => openSubmenu('color')
					}
				]
			: []),
		...(info.canCopyLink
			? [
					{
						id: 'copy-link',
						label: 'Copy link to block',
						icon: LinkIcon,
						run: () => run(() => void chrome.actions.copyLink(range))
					}
				]
			: []),
		{
			id: 'copy',
			label: 'Copy as Markdown',
			icon: FileCodeIcon,
			run: () => run(() => chrome.actions.copyAsMarkdown(range))
		},
		{
			id: 'duplicate',
			label: 'Duplicate',
			icon: CopyIcon,
			shortcut: keysLabel(BLOCK_KEYS.duplicate.keys),
			run: () => run(() => chrome.actions.duplicate(range))
		},
		{
			id: 'move',
			label: 'Move to…',
			icon: CornerUpRightIcon,
			shortcut: keysLabel(BLOCK_KEYS.moveTo.keys),
			run: () => setIsMoving(true)
		},
		{
			id: 'up',
			label: 'Move up',
			icon: ArrowUpIcon,
			shortcut: keysLabel(BLOCK_KEYS.up.keys),
			run: () => run(() => chrome.actions.shift(range, -1))
		},
		{
			id: 'down',
			label: 'Move down',
			icon: ArrowDownIcon,
			shortcut: keysLabel(BLOCK_KEYS.down.keys),
			run: () => run(() => chrome.actions.shift(range, 1))
		},
		{
			id: 'delete',
			label: 'Delete',
			icon: TrashIcon,
			shortcut: 'Del',
			isDanger: true,
			run: () => run(() => chrome.actions.remove(range))
		}
	];
	// As Notion's, a line parts the block's kind and look from what is done with it, Copy link to block first
	const separatedAt = info.canCopyLink ? 'copy-link' : 'copy';
	const needle = query.trim().toLowerCase();
	// As Notion's, a query in Color's name, such as "co", shows its every color under its sections, and one in a
	// section's name, such as "background", that section; otherwise the colors whose name has it
	const isColorNamed = 'color'.includes(needle);
	const colorRows: TAction[] =
		info.color == null || needle === ''
			? []
			: colorOrTurnRows('color')
					.filter(
						(row) =>
							isColorNamed ||
							row.label.toLowerCase().includes(needle) ||
							(row.group ?? '').toLowerCase().includes(needle)
					)
					.map((row) => ({
						id: row.id,
						label: row.label,
						section: row.group,
						icon: () => row.icon,
						shortcut: row.shortcut,
						run: row.run
					}));
	const rows: TAction[] =
		needle === ''
			? actions
			: [
					...actions.filter(
						(a) =>
							a.label.toLowerCase().includes(needle) && !(a.submenu === 'color' && isColorNamed)
					),
					...info.targets
						.filter((spec) => spec.label.toLowerCase().includes(needle))
						.map((spec) => ({
							id: `turn-${spec.id}`,
							label: spec.label,
							detail: 'Turn into',
							icon: spec.icon,
							run: () => turnInto(spec)
						})),
					...colorRows
				];
	// No row is highlighted until an arrow key, the pointer or typing picks one; typing highlights the best match, as
	// the / menu does
	const listRef = React.useRef<HTMLDivElement>(null);
	const navigation = useListNavigation({
		listRef,
		count: rows.length,
		resetKey: needle,
		initial: needle !== '' ? 0 : -1
	});
	const active = navigation.active;
	const openKind = needle === '' ? submenu : null;
	const sub = openKind != null ? subRows(openKind) : [];
	const subNavigation = useListNavigation({
		count: sub.length,
		resetKey: openKind,
		initial: Math.max(
			0,
			sub.findIndex((row) => row.isCurrent)
		)
	});
	// A submenu shows beside its row, wherever the actions are scrolled
	const submenuRowsRef = React.useRef(new Map<TSubmenu, HTMLDivElement>());
	const [subTop, setSubTop] = React.useState<number | null>(null);
	// Measured when the submenu changes, and once its row is there, as for a menu that opens on a submenu, whose rows
	// mount after its first render
	const [rowsMounted, setRowsMounted] = React.useState(0);
	React.useLayoutEffect(() => {
		const row = openKind != null ? submenuRowsRef.current.get(openKind) : undefined;
		setSubTop(row != null ? row.offsetTop - (listRef.current?.scrollTop ?? 0) - 4 : null);
	}, [openKind, rowsMounted]);

	const onKeyDown: TPopoverContentProps['onKeyDown'] = (event) => {
		const key = event.key;
		// The page search takes its own keys
		if (isMoving) {
			return;
		}
		if (openKind != null && isPanel(openKind)) {
			// The block's rows take the keys from here, and give them back with ← or Escape
			if (key === 'ArrowRight' || key === 'ArrowDown' || key === 'Enter') {
				listRef.current?.parentElement
					?.querySelector<HTMLElement>(
						'[data-block-panel] :is(button, input):not([disabled], [data-slot=help-tip])'
					)
					?.focus();
			} else if (key === 'ArrowLeft' || key === 'Escape') {
				event.preventBaseUIHandler();
				event.nativeEvent.stopImmediatePropagation();
				event.stopPropagation();
				setSubmenu(null);
			} else {
				return;
			}
			event.preventDefault();
			return;
		}
		if (openKind != null) {
			if (key === 'ArrowDown' || key === 'ArrowUp') {
				subNavigation.move(key === 'ArrowDown' ? 1 : -1);
			} else if (key === 'Enter') {
				sub[subNavigation.active]?.run();
			} else if (key === 'ArrowLeft' || key === 'Escape') {
				// Closes only the submenu: not the menu, by the popover's own handler or the document's, nor what is under it
				event.preventBaseUIHandler();
				event.nativeEvent.stopImmediatePropagation();
				event.stopPropagation();
				setSubmenu(null);
			} else {
				return;
			}
			event.preventDefault();
			return;
		}
		const row = rows[active];
		if (key === 'ArrowDown' || key === 'ArrowUp') {
			navigation.move(key === 'ArrowDown' ? 1 : -1);
		} else if ((key === 'Enter' && row != null) || (key === 'ArrowRight' && row?.submenu != null)) {
			row?.run(event);
		} else {
			return;
		}
		event.preventDefault();
	};

	return (
		<PopoverContent
			anchor={placement.anchor}
			side={placement.side}
			align="start"
			sideOffset={BLOCK_MENU.gap}
			collisionBoundary={placement.boundary}
			collisionPadding={0}
			// Left of the handle it only slides along it; below the blocks it flips above them, never over them
			collisionAvoidance={
				placement.isLeft
					? { side: 'none', align: 'shift' }
					: { side: 'flip', align: 'shift', fallbackAxisSide: 'none' }
			}
			data-block-chrome=""
			aria-label="Block actions"
			finalFocus={false}
			onKeyDown={onKeyDown}
			// The submenu shows beside the menu, outside its edge
			className="relative flex max-h-(--available-height) w-(--w-menu) flex-col overflow-visible p-(--menu-inset)"
		>
			{isMoving ? (
				<div className="-m-1 flex max-h-[min(var(--h-menu-blocks),var(--available-height))] flex-col">
					<chrome.host.PagePicker
						onPick={(path) => run(() => void chrome.actions.moveTo(range, path))}
					/>
				</div>
			) : (
				<>
					<MenuSearch
						ref={focusOnMount}
						value={query}
						onChange={(e) => {
							chrome.menu.setQuery(e.target.value);
							setSubmenu(null);
						}}
						placeholder="Search actions…"
						aria-label="Search actions"
						className="mb-1"
					/>
					{/* Only the actions scroll when the content area is short, so Turn into's blocks can show beside them */}
					<div
						ref={listRef}
						role="listbox"
						aria-label="Block actions"
						className="-mx-1 min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain px-1"
					>
						{needle === '' ? <PopoverLabel>{info.label}</PopoverLabel> : null}
						{rows.map((row, index) => (
							<React.Fragment key={row.id}>
								{needle === '' && row.id === separatedAt && index > 0 ? <PopoverSeparator /> : null}
								{row.section != null && row.section !== rows[index - 1]?.section ? (
									<PopoverLabel>{row.section}</PopoverLabel>
								) : null}
								<ListRow
									ref={(element: HTMLDivElement | null) => {
										if (row.submenu != null && element != null) {
											submenuRowsRef.current.set(row.submenu, element);
											// The row of a submenu the menu opened on, there now to place it by
											if (row.submenu === openKind && subTop == null) {
												setRowsMounted((count) => count + 1);
											}
										}
									}}
									aria-selected={index === active}
									aria-label={row.label}
									aria-haspopup={row.submenu != null ? 'listbox' : undefined}
									{...navigation.row(index)}
									// Not while the pointer crosses the row on its way to the open submenu
									onPointerMove={() =>
										aim.settle(() => {
											navigation.setActive(index);
											if (row.submenu == null) {
												setSubmenu(null);
											} else if (submenu !== row.submenu) {
												openSubmenu(row.submenu);
											}
										})
									}
									onClick={(event) => row.run(event)}
									intent={row.isDanger === true ? 'error' : 'neutral'}
								>
									<row.icon />
									<span className="min-w-0 flex-1 truncate">
										{row.label}
										{row.detail != null ? (
											<span className="text-faint"> · {row.detail}</span>
										) : null}
									</span>
									{row.submenu != null ? (
										<SubmenuTrailing />
									) : row.shortcut != null ? (
										<MenuShortcut>{row.shortcut}</MenuShortcut>
									) : null}
									{row.isOn === true ? (
										<MenuTrailing>
											<RowCheck />
										</MenuTrailing>
									) : null}
								</ListRow>
							</React.Fragment>
						))}
						{!rows.length ? <EmptyState variant="list" title="No actions" /> : null}
						{needle === '' ? <BlockFooter chrome={chrome} range={range} /> : null}
					</div>
					{openKind != null && subTop != null && isPanel(openKind) ? (
						<PanelSubmenu
							label={info.own.find((action) => `panel-${action.id}` === openKind)?.label ?? ''}
							top={subTop}
							aim={aim}
							isByKeys={isByKeys}
							onShow={(panel) =>
								chrome.actions.showPanel(range, openKind.slice('panel-'.length), panel)
							}
							onClose={() => {
								setSubmenu(null);
								listRef.current?.parentElement?.querySelector<HTMLElement>('input')?.focus();
							}}
							onCloseMenu={() => chrome.menu.close()}
						/>
					) : openKind != null && subTop != null ? (
						<Submenu
							label={
								openKind === 'turn'
									? 'Turn into'
									: openKind === 'color'
										? 'Color'
										: (optionOf(openKind)?.label ?? '')
							}
							top={subTop}
							aim={aim}
							rows={sub}
							highlight={subNavigation.active}
							onHighlight={(index) => subNavigation.setActive(index)}
						/>
					) : null}
				</>
			)}
		</PopoverContent>
	);
};

/** Who last edited the blocks and when, from git, and how many words they have, small and muted like Notion's */
const BlockFooter: React.FC<{ chrome: BlockChromeCx; range: TBlockRange }> = (props) => {
	const { chrome, range } = props;
	const [edit, setEdit] = React.useState<TBlockEdit | null>(null);
	const [count] = React.useState(() => chrome.actions.count(range));

	React.useEffect(() => {
		let isCurrent = true;
		chrome.actions.lastEdit(range).then(
			(next) => {
				if (isCurrent) {
					setEdit(next);
				}
			},
			(error: unknown) => console.error(error)
		);
		return () => {
			isCurrent = false;
		};
	}, [chrome, range]);

	return (
		<>
			<PopoverSeparator />
			{/* The menu's foot, its lines one under another as Notion's */}
			<MenuFoot role="note" aria-label="Last edited" className="flex-col items-stretch gap-0 py-1">
				<div>Last edited</div>
				{/* Kept one line high while git answers, so the menu doesn't grow */}
				<div className="min-h-[1lh] truncate">
					{edit != null
						? // The edit is on disk already; "unsaved" read as if it could be lost
							`${edit.who} · ${edit.isUnsaved ? 'not in a version yet' : relativeTime(edit.time * 1000)}`
						: null}
				</div>
				<div>
					{counted(count.words, 'word', 'words')},{' '}
					{counted(count.characters, 'character', 'characters')}
				</div>
			</MenuFoot>
		</>
	);
};

/**
 * Turn into's blocks or Color's colors, beside the menu at the height of its row, with a check on what the block is
 * now. Color's long list scrolls.
 */
const Submenu: React.FC<{
	label: string;
	/** From the menu's top */
	top: number;
	aim: TSubmenuAim;
	rows: TSubRow[];
	highlight: number;
	onHighlight: (index: number) => void;
}> = (props) => {
	const { label, top, aim, rows, highlight, onHighlight } = props;
	return (
		<ListSubmenu label={label} top={top} aim={aim}>
			{rows.map((row, index) => (
				<React.Fragment key={row.id}>
					{row.section != null ? <PopoverLabel>{row.section}</PopoverLabel> : null}
					<ListRow
						aria-selected={row.isCurrent}
						aria-label={row.name ?? row.label}
						data-highlighted={index === highlight ? '' : undefined}
						onPointerMove={() => onHighlight(index)}
						onClick={row.run}
						isChecked={row.isCurrent}
						// Its check keeps the room at the end even on a row that isn't the current one
						className="pr-7"
					>
						{row.icon}
						<span className="min-w-0 flex-1 truncate">{row.label}</span>
						{row.shortcut != null ? <MenuShortcut>{row.shortcut}</MenuShortcut> : null}
					</ListRow>
				</React.Fragment>
			))}
		</ListSubmenu>
	);
};

/**
 * A block action's submenu, such as an app block's Settings ›: beside the menu at its row's height, as Turn into's, its
 * rows drawn by the block's part into it (`useBlockPanel`), which closes it back to the menu
 */
const PanelSubmenu: React.FC<{
	label: string;
	top: number;
	aim: TSubmenuAim;
	isByKeys: boolean;
	onShow: (panel: TBlockPanel | null) => void;
	onClose: () => void;
	onCloseMenu: () => void;
}> = (props) => {
	const { label, top, aim, isByKeys, onShow, onClose, onCloseMenu } = props;
	const showRef = React.useRef(onShow);
	const closeRef = React.useRef(onClose);
	const closeMenuRef = React.useRef(onCloseMenu);
	React.useEffect(() => {
		showRef.current = onShow;
		closeRef.current = onClose;
		closeMenuRef.current = onCloseMenu;
	});
	const [element, setElement] = React.useState<HTMLElement | null>(null);
	React.useEffect(() => {
		if (element == null) {
			return;
		}
		showRef.current({
			element,
			close: () => closeRef.current(),
			closeMenu: () => closeMenuRef.current(),
			isByKeys
		});
		return () => showRef.current(null);
		// Handed over once per submenu shown
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [element]);
	return (
		<ListSubmenu label={label} top={top} aim={aim} role="menu" className="w-(--w-menu)">
			<div ref={setElement} data-block-panel="" className="flex flex-col" />
		</ListSubmenu>
	);
};

/** Turn into's blocks, Color's colors, an option's choices, or a block action's rows */
type TSubmenu = 'turn' | 'color' | `option-${string}` | `panel-${string}`;

function isPanel(kind: TSubmenu): kind is `panel-${string}` {
	return kind.startsWith('panel-');
}

/** Whether a key ran a row rather than a click */
function isKeyPress(press: TActionPress): boolean {
	return press instanceof KeyboardEvent || (press as { type?: string }).type === 'keydown';
}

function optionSubmenu(option: TBlockOption): TSubmenu {
	return `option-${option.key}`;
}

interface TSubRow {
	id: string;
	label: string;
	icon: React.ReactNode;
	/** A heading above the row, such as Color's "Background color" */
	section?: string;
	/** The section the row is in, which a search finds it by */
	group?: string;
	/** Its accessible name when it differs from the label, as Last used's */
	name?: string;
	shortcut?: string;
	isCurrent: boolean;
	run: () => void;
}

interface TAction {
	id: string;
	label: string;
	icon: TIcon | React.FC;
	run: (press: TActionPress) => void;
	shortcut?: string;
	detail?: string;
	/** The heading it shows under in a search, such as Color's "Text color" */
	section?: string;
	submenu?: TSubmenu;
	/** A switch that is on, shown with a check */
	isOn?: boolean;
	isDanger?: boolean;
}
