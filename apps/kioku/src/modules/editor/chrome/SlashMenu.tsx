import { useEventCallback, useFeatureState } from 'feature-react/state';
import React from 'react';
import {
	AnchoredTooltip,
	ListRow,
	MenuShortcut,
	PopoverItem,
	PopoverLabel,
	PopoverSeparator,
	PopupSurface,
	useListNavigation,
	useRested,
	type TListNavigation
} from '@/components';
import { APP_PART_ICONS } from '@/ui';
import { BUILT_IN_REGISTRY } from '../built-in';
import { BUILT_IN_INLINES } from '../inline/inline';
import { blockGroups, filterBlocks, isAppGroup, MenuCatalog, type TMenuEntry } from './catalog';
import { placeAtLine } from './placement';
import { $recentBlocks, suggestedBlocks, type SlashMenuCx } from './SlashMenuCx';

/**
 * The / menu's popup, at the caret's line: the blocks used last and common ones as Suggested, then blocks by
 * group, or the best matches for what was typed, each with its Markdown shortcut, and on a line with text their
 * Turn into rows. It opens below the line, and above it only when less than 200px are free below, never over the
 * line and never out of the content area. Arrow keys and Enter come from the editor, which keeps focus.
 */
export const SlashMenu: React.FC<TSlashMenuProps> = (props) => {
	const { slash } = props;
	const menu = useFeatureState(slash.$menu);
	const recent = useFeatureState($recentBlocks);
	const query = menu?.query ?? '';
	const hasText = menu?.hasText ?? false;
	const groups = React.useMemo(
		() => slashGroups(query, hasText, recent, slash.catalog()),
		[query, hasText, recent, slash]
	);
	// The highlight goes back to the first block whenever the query changes
	const listRef = React.useRef<HTMLDivElement>(null);
	const navigation = useListNavigation({ count: rowCount(groups), resetKey: query, listRef });

	// Keys arrive from the editor faster than the menu renders, such as ↓ and Enter pressed together, so they read the
	// menu as it is now rather than as last rendered
	const onKey = useEventCallback((key: string): boolean => {
		const current = slash.$menu.get();
		if (current == null) {
			return false;
		}
		const currentGroups = slashGroups(
			current.query,
			current.hasText,
			$recentBlocks.get(),
			slash.catalog()
		);
		const rows = currentGroups.flatMap((group) => group.items);
		const live = { count: rows.length, resetKey: current.query };
		if (key === 'ArrowDown' || key === 'ArrowUp') {
			navigation.move(key === 'ArrowDown' ? 1 : -1, live);
			return true;
		}
		if (key === 'Enter' || key === 'Tab') {
			const row = rows[navigation.current(live)];
			if (row == null) {
				return false;
			}
			slash.run(row.block, row.isTurnInto);
			return true;
		}
		return false;
	});

	React.useEffect(() => slash.handleKeys(onKey), [slash, onKey]);

	// The line moves when the page scrolls or the window resizes, and the popup with it
	const isOpen = menu != null;
	React.useEffect(() => {
		if (!isOpen) {
			return;
		}
		const onMove = (): void => slash.reposition();
		window.addEventListener('scroll', onMove, true);
		window.addEventListener('resize', onMove);
		return () => {
			window.removeEventListener('scroll', onMove, true);
			window.removeEventListener('resize', onMove);
		};
	}, [slash, isOpen]);

	if (menu == null) {
		return null;
	}
	const place = placeAtLine(menu, menu.bounds, {
		width: MENU_WIDTH,
		// Its tallest is the `--h-menu-blocks` token, which the style below applies
		maxHeight: Number.POSITIVE_INFINITY,
		minBelow: MIN_BELOW,
		gap: GAP
	});
	const maxHeight = `min(var(--h-menu-blocks), ${String(place.maxHeight)}px)`;
	const position = place.isAbove
		? { left: place.left, bottom: window.innerHeight - place.edge, maxHeight }
		: { left: place.left, top: place.edge, maxHeight };

	return (
		<PopupSurface
			placement="fixed"
			origin={place.isAbove ? 'bottom' : 'top'}
			isKeepingFocus
			data-block-chrome=""
			data-slash-menu=""
			className="flex w-(--w-menu-xl) flex-col overflow-hidden"
			style={position}
		>
			<SlashMenuList
				listRef={listRef}
				groups={groups}
				navigation={navigation}
				onPick={(row) => slash.run(row.block, row.isTurnInto)}
				onClose={() => slash.close()}
			/>
		</PopupSurface>
	);
};

interface TSlashMenuProps {
	slash: SlashMenuCx;
}

/**
 * The / menu as it shows for `query`, from the built-in blocks, pinned on a surface of its own, for Settings ›
 * Components. The pointer moves its highlight; picking does nothing.
 */
export const SlashMenuPreview: React.FC<{ query?: string; hasText?: boolean }> = (props) => {
	const { query = '', hasText = false } = props;
	const [catalog] = React.useState(() => new MenuCatalog(BUILT_IN_REGISTRY, BUILT_IN_INLINES));
	const groups = slashGroups(query, hasText, [], catalog.entries);
	const listRef = React.useRef<HTMLDivElement>(null);
	const navigation = useListNavigation({ count: rowCount(groups), resetKey: query, listRef });
	return (
		<PopupSurface className="flex max-h-(--h-menu-blocks) w-(--w-menu-xl) flex-col overflow-hidden">
			<SlashMenuList
				listRef={listRef}
				groups={groups}
				navigation={navigation}
				onPick={() => undefined}
				onClose={() => undefined}
			/>
		</PopupSurface>
	);
};

/**
 * The menu's groups of rows, each highlighted by `navigation`, then Close menu at its foot. Resting on a row, with the
 * pointer or the keys, says what it makes at the menu's side.
 */
const SlashMenuList: React.FC<{
	listRef: React.RefObject<HTMLDivElement | null>;
	groups: TSlashGroup[];
	navigation: TListNavigation;
	onPick: (row: TSlashRow) => void;
	onClose: () => void;
}> = (props) => {
	const { listRef, groups, navigation, onPick, onClose } = props;
	const [activeRow, setActiveRow] = React.useState<HTMLElement | null>(null);
	const { block, isTurnInto } = groups.flatMap((group) => group.items)[navigation.active] ?? {};
	const about = navigation.isChosen && isTurnInto !== true ? block?.about : undefined;
	const isRested = useRested(about != null ? String(navigation.active) : null);
	return (
		<>
			<div
				ref={listRef}
				role="listbox"
				aria-label="Blocks"
				className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-(--menu-inset) empty:hidden"
			>
				{groups.map((group, groupIndex) => (
					<div key={group.label} role="group" aria-label={group.label}>
						{groupIndex > 0 ? <PopoverSeparator /> : null}
						{/* An app's section, its blocks each with the app's own mark, says what they are with the block glyph */}
						{group.isApp ? (
							<PopoverLabel data-app-group="" className="flex items-center gap-1.5">
								<APP_PART_ICONS.block aria-hidden className="size-icon-xs" />
								{group.label}
							</PopoverLabel>
						) : (
							<PopoverLabel>{group.label}</PopoverLabel>
						)}
						{group.items.map((row, offset) => {
							const index = group.start + offset;
							const item = row.block;
							return (
								<ListRow
									key={`${item.id}${row.isTurnInto ? ':turn' : ''}`}
									ref={index === navigation.active ? setActiveRow : undefined}
									aria-selected={index === navigation.active}
									aria-label={row.isTurnInto ? `${item.label} · Turn into` : item.label}
									aria-description={row.isTurnInto ? undefined : item.about}
									{...navigation.row(index)}
									onClick={() => onPick(row)}
								>
									<item.icon />
									<span className="min-w-0 flex-1 truncate">
										{item.label}
										{row.isTurnInto ? <span className="text-faint"> · Turn into</span> : null}
									</span>
									{item.hint != null && !row.isTurnInto ? (
										<MenuShortcut>{item.hint}</MenuShortcut>
									) : null}
								</ListRow>
							);
						})}
					</div>
				))}
			</div>
			{isRested && activeRow != null ? (
				<AnchoredTooltip anchor={activeRow} side="right" content={about} />
			) : null}
			<div className="border-separator border-t p-(--menu-inset)">
				<PopoverItem className="text-muted" onClick={onClose}>
					<span className="flex-1">Close menu</span>
					<MenuShortcut>esc</MenuShortcut>
				</PopoverItem>
			</div>
		</>
	);
};

/**
 * The menu's groups for what was typed, each with the index of its first row, which arrow keys count through:
 * Suggested and the registry's groups, or the matches and, on a line with text, their Turn into rows
 */
function slashGroups(
	query: string,
	hasText: boolean,
	recent: readonly string[],
	catalog: readonly TMenuEntry[]
): TSlashGroup[] {
	const items = filterBlocks(query, catalog);
	const rowsOf = (blocks: TMenuEntry[], isTurnInto = false): TSlashRow[] =>
		blocks.map((block) => ({ block, isTurnInto }));
	const grouped =
		query.trim() !== ''
			? [
					{
						label: 'Filtered results',
						items: [
							...rowsOf(items),
							...(hasText
								? rowsOf(
										items.filter((entry) => entry.canTurnInto),
										true
									)
								: [])
						]
					}
				]
			: [
					{ label: 'Suggested', items: rowsOf(suggestedBlocks(recent, catalog)) },
					...blockGroups(catalog).map((group) => ({
						label: group,
						isApp: isAppGroup(group),
						items: rowsOf(items.filter((item) => item.group === group))
					}))
				];
	const shown = grouped.filter((group) => group.items.length > 0);
	return shown.map((group, index) => ({
		...group,
		start: shown.slice(0, index).reduce((count, previous) => count + previous.items.length, 0)
	}));
}

function rowCount(groups: TSlashGroup[]): number {
	return groups.reduce((sum, group) => sum + group.items.length, 0);
}

interface TSlashGroup {
	label: string;
	/** An app's group, whose label carries the block glyph */
	isApp?: boolean;
	items: TSlashRow[];
	start: number;
}

/** A block in the menu, or its Turn into row for the line */
interface TSlashRow {
	block: TMenuEntry;
	isTurnInto: boolean;
}

const MENU_WIDTH = 320;
// Less room than this below the line puts the popup above it, when there is more room there
const MIN_BELOW = 200;
// Between the popup and the line
const GAP = 6;
