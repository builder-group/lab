import { Popover as PopoverPrimitive } from '@base-ui/react/popover';
import { useFeatureState } from 'feature-react/state';
import React from 'react';
import {
	ArrowDownIcon,
	ArrowUpIcon,
	CheckIcon,
	ChevronRightIcon,
	CopyIcon,
	CornerUpRightIcon,
	FileCodeIcon,
	Input,
	PaletteIcon,
	Repeat2Icon,
	TrashIcon,
	type TIcon
} from '@/components';
import {
	OVERLAY_LABEL,
	OVERLAY_MOTION,
	OVERLAY_ROW,
	OVERLAY_SEPARATOR,
	OVERLAY_SURFACE,
	OVERLAY_TRAILING
} from '@/components/overlay';
import { cn, focusOnMount, keysLabel, relativeTime } from '@/lib';
import type { TBlockRange } from '../../ops/blocks';
import { LAST_COLOR_KEYS } from '../../ops/marks';
import { BlockIcon, blockIcon } from '../../spec/icons';
import type { TOptionValue } from '../../spec/options';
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
 * the block's own rows such as an image's Caption, its options such as Align, Turn into, Color, Copy as Markdown,
 * Duplicate, Move to, Move up and down, and Delete, with who last edited the blocks and their word count at its foot,
 * as Notion's. Typing filters
 * actions, Turn into and Color among them, Turn into's blocks and colors together; nothing is highlighted until an
 * arrow key or typing. Like Notion's it opens left of the handle, over the sidebar when it must. Where the window has
 * no room there, it opens below the blocks while it fits there whole, else above them when there is more room,
 * starting at the handle, so it never covers the blocks it acts on, the page's title or the top bar. Its footer
 * scrolls with the actions, so Delete at their end shows whenever the menu has room for it. Copy link to block ends
 * the block's own rows, see `BlockActions.actionsOf`.
 */
export const BlockMenu: React.FC<TBlockMenuProps> = (props) => {
	const { chrome } = props;
	const menu = useFeatureState(chrome.menu.$menu);
	return (
		<PopoverPrimitive.Root
			open={menu != null}
			onOpenChange={(open) => {
				if (!open) {
					chrome.menu.close();
				}
			}}
		>
			{menu != null ? <BlockMenuPopup chrome={chrome} menu={menu} /> : null}
		</PopoverPrimitive.Root>
	);
};

interface TBlockMenuProps {
	chrome: BlockChromeCx;
}

const BlockMenuPopup: React.FC<{ chrome: BlockChromeCx; menu: TBlockMenu }> = (props) => {
	const { chrome, menu } = props;
	const { range, anchor, query } = menu;
	// No row is highlighted until an arrow key, the pointer or typing picks one
	const [highlight, setHighlight] = React.useState<number | null>(null);
	// Turn into's or Color's submenu while it shows, with its highlighted row
	const [submenu, setSubmenu] = React.useState<{ kind: TSubmenu; index: number } | null>(null);
	// Move to swaps the actions for a page search
	const [isMoving, setIsMoving] = React.useState(menu.isMoving === true);
	const lastColor = useLastColorRow();
	const values = useOptionValues(chrome, range);

	// What the menu acts on, read once when it opens
	const [info] = React.useState(() => {
		const blocks = chrome.actions.describe(range);
		const first = blocks[0];
		return {
			label: blocks.length === 1 ? (first?.spec?.label ?? 'Block') : `${blocks.length} blocks`,
			current: blocks.length === 1 ? (first?.spec?.id ?? null) : null,
			targets: chrome.actions.turnIntoTargets(range),
			// The block's own rows, such as an image's Caption
			own: chrome.actions.actionsOf(range),
			// Its options, such as an image's Align, each a submenu of its choices or a switch
			options: chrome.actions.optionsOf(range),
			// `null` when none of the blocks takes a color, such as code
			color: chrome.actions.colorOf(range)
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
						isCurrent: isCurrentColor(row, info.color),
						run: () => run(() => chrome.actions.setColor(range, row.key, row.color))
					}))
				];
	// From a search, such as "turn", the query clears so the submenu shows beside its row
	const openSubmenu = (kind: TSubmenu): void => {
		if (query !== '') {
			chrome.menu.setQuery('');
			setHighlight(actions.findIndex((action) => action.submenu === kind));
		}
		setSubmenu({
			kind,
			index: Math.max(
				0,
				subRows(kind).findIndex((row) => row.isCurrent)
			)
		});
	};
	const actions: TAction[] = [
		...info.own.map((action) => ({
			id: `block-${action.id}`,
			label: action.label,
			icon: blockIcon(action.icon),
			shortcut: action.keys != null ? keysLabel(action.keys) : action.hint,
			run: () => run(() => chrome.actions.runAction(range, action.id))
		})),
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
	const needle = query.trim().toLowerCase();
	const rows: TAction[] =
		needle === ''
			? actions
			: [
					...actions.filter((a) => a.label.toLowerCase().includes(needle)),
					...info.targets
						.filter((spec) => spec.label.toLowerCase().includes(needle))
						.map((spec) => ({
							id: `turn-${spec.id}`,
							label: spec.label,
							detail: 'Turn into',
							icon: spec.icon,
							run: () => turnInto(spec)
						})),
					...(info.color != null ? COLOR_ROWS : [])
						.filter((row) => row.label.toLowerCase().includes(needle))
						.map((row) => ({
							id: `${row.key}-${row.color}`,
							label: row.label,
							detail: 'Color',
							icon: () => <ColorSwatch row={row} className="-mx-0.5" />,
							run: () => run(() => chrome.actions.setColor(range, row.key, row.color))
						}))
				];
	// Typing highlights the best match, as the / menu does
	const active =
		highlight == null
			? needle !== ''
				? 0
				: null
			: Math.min(highlight, Math.max(0, rows.length - 1));
	const openKind = needle === '' ? (submenu?.kind ?? null) : null;
	const sub = openKind != null ? subRows(openKind) : [];
	const subActive = Math.min(submenu?.index ?? 0, Math.max(0, sub.length - 1));
	// A submenu shows beside its row, wherever the actions are scrolled
	const listRef = React.useRef<HTMLDivElement>(null);
	const submenuRowsRef = React.useRef(new Map<TSubmenu, HTMLDivElement>());
	const [subTop, setSubTop] = React.useState<number | null>(null);
	React.useLayoutEffect(() => {
		const row = openKind != null ? submenuRowsRef.current.get(openKind) : undefined;
		setSubTop(row != null ? row.offsetTop - (listRef.current?.scrollTop ?? 0) - 4 : null);
	}, [openKind]);

	const onKeyDown = (event: React.KeyboardEvent): void => {
		const key = event.key;
		// The page search takes its own keys
		if (isMoving) {
			return;
		}
		if (openKind != null) {
			if (key === 'ArrowDown' || key === 'ArrowUp') {
				const step = key === 'ArrowDown' ? 1 : -1;
				setSubmenu({ kind: openKind, index: (subActive + step + sub.length) % sub.length });
			} else if (key === 'Enter') {
				sub[subActive]?.run();
			} else if (key === 'ArrowLeft' || key === 'Escape') {
				// Closes only the submenu, not the menu
				event.nativeEvent.stopImmediatePropagation();
				event.stopPropagation();
				setSubmenu(null);
			} else {
				return;
			}
			event.preventDefault();
			return;
		}
		const row = active != null ? rows[active] : undefined;
		if (key === 'ArrowDown' || key === 'ArrowUp') {
			const step = key === 'ArrowDown' ? 1 : -1;
			const from = active ?? (step === 1 ? -1 : 0);
			setHighlight((from + step + rows.length) % Math.max(1, rows.length));
		} else if ((key === 'Enter' && row != null) || (key === 'ArrowRight' && row?.submenu != null)) {
			row?.run();
		} else {
			return;
		}
		event.preventDefault();
	};

	return (
		<PopoverPrimitive.Portal>
			<PopoverPrimitive.Positioner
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
				className="z-(--z-overlay-content) outline-none"
			>
				<PopoverPrimitive.Popup
					data-block-chrome=""
					aria-label="Block actions"
					finalFocus={false}
					onKeyDown={onKeyDown}
					className={cn(
						OVERLAY_SURFACE,
						OVERLAY_MOTION,
						'relative flex max-h-(--available-height) w-(--w-menu) flex-col p-1'
					)}
				>
					{isMoving ? (
						<div className="-m-1 flex max-h-[min(var(--h-menu-blocks),var(--available-height))] flex-col">
							<chrome.host.PagePicker
								onPick={(path) => run(() => void chrome.actions.moveTo(range, path))}
							/>
						</div>
					) : (
						<>
							<Input
								ref={focusOnMount}
								value={query}
								onChange={(e) => {
									chrome.menu.setQuery(e.target.value);
									setHighlight(null);
									setSubmenu(null);
								}}
								placeholder="Search actions…"
								aria-label="Search actions"
								size="sm"
								className="mb-1"
							/>
							{/* Only the actions scroll when the content area is short, so Turn into's blocks can show beside them */}
							<div
								ref={listRef}
								role="listbox"
								aria-label="Block actions"
								className="-mx-1 min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain px-1"
							>
								{needle === '' ? <div className={OVERLAY_LABEL}>{info.label}</div> : null}
								{rows.map((row, index) => (
									<React.Fragment key={row.id}>
										{needle === '' && row.id === 'copy' && index > 0 ? (
											<div className={OVERLAY_SEPARATOR} />
										) : null}
										<div
											ref={(element) => {
												if (row.submenu != null && element != null) {
													submenuRowsRef.current.set(row.submenu, element);
												}
											}}
											role="option"
											aria-selected={index === active}
											aria-label={row.label}
											aria-haspopup={row.submenu != null ? 'listbox' : undefined}
											data-highlighted={index === active ? '' : undefined}
											onPointerMove={() => {
												setHighlight(index);
												if (row.submenu == null) {
													setSubmenu(null);
												} else if (submenu?.kind !== row.submenu) {
													openSubmenu(row.submenu);
												}
											}}
											onClick={row.run}
											data-intent={row.isDanger === true ? 'error' : undefined}
											className={OVERLAY_ROW}
										>
											<row.icon />
											<span className="min-w-0 flex-1 truncate">
												{row.label}
												{row.detail != null ? (
													<span className="text-faint"> · {row.detail}</span>
												) : null}
											</span>
											{row.submenu != null || row.shortcut != null || row.isOn === true ? (
												<span className={OVERLAY_TRAILING}>
													{row.shortcut}
													{row.submenu != null ? <ChevronRightIcon /> : null}
													{row.isOn === true ? <CheckIcon /> : null}
												</span>
											) : null}
										</div>
									</React.Fragment>
								))}
								{!rows.length ? (
									<p className="text-subtle px-2 py-1.5 text-sm">No actions</p>
								) : null}
								{needle === '' ? <BlockFooter chrome={chrome} range={range} /> : null}
							</div>
							{openKind != null && subTop != null ? (
								<Submenu
									label={
										openKind === 'turn'
											? 'Turn into'
											: openKind === 'color'
												? 'Color'
												: (optionOf(openKind)?.label ?? '')
									}
									top={subTop}
									rows={sub}
									highlight={subActive}
									onHighlight={(index) => setSubmenu({ kind: openKind, index })}
								/>
							) : null}
						</>
					)}
				</PopoverPrimitive.Popup>
			</PopoverPrimitive.Positioner>
		</PopoverPrimitive.Portal>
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
		<div
			role="note"
			aria-label="Last edited"
			className="border-base-content/8 text-subtle -mx-1 mt-1 border-t px-3 pt-2 pb-1.5 text-xs leading-[1.6]"
		>
			<div>Last edited</div>
			{/* Kept one line high while git answers, so the menu doesn't grow */}
			<div className="text-muted min-h-[1.6em] truncate">
				{edit != null
					? // The edit is on disk already; "unsaved" read as if it could be lost
						`${edit.who} · ${edit.isUnsaved ? 'not in a version yet' : relativeTime(edit.time * 1000)}`
					: null}
			</div>
			<div>
				{count.words === 1 ? '1 word' : `${count.words} words`},{' '}
				{count.characters === 1 ? '1 character' : `${count.characters} characters`}
			</div>
		</div>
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
	rows: TSubRow[];
	highlight: number;
	onHighlight: (index: number) => void;
}> = (props) => {
	const { label, top, rows, highlight, onHighlight } = props;
	const ref = React.useRef<HTMLDivElement>(null);
	// Beside its row, moved up as far as it needs to end 8px above the window's bottom, like Notion's; only what
	// still doesn't fit between the window's edges scrolls
	const [place, setPlace] = React.useState<{ top: number; maxHeight?: number }>({ top });
	React.useLayoutEffect(() => {
		const element = ref.current;
		if (element == null) {
			return;
		}
		const menuTop = (element.offsetParent ?? element).getBoundingClientRect().top;
		const bottom = window.innerHeight - 8;
		const shifted = Math.max(8 - menuTop, Math.min(top, bottom - element.scrollHeight - menuTop));
		setPlace({ top: shifted, maxHeight: bottom - menuTop - shifted });
	}, [top, rows.length]);
	return (
		<div
			ref={ref}
			role="listbox"
			aria-label={label}
			style={place}
			className={cn(OVERLAY_SURFACE, 'absolute left-full ml-2 w-(--w-menu-sm) overflow-y-auto p-1')}
		>
			{rows.map((row, index) => (
				<React.Fragment key={row.id}>
					{row.section != null ? <div className={OVERLAY_LABEL}>{row.section}</div> : null}
					<div
						role="option"
						aria-selected={row.isCurrent}
						aria-label={row.name ?? row.label}
						data-highlighted={index === highlight ? '' : undefined}
						onPointerMove={() => onHighlight(index)}
						onClick={row.run}
						className={cn(OVERLAY_ROW, 'pr-7')}
					>
						{row.icon}
						<span className="min-w-0 flex-1 truncate">{row.label}</span>
						{row.shortcut != null ? <span className={OVERLAY_TRAILING}>{row.shortcut}</span> : null}
						{row.isCurrent ? <CheckIcon className="text-base-content absolute right-2" /> : null}
					</div>
				</React.Fragment>
			))}
		</div>
	);
};

/** Turn into's blocks, Color's colors, or an option's choices */
type TSubmenu = 'turn' | 'color' | `option-${string}`;

function optionSubmenu(option: TBlockOption): TSubmenu {
	return `option-${option.key}`;
}

/** The values of the menu's block's options, `null` until read, since a fence's settings are read by the format */
function useOptionValues(
	chrome: BlockChromeCx,
	range: TBlockRange
): Record<string, TOptionValue> | null {
	const [values, setValues] = React.useState<Record<string, TOptionValue> | null>(null);
	React.useEffect(() => {
		let isCurrent = true;
		chrome.actions.optionValues(range).then(
			(next) => {
				if (isCurrent) {
					setValues(next);
				}
			},
			(error: unknown) => console.error(error)
		);
		return () => {
			isCurrent = false;
		};
	}, [chrome, range]);
	return values;
}

interface TSubRow {
	id: string;
	label: string;
	icon: React.ReactNode;
	/** A heading above the row, such as Color's "Background color" */
	section?: string;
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
	run: () => void;
	shortcut?: string;
	detail?: string;
	submenu?: TSubmenu;
	/** A switch that is on, shown with a check */
	isOn?: boolean;
	isDanger?: boolean;
}
