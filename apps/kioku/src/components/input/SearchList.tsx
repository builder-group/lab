import React from 'react';
import { cn, focusOnMount, foldText, rankMatch, scrollIntoList } from '@/lib';
import { CheckIcon, PlusIcon } from '../display/icons';
import { OVERLAY_LABEL, OVERLAY_ROW } from '../overlay';

/**
 * A search field over a list of choices, for the inside of a popover, like Notion's option and relation pickers.
 * Arrow keys move the highlight, Enter picks it, and a query without an exact match can offer to create it.
 * Items are filtered by their label unless `isFiltered` says the caller already did, such as for a search.
 */
export const SearchList = <GValue extends string>(
	props: TSearchListProps<GValue>
): React.ReactElement => {
	const {
		items,
		query,
		onQueryChange,
		onSelect,
		onCreate,
		createLabel = 'Create',
		onBackspace,
		header,
		placeholder = 'Search',
		emptyText = 'No results',
		isFiltered = false,
		initialHighlight = 0,
		className
	} = props;
	const [highlight, setHighlight] = React.useState(initialHighlight);
	const listRef = React.useRef<HTMLDivElement>(null);
	const needle = foldText(query.trim());
	// Matches keep the list's order, which is the options' own order and keeps groups together
	const shown =
		isFiltered || needle === ''
			? items
			: items.filter((item) => rankMatch(item.label, needle) != null);
	const canCreate =
		onCreate != null && needle !== '' && !items.some((item) => foldText(item.label) === needle);
	const count = shown.length + (canCreate ? 1 : 0);
	const active = Math.min(highlight, Math.max(0, count - 1));

	React.useEffect(() => {
		scrollIntoList(listRef.current, listRef.current?.querySelector('[data-highlighted]'));
	}, [active]);

	const pick = (index: number): void => {
		const item = shown[index];
		if (item != null) {
			onSelect(item.value);
		} else if (canCreate) {
			onCreate(query.trim());
		}
	};

	const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>): void => {
		if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			event.preventDefault();
			const step = event.key === 'ArrowDown' ? 1 : -1;
			setHighlight((active + step + count) % Math.max(1, count));
		} else if (event.key === 'Enter') {
			event.preventDefault();
			pick(active);
		} else if (event.key === 'Backspace' && query === '' && onBackspace != null) {
			onBackspace();
		}
	};

	return (
		<div className={cn('flex min-h-0 flex-col', className)}>
			<div className="border-border-1 flex min-h-9 shrink-0 flex-wrap items-center gap-1 border-b-[0.5px] px-2 py-1.5">
				{header}
				<input
					ref={focusOnMount}
					value={query}
					onChange={(e) => {
						onQueryChange(e.target.value);
						setHighlight(0);
					}}
					onKeyDown={onKeyDown}
					placeholder={placeholder}
					aria-label={placeholder}
					className="text-foreground placeholder:text-muted-foreground-3 h-6 min-w-16 flex-1 bg-transparent text-sm outline-none"
				/>
			</div>
			<div
				ref={listRef}
				role="listbox"
				className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1"
			>
				{shown.map((item, index) => {
					const groupLabel = item.group !== shown[index - 1]?.group ? item.group : undefined;
					return (
						<React.Fragment key={item.value}>
							{groupLabel != null ? <div className={OVERLAY_LABEL}>{groupLabel}</div> : null}
							<div
								role="option"
								aria-selected={item.isSelected === true}
								aria-label={item.label}
								data-highlighted={index === active ? '' : undefined}
								onPointerMove={() => setHighlight(index)}
								onPointerDown={(e) => e.preventDefault()}
								onClick={() => pick(index)}
								className={cn(OVERLAY_ROW, 'pr-7')}
							>
								<span className="flex min-w-0 flex-1 items-center gap-2 truncate">
									{item.content ?? item.label}
								</span>
								{item.isSelected === true ? (
									<CheckIcon className="text-foreground absolute right-2" />
								) : null}
							</div>
						</React.Fragment>
					);
				})}
				{canCreate ? (
					<div
						role="option"
						aria-selected={false}
						data-highlighted={active === shown.length ? '' : undefined}
						onPointerMove={() => setHighlight(shown.length)}
						onPointerDown={(e) => e.preventDefault()}
						onClick={() => pick(shown.length)}
						className={OVERLAY_ROW}
					>
						<PlusIcon />
						<span className="text-muted-foreground-1 shrink-0">{createLabel}</span>
						<span className="truncate">{query.trim()}</span>
					</div>
				) : null}
				{count === 0 ? (
					<div className="text-muted-foreground-2 px-2 py-1.5 text-sm">{emptyText}</div>
				) : null}
			</div>
		</div>
	);
};

export interface TSearchListProps<GValue extends string> {
	items: readonly TSearchListItem<GValue>[];
	query: string;
	onQueryChange: (query: string) => void;
	onSelect: (value: GValue) => void;
	/** Offers to create the query when no item has it as its label */
	onCreate?: (text: string) => void;
	createLabel?: string;
	/** Backspace in the empty field, such as to remove the last chosen value */
	onBackspace?: () => void;
	/** Shown before the field, such as chips of chosen values */
	header?: React.ReactNode;
	placeholder?: string;
	emptyText?: string;
	isFiltered?: boolean;
	/** The item highlighted at first, such as the chosen one, so Enter keeps it */
	initialHighlight?: number;
	className?: string;
}

export interface TSearchListItem<GValue extends string> {
	value: GValue;
	/** Matched by the search and read by screen readers */
	label: string;
	content?: React.ReactNode;
	/** Items with the same group follow each other under its label */
	group?: string;
	isSelected?: boolean;
}
