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
import { cn } from '@/lib';
import { BLOCK_GROUPS, filterBlocks } from '../../registry';
import type { TBlockSpec } from '../../types';
import type { SlashMenuCx } from './SlashMenuCx';

/**
 * The / menu's popup, at the caret: blocks by group, or the best matches for what was typed, each with its
 * Markdown shortcut. Arrow keys and Enter come from the editor, which keeps focus.
 */
export const SlashMenu: React.FC<TSlashMenuProps> = (props) => {
	const { slash } = props;
	const menu = useFeatureState(slash.$menu);
	const query = menu?.query ?? '';
	const items = React.useMemo(() => filterBlocks(query), [query]);
	// The highlight goes back to the first block whenever the query changes
	const [highlightFor, setHighlightFor] = React.useState({ query, index: 0 });
	const highlight = highlightFor.query === query ? highlightFor.index : 0;
	const active = Math.min(highlight, Math.max(0, items.length - 1));
	const setHighlight = (index: number): void => setHighlightFor({ query, index });
	const listRef = React.useRef<HTMLDivElement>(null);

	// Groups in menu order, each with the index of its first row, which arrow keys count through
	const groups = React.useMemo(() => {
		const grouped =
			query.trim() !== ''
				? [{ label: 'Filtered results', items }]
				: BLOCK_GROUPS.map((group) => ({
						label: group,
						items: items.filter((item) => item.menu?.group === group)
					})).filter((group) => group.items.length > 0);
		return grouped.map((group, index) => ({
			...group,
			start: grouped.slice(0, index).reduce((count, previous) => count + previous.items.length, 0)
		}));
	}, [items, query]);
	const rows = React.useMemo(() => groups.flatMap((group) => group.items), [groups]);

	const onKey = useEventCallback((key: string): boolean => {
		if (key === 'ArrowDown' || key === 'ArrowUp') {
			const step = key === 'ArrowDown' ? 1 : -1;
			setHighlight((active + step + rows.length) % Math.max(1, rows.length));
			return true;
		}
		if (key === 'Enter' || key === 'Tab') {
			const item = rows[active];
			if (item == null) {
				return false;
			}
			slash.run(item);
			return true;
		}
		return false;
	});

	React.useEffect(() => slash.handleKeys(onKey), [slash, onKey]);

	React.useEffect(() => {
		listRef.current?.querySelector('[data-highlighted]')?.scrollIntoView({ block: 'nearest' });
	}, [active, query]);

	if (menu == null) {
		return null;
	}
	// Below the line, or above it when the window has more room there
	const roomBelow = window.innerHeight - menu.bottom;
	const isAbove = roomBelow < MENU_HEIGHT && menu.top > roomBelow;
	const position = isAbove
		? { left: menu.left, bottom: window.innerHeight - menu.top + 6 }
		: { left: menu.left, top: menu.bottom + 6 };

	return createPortal(
		<div
			data-block-chrome=""
			className={cn(OVERLAY_SURFACE, 'fixed z-[560] flex w-80 flex-col overflow-hidden')}
			style={position}
			onPointerDown={(e) => e.preventDefault()}
		>
			<div
				ref={listRef}
				role="listbox"
				aria-label="Blocks"
				className="max-h-[320px] overflow-y-auto overscroll-contain p-1 empty:hidden"
			>
				{items.length > 0
					? groups.map((group, groupIndex) => (
							<div key={group.label} role="group" aria-label={group.label}>
								{groupIndex > 0 ? <div className="bg-border-1 -mx-1 my-1 h-px" /> : null}
								<div className={cn(OVERLAY_LABEL, 'h-6')}>{group.label}</div>
								{group.items.map((item, offset) => (
									<SlashRow
										key={item.id}
										item={item}
										isActive={group.start + offset === active}
										onHover={() => setHighlight(group.start + offset)}
										onPick={() => slash.run(item)}
									/>
								))}
							</div>
						))
					: null}
			</div>
			<div className="border-border-1 border-t p-1">
				<button
					type="button"
					className={cn(OVERLAY_ROW, OVERLAY_BUTTON_ROW, 'text-muted-foreground-1')}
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

// Room the popup needs below the line before it opens above it instead
const MENU_HEIGHT = 380;

const SlashRow: React.FC<{
	item: TBlockSpec;
	isActive: boolean;
	onHover: () => void;
	onPick: () => void;
}> = (props) => {
	const { item, isActive, onHover, onPick } = props;
	const Icon = item.icon;
	return (
		<div
			role="option"
			aria-selected={isActive}
			aria-label={item.label}
			data-highlighted={isActive ? '' : undefined}
			onPointerMove={onHover}
			onClick={onPick}
			className={cn(OVERLAY_ROW, 'h-8')}
		>
			<Icon className="size-4" strokeWidth={1.75} />
			<span className="min-w-0 flex-1 truncate">{item.label}</span>
			{item.menu?.hint != null ? (
				<span className={cn(OVERLAY_TRAILING, 'text-muted-foreground-3 font-mono text-xs')}>
					{item.menu.hint}
				</span>
			) : null}
		</div>
	);
};
