import { useEventCallback, useFeatureState } from 'feature-react/state';
import React from 'react';
import { createPortal } from 'react-dom';
import {
	OVERLAY_BUTTON_ROW,
	OVERLAY_LABEL,
	OVERLAY_ROW,
	OVERLAY_SURFACE,
	OVERLAY_TRAILING
} from '@/components/overlay';
import { cn, scrollIntoList } from '@/lib';
import { BLOCK_GROUPS, filterBlocks, type TMenuEntry } from './catalog';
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
	// The highlight goes back to the first block whenever the query changes. Kept in a ref too, since keys arrive
	// from the editor faster than the menu renders, such as ↓ and Enter pressed together.
	const [highlightFor, setHighlightFor] = React.useState({ query, index: 0 });
	const highlightRef = React.useRef(highlightFor);
	const active = activeRow(highlightFor, query, groups);
	const setHighlight = (index: number): void => {
		const next = { query: slash.$menu.get()?.query ?? '', index };
		highlightRef.current = next;
		setHighlightFor(next);
	};
	const listRef = React.useRef<HTMLDivElement>(null);

	// Reads the menu as it is now rather than as last rendered, for the same reason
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
		const index = activeRow(highlightRef.current, current.query, currentGroups);
		if (key === 'ArrowDown' || key === 'ArrowUp') {
			const step = key === 'ArrowDown' ? 1 : -1;
			setHighlight((index + step + rows.length) % Math.max(1, rows.length));
			return true;
		}
		if (key === 'Enter' || key === 'Tab') {
			const row = rows[index];
			if (row == null) {
				return false;
			}
			slash.run(row.block, row.isTurnInto);
			return true;
		}
		return false;
	});

	React.useEffect(() => slash.handleKeys(onKey), [slash, onKey]);

	React.useEffect(() => {
		scrollIntoList(listRef.current, listRef.current?.querySelector('[data-highlighted]'));
	}, [active, query]);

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

	return createPortal(
		<div
			data-block-chrome=""
			data-slash-menu=""
			className={cn(
				OVERLAY_SURFACE,
				'animate-popover-in fixed z-(--z-popup) flex w-(--w-menu-xl) flex-col overflow-hidden',
				place.isAbove ? 'origin-bottom-left' : 'origin-top-left'
			)}
			style={position}
			onPointerDown={(e) => e.preventDefault()}
		>
			<div
				ref={listRef}
				role="listbox"
				aria-label="Blocks"
				className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1 empty:hidden"
			>
				{groups.length > 0
					? groups.map((group, groupIndex) => (
							<div key={group.label} role="group" aria-label={group.label}>
								{groupIndex > 0 ? <div className="bg-base-content/8 -mx-1 my-1 h-px" /> : null}
								<div className={cn(OVERLAY_LABEL, 'h-(--h-row-sm)')}>{group.label}</div>
								{group.items.map((row, offset) => (
									<SlashRow
										key={`${row.block.id}${row.isTurnInto ? ':turn' : ''}`}
										row={row}
										isActive={group.start + offset === active}
										onHover={() => setHighlight(group.start + offset)}
										onPick={() => slash.run(row.block, row.isTurnInto)}
									/>
								))}
							</div>
						))
					: null}
			</div>
			<div className="border-base-content/8 border-t p-1">
				<button
					type="button"
					className={cn(OVERLAY_ROW, OVERLAY_BUTTON_ROW, 'text-muted')}
					onClick={() => slash.close()}
				>
					<span className="flex-1">Close menu</span>
					<span className={OVERLAY_TRAILING}>esc</span>
				</button>
			</div>
		</div>,
		document.body
	);
};

interface TSlashMenuProps {
	slash: SlashMenuCx;
}

/**
 * The menu's groups for what was typed, each with the index of its first row, which arrow keys count through:
 * Suggested and the registry's groups, or the matches and, on a line with text, their Turn into rows
 */
function slashGroups(
	query: string,
	hasText: boolean,
	recent: readonly string[],
	catalog: readonly TMenuEntry[]
): { label: string; items: TSlashRow[]; start: number }[] {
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
					...BLOCK_GROUPS.map((group) => ({
						label: group,
						items: rowsOf(items.filter((item) => item.group === group))
					}))
				];
	const shown = grouped.filter((group) => group.items.length > 0);
	return shown.map((group, index) => ({
		...group,
		start: shown.slice(0, index).reduce((count, previous) => count + previous.items.length, 0)
	}));
}

function activeRow(
	highlight: { query: string; index: number },
	query: string,
	groups: { items: TSlashRow[] }[]
): number {
	const count = groups.reduce((sum, group) => sum + group.items.length, 0);
	return Math.min(highlight.query === query ? highlight.index : 0, Math.max(0, count - 1));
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

const SlashRow: React.FC<{
	row: TSlashRow;
	isActive: boolean;
	onHover: () => void;
	onPick: () => void;
}> = (props) => {
	const { row, isActive, onHover, onPick } = props;
	const item = row.block;
	const Icon = item.icon;
	return (
		<div
			role="option"
			aria-selected={isActive}
			aria-label={row.isTurnInto ? `${item.label} · Turn into` : item.label}
			data-highlighted={isActive ? '' : undefined}
			onPointerMove={onHover}
			onClick={onPick}
			className={cn(OVERLAY_ROW, 'h-(--h-row-lg)')}
		>
			<Icon className="size-(--icon-base)" strokeWidth={1.75} />
			<span className="min-w-0 flex-1 truncate">
				{item.label}
				{row.isTurnInto ? <span className="text-faint"> · Turn into</span> : null}
			</span>
			{item.hint != null && !row.isTurnInto ? (
				<span className={cn(OVERLAY_TRAILING, 'text-faint font-mono text-xs')}>{item.hint}</span>
			) : null}
		</div>
	);
};
