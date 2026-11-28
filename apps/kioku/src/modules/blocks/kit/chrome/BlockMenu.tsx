import { Popover as PopoverPrimitive } from '@base-ui/react/popover';
import { useFeatureState } from 'feature-react/state';
import {
	ArrowDown,
	ArrowUp,
	Check,
	ChevronRight,
	Copy,
	CornerUpRight,
	FileCode,
	Repeat2,
	Trash,
	type LucideIcon
} from 'lucide-react';
import React from 'react';
import { Input } from '@/components';
import {
	OVERLAY_LABEL,
	OVERLAY_MOTION,
	OVERLAY_ROW,
	OVERLAY_SEPARATOR,
	OVERLAY_SURFACE,
	OVERLAY_TRAILING
} from '@/components/overlay';
import { cn, relativeTime } from '@/lib';
import type { TBlockSpec } from '../../types';
import type { TBlockRange } from './block-ops';
import type { BlockChromeCx, TBlockMenu } from './BlockChromeCx';
import type { TBlockEdit } from './chrome-host';
import { BLOCK_MENU, fitsLeftOf } from './placement';

/**
 * The block menu, from a click or right-click on the handle or ⌘/: a search over its actions, Turn into, Copy as
 * Markdown, Duplicate, Move to, Move up and down, and Delete, with who last edited the blocks and their word count
 * at its foot, as Notion's. Typing filters actions and Turn into's blocks together; nothing is highlighted until an
 * arrow key or typing. Like Notion's it opens left of the handle. Where the content area has no room there, it
 * opens below the blocks, or above them when there is more room, starting at the handle, so it never covers the
 * blocks it acts on, the page's title, the sidebar or the top bar.
 *
 * Note: no Color, since Kioku's Markdown has no text or background colours, and no Copy link to block, since
 * blocks have no ids in the file.
 */
export const BlockMenu: React.FC<TBlockMenuProps> = (props) => {
	const { chrome } = props;
	const menu = useFeatureState(chrome.$menu);
	return (
		<PopoverPrimitive.Root
			open={menu != null}
			onOpenChange={(open) => {
				if (!open) {
					chrome.closeMenu();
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
	// The highlighted row of Turn into's submenu while it shows
	const [submenu, setSubmenu] = React.useState<number | null>(null);
	// Move to swaps the actions for a page search
	const [isMoving, setIsMoving] = React.useState(false);

	// What the menu acts on, read once when it opens
	const [info] = React.useState(() => {
		const blocks = chrome.describe(range);
		const first = blocks[0];
		return {
			label: blocks.length === 1 ? (first?.spec?.label ?? 'Block') : `${blocks.length} blocks`,
			current: blocks.length === 1 ? (first?.spec?.id ?? null) : null,
			targets: chrome.turnIntoTargets(range)
		};
	});
	// Left of the handle, or else below or above the blocks from the handle on, read once like the blocks' place
	const [placement] = React.useState(() => {
		const { blocks, bounds } = menu;
		const isLeft = fitsLeftOf(anchor, bounds, BLOCK_MENU.width, BLOCK_MENU.gap);
		const box = isLeft
			? anchor
			: new DOMRect(
					anchor.left,
					blocks.top,
					Math.max(blocks.right - anchor.left, 0),
					blocks.height
				);
		return {
			isLeft,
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
		chrome.closeMenu();
		action();
	};
	const actions: TAction[] = [
		...(info.targets.length > 0
			? [
					{
						id: 'turn',
						label: 'Turn into',
						icon: Repeat2,
						isSubmenu: true,
						run: () => setSubmenu(currentIndex(info))
					}
				]
			: []),
		{
			id: 'copy',
			label: 'Copy as Markdown',
			icon: FileCode,
			run: () => run(() => chrome.copyAsMarkdown(range))
		},
		{
			id: 'duplicate',
			label: 'Duplicate',
			icon: Copy,
			shortcut: '⌘D',
			run: () => run(() => chrome.duplicate(range))
		},
		{
			id: 'move',
			label: 'Move to…',
			icon: CornerUpRight,
			run: () => setIsMoving(true)
		},
		{
			id: 'up',
			label: 'Move up',
			icon: ArrowUp,
			shortcut: '⌘⇧↑',
			run: () => run(() => chrome.shift(range, -1))
		},
		{
			id: 'down',
			label: 'Move down',
			icon: ArrowDown,
			shortcut: '⌘⇧↓',
			run: () => run(() => chrome.shift(range, 1))
		},
		{
			id: 'delete',
			label: 'Delete',
			icon: Trash,
			shortcut: 'Del',
			isDanger: true,
			run: () => run(() => chrome.remove(range))
		}
	];
	const turnInto = (spec: TBlockSpec): void => run(() => chrome.turnInto(range, spec));
	const needle = query.trim().toLowerCase();
	const rows: TAction[] =
		needle === ''
			? actions
			: [
					...actions.filter((a) => !a.isSubmenu && a.label.toLowerCase().includes(needle)),
					...info.targets
						.filter((spec) => spec.label.toLowerCase().includes(needle))
						.map((spec) => ({
							id: `turn-${spec.id}`,
							label: spec.label,
							detail: 'Turn into',
							icon: spec.icon,
							run: () => turnInto(spec)
						}))
				];
	// Typing highlights the best match, as the / menu does
	const active =
		highlight == null
			? needle !== ''
				? 0
				: null
			: Math.min(highlight, Math.max(0, rows.length - 1));
	const isSubmenuOpen = submenu != null && needle === '';
	const subActive = Math.min(submenu ?? 0, Math.max(0, info.targets.length - 1));
	// Turn into's blocks show beside its row, wherever the actions are scrolled
	const listRef = React.useRef<HTMLDivElement>(null);
	const turnRef = React.useRef<HTMLDivElement>(null);
	const [subTop, setSubTop] = React.useState<number | null>(null);
	React.useLayoutEffect(() => {
		const row = turnRef.current;
		setSubTop(
			isSubmenuOpen && row != null ? row.offsetTop - (listRef.current?.scrollTop ?? 0) - 4 : null
		);
	}, [isSubmenuOpen]);

	const onKeyDown = (event: React.KeyboardEvent): void => {
		const key = event.key;
		// The page search takes its own keys
		if (isMoving) {
			return;
		}
		if (isSubmenuOpen) {
			if (key === 'ArrowDown' || key === 'ArrowUp') {
				const step = key === 'ArrowDown' ? 1 : -1;
				setSubmenu((subActive + step + info.targets.length) % info.targets.length);
			} else if (key === 'Enter') {
				const spec = info.targets[subActive];
				if (spec != null) {
					turnInto(spec);
				}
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
		} else if (
			(key === 'Enter' && row != null) ||
			(key === 'ArrowRight' && row?.isSubmenu === true)
		) {
			if (row?.isSubmenu === true) {
				const current = info.targets.findIndex((spec) => spec.id === info.current);
				setSubmenu(Math.max(0, current));
			} else {
				row?.run();
			}
		} else {
			return;
		}
		event.preventDefault();
	};

	return (
		<PopoverPrimitive.Portal>
			<PopoverPrimitive.Positioner
				anchor={placement.anchor}
				side={placement.isLeft ? 'left' : 'bottom'}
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
						'relative flex max-h-(--available-height) w-[260px] flex-col p-1'
					)}
				>
					{isMoving ? (
						<div className="-m-1 flex max-h-[min(320px,var(--available-height))] flex-col">
							<chrome.host.PagePicker
								onPick={(path) => run(() => void chrome.moveTo(range, path))}
							/>
						</div>
					) : (
						<>
							<Input
								autoFocus
								value={query}
								onChange={(e) => {
									chrome.setMenuQuery(e.target.value);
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
											ref={row.isSubmenu === true ? turnRef : undefined}
											role="option"
											aria-selected={index === active}
											aria-label={row.label}
											aria-haspopup={row.isSubmenu === true ? 'listbox' : undefined}
											data-highlighted={index === active ? '' : undefined}
											onPointerMove={() => {
												setHighlight(index);
												if (row.isSubmenu !== true) {
													setSubmenu(null);
												} else if (submenu == null) {
													setSubmenu(currentIndex(info));
												}
											}}
											onClick={row.run}
											data-intent={row.isDanger === true ? 'danger' : undefined}
											className={OVERLAY_ROW}
										>
											<row.icon />
											<span className="min-w-0 flex-1 truncate">
												{row.label}
												{row.detail != null ? (
													<span className="text-muted-foreground-3"> · {row.detail}</span>
												) : null}
											</span>
											{row.isSubmenu === true || row.shortcut != null ? (
												<span className={OVERLAY_TRAILING}>
													{row.shortcut}
													{row.isSubmenu === true ? <ChevronRight /> : null}
												</span>
											) : null}
										</div>
									</React.Fragment>
								))}
								{!rows.length ? (
									<p className="text-muted-foreground-2 px-2 py-1.5 text-sm">No actions</p>
								) : null}
							</div>
							{needle === '' ? <BlockFooter chrome={chrome} range={range} /> : null}
							{isSubmenuOpen && subTop != null ? (
								<TurnIntoMenu
									top={subTop}
									targets={info.targets}
									current={info.current}
									highlight={subActive}
									onHighlight={setSubmenu}
									onPick={turnInto}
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
	const [count] = React.useState(() => chrome.count(range));

	React.useEffect(() => {
		let isCurrent = true;
		chrome.lastEdit(range).then(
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
			className="border-border-1 text-muted-foreground-2 -mx-1 mt-1 border-t px-3 pt-2 pb-1.5 text-xs leading-[1.6]"
		>
			<div>Last edited</div>
			{/* Kept one line high while git answers, so the menu doesn't grow */}
			<div className="text-muted-foreground-1 min-h-[1.6em] truncate">
				{edit != null
					? `${edit.who} · ${edit.isUnsaved ? 'unsaved' : relativeTime(edit.time * 1000)}`
					: null}
			</div>
			<div>
				{count.words === 1 ? '1 word' : `${count.words} words`},{' '}
				{count.characters === 1 ? '1 character' : `${count.characters} characters`}
			</div>
		</div>
	);
};

/** Turn into's blocks, beside the menu at the height of its row, with a check on the block's own kind */
const TurnIntoMenu: React.FC<{
	/** From the menu's top */
	top: number;
	targets: TBlockSpec[];
	current: string | null;
	highlight: number;
	onHighlight: (index: number) => void;
	onPick: (spec: TBlockSpec) => void;
}> = (props) => {
	const { top, targets, current, highlight, onHighlight, onPick } = props;
	return (
		<div
			role="listbox"
			aria-label="Turn into"
			style={{ top }}
			className={cn(OVERLAY_SURFACE, 'absolute left-full ml-2 w-56 p-1')}
		>
			{targets.map((spec, index) => (
				<div
					key={spec.id}
					role="option"
					aria-selected={spec.id === current}
					aria-label={spec.label}
					data-highlighted={index === highlight ? '' : undefined}
					onPointerMove={() => onHighlight(index)}
					onClick={() => onPick(spec)}
					className={cn(OVERLAY_ROW, 'pr-7')}
				>
					<spec.icon />
					<span className="min-w-0 flex-1 truncate">{spec.label}</span>
					{spec.id === current ? <Check className="text-foreground absolute right-2" /> : null}
				</div>
			))}
		</div>
	);
};

interface TAction {
	id: string;
	label: string;
	icon: LucideIcon;
	run: () => void;
	shortcut?: string;
	detail?: string;
	isSubmenu?: boolean;
	isDanger?: boolean;
}

function currentIndex(info: { current: string | null; targets: TBlockSpec[] }): number {
	return Math.max(
		0,
		info.targets.findIndex((spec) => spec.id === info.current)
	);
}
