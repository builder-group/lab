import { Popover as PopoverPrimitive } from '@base-ui/react/popover';
import { useFeatureState } from 'feature-react/state';
import {
	ArrowDown,
	ArrowUp,
	Check,
	ChevronRight,
	Copy,
	Repeat2,
	Trash,
	type LucideIcon
} from 'lucide-react';
import React from 'react';
import {
	OVERLAY_LABEL,
	OVERLAY_MOTION,
	OVERLAY_ROW,
	OVERLAY_SEPARATOR,
	OVERLAY_SURFACE
} from '@/components/overlay';
import { cn } from '@/lib';
import type { TBlockSpec } from '../../types';
import type { BlockChromeCx, TBlockMenu } from './BlockChromeCx';

/**
 * The block menu, from a click or right-click on the handle or ⌘/: a search over its actions, Turn into,
 * Duplicate, Move up and down, and Delete. Typing filters actions and Turn into's blocks together.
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
	const { range, anchor } = menu;
	const [query, setQuery] = React.useState('');
	const [highlight, setHighlight] = React.useState(0);
	// The highlighted row of Turn into's submenu while it shows
	const [submenu, setSubmenu] = React.useState<number | null>(null);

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
	const virtualAnchor = React.useMemo(
		() => ({ getBoundingClientRect: () => anchor as DOMRect }),
		[anchor]
	);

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
			id: 'duplicate',
			label: 'Duplicate',
			icon: Copy,
			shortcut: '⌘D',
			run: () => run(() => chrome.duplicate(range))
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
	const active = Math.min(highlight, Math.max(0, rows.length - 1));
	const isSubmenuOpen = submenu != null && needle === '';
	const subActive = Math.min(submenu ?? 0, Math.max(0, info.targets.length - 1));

	const onKeyDown = (event: React.KeyboardEvent): void => {
		const key = event.key;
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
		if (key === 'ArrowDown' || key === 'ArrowUp') {
			const step = key === 'ArrowDown' ? 1 : -1;
			setHighlight((active + step + rows.length) % Math.max(1, rows.length));
		} else if (key === 'Enter' || (key === 'ArrowRight' && rows[active]?.isSubmenu === true)) {
			const row = rows[active];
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
				anchor={virtualAnchor}
				side="left"
				align="start"
				sideOffset={6}
				collisionAvoidance={{ side: 'flip', align: 'shift' }}
				className="z-[550]"
			>
				<PopoverPrimitive.Popup
					data-block-chrome=""
					aria-label="Block actions"
					finalFocus={false}
					onKeyDown={onKeyDown}
					className={cn(OVERLAY_SURFACE, OVERLAY_MOTION, 'relative w-[260px] p-1')}
				>
					<input
						autoFocus
						value={query}
						onChange={(e) => {
							setQuery(e.target.value);
							setHighlight(0);
							setSubmenu(null);
						}}
						placeholder="Search actions…"
						aria-label="Search actions"
						className="border-border-2 bg-secondary placeholder:text-muted-3 focus:border-primary mb-1 h-7 w-full rounded-md border-[0.5px] px-2 text-sm outline-none"
					/>
					<div role="listbox" aria-label="Block actions">
						{needle === '' ? <div className={OVERLAY_LABEL}>{info.label}</div> : null}
						{rows.map((row, index) => (
							<React.Fragment key={row.id}>
								{needle === '' && row.id === 'duplicate' && index > 0 ? (
									<div className={OVERLAY_SEPARATOR} />
								) : null}
								<div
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
									className={cn(
										OVERLAY_ROW,
										row.isDanger === true &&
											'data-highlighted:text-danger data-highlighted:[&_svg]:text-danger'
									)}
								>
									<row.icon />
									<span className="min-w-0 flex-1 truncate">
										{row.label}
										{row.detail != null ? (
											<span className="text-muted-3"> · {row.detail}</span>
										) : null}
									</span>
									{row.isSubmenu === true ? <ChevronRight className="text-muted-3" /> : null}
									{row.shortcut != null ? (
										<span className="text-muted-3 text-xs">{row.shortcut}</span>
									) : null}
								</div>
								{row.isSubmenu === true && isSubmenuOpen ? (
									<TurnIntoMenu
										targets={info.targets}
										current={info.current}
										highlight={subActive}
										onHighlight={setSubmenu}
										onPick={turnInto}
									/>
								) : null}
							</React.Fragment>
						))}
						{!rows.length ? <p className="text-muted-2 px-2 py-1.5 text-sm">No actions</p> : null}
					</div>
				</PopoverPrimitive.Popup>
			</PopoverPrimitive.Positioner>
		</PopoverPrimitive.Portal>
	);
};

/** Turn into's blocks, beside the menu at the height of its row, with a check on the block's own kind */
const TurnIntoMenu: React.FC<{
	targets: TBlockSpec[];
	current: string | null;
	highlight: number;
	onHighlight: (index: number) => void;
	onPick: (spec: TBlockSpec) => void;
}> = (props) => {
	const { targets, current, highlight, onHighlight, onPick } = props;
	return (
		<div className="relative h-0">
			<div
				role="listbox"
				aria-label="Turn into"
				className={cn(OVERLAY_SURFACE, 'absolute -top-8 left-full ml-2 w-56 p-1')}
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
						{spec.id === current ? <Check className="text-fg absolute right-2" /> : null}
					</div>
				))}
			</div>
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
