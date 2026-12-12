import React from 'react';
import { CheckIcon, PlusIcon } from '../display/icons';
import { cn, focusOnMount, foldText, isComposingKey, rankMatch } from '../lib';
import { useScrollEdges } from '../lib/use-scroll-edges';
import { ListRow, useListNavigation, type TListRowProps } from '../overlay/List';
import { MenuSearch } from '../overlay/MenuSearch';
import { PopoverLabel } from '../overlay/Popover';
import { useLibrary } from '../provider/LibraryProvider';
import { SortableHandle, SortableItem, SortableList } from './SortableList';

/**
 * A search field over a list of choices, for the inside of a popover, like Notion's option and relation pickers.
 * Arrow keys move the highlight, Enter picks it, and a query without an exact match can offer to create it.
 * Items are filtered by their label unless `isFiltered` says the caller already did, such as for a search.
 * Focus stays in the field: a row's trailing control is for the pointer, and → at the query's end or ⌘Enter opens
 * the highlighted row's own menu through `onItemMenu`, so Tab never walks every row. With `sortable`, its items show
 * a ⋮⋮ before their content that drags them into order, a `SortableList`'s.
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
		createLabel,
		renderCreate,
		hint,
		onBackspace,
		onItemMenu,
		onEnterWithoutHighlight,
		header,
		below,
		placeholder: placeholderProp,
		emptyText: emptyTextProp,
		isFiltered = false,
		isLoading = false,
		isPickedByTab = false,
		isFocused = true,
		initialHighlight: initialHighlightProp,
		sortable,
		className
	} = props;
	const { labels } = useLibrary();
	const placeholder = placeholderProp ?? labels.search;
	const emptyText = emptyTextProp ?? labels.noResults;
	const listRef = React.useRef<HTMLDivElement>(null);
	const edges = useScrollEdges(listRef, 'y');
	const needle = foldText(query.trim());
	// Matches keep the list's order, which is the options' own order and keeps groups together
	const shown =
		isFiltered || needle === ''
			? items
			: items.filter((item) => rankMatch(item.label, needle) != null);
	const canCreate =
		onCreate != null && needle !== '' && !items.some((item) => foldText(item.label) === needle);
	const count = shown.length + (canCreate ? 1 : 0);
	// The highlight goes back to `initialHighlight` as the query changes, which callers give for the query
	const initialHighlight =
		initialHighlightProp ??
		(needle === '' && items.some((item) => item.isChecked === true) ? -1 : 0);
	const navigation = useListNavigation({
		count,
		resetKey: query,
		initial: initialHighlight,
		listRef
	});
	const active = navigation.active;
	// The row the arrow keys highlighted last, which Tab picks, where it leaves one the pointer is only over
	const keyedRef = React.useRef(-1);

	const pick = (index: number): void => {
		const item = shown[index];
		if (item != null) {
			onSelect(item.value);
		} else if (canCreate) {
			onCreate(query.trim());
		}
	};

	const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>): void => {
		if (isComposingKey(event)) {
			return;
		}
		if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			event.preventDefault();
			navigation.move(event.key === 'ArrowDown' ? 1 : -1);
			keyedRef.current = navigation.current();
		} else if (
			onItemMenu != null &&
			shown[active] != null &&
			((event.key === 'Enter' && event.metaKey) ||
				(event.key === 'ArrowRight' && event.currentTarget.selectionStart === query.length))
		) {
			event.preventDefault();
			onItemMenu(shown[active].value);
		} else if (event.key === 'Enter') {
			event.preventDefault();
			if (active === -1) {
				onEnterWithoutHighlight?.();
			} else {
				pick(active);
			}
		} else if (event.key === 'Tab' && isPickedByTab) {
			// One checked already stays, where a pick would take it out
			const isMeant = needle !== '' || keyedRef.current === active;
			if (isMeant && shown[active]?.isChecked !== true) {
				pick(active);
			}
		} else if (event.key === 'Backspace' && query === '' && onBackspace != null) {
			onBackspace();
		}
	};

	const rowProps = (item: TSearchListItem<GValue>, index: number): TListRowProps => ({
		'aria-selected': item.isChecked === true,
		'aria-label': item.label,
		...navigation.row(index),
		'onClick': () => pick(index),
		'className': cn('group/item', item.trailing != null ? 'pr-1' : 'pr-7')
	});
	const rowContent = (item: TSearchListItem<GValue>): React.ReactNode => (
		<>
			{item.leading != null ? (
				<span className="-ml-1 flex opacity-0 group-hover/item:opacity-100 group-data-highlighted/item:opacity-100">
					{item.leading}
				</span>
			) : null}
			<span className="flex min-w-0 flex-1 items-center gap-2 truncate">
				{item.content ?? item.label}
			</span>
			{item.isChecked === true ? (
				<CheckIcon
					className={cn('text-base-content', item.trailing == null && 'absolute right-2')}
				/>
			) : null}
			{item.trailing != null ? (
				// Shown while the row is hovered or highlighted, as Notion's option ⋯
				<span className="flex opacity-0 group-hover/item:opacity-100 group-data-highlighted/item:opacity-100">
					{item.trailing}
				</span>
			) : null}
		</>
	);
	const sorted = new Set<string>(sortable?.items ?? []);
	const listProps = {
		ref: listRef,
		role: 'listbox',
		// It ends on a whole row where the popup cuts it, see `useWholeRowLists`
		className: cn(
			'min-h-0 flex-1 overflow-y-auto overscroll-contain px-(--menu-inset) pb-(--menu-inset)',
			below != null && 'pt-(--menu-inset)'
		)
	};
	const rows = (
		<>
			{hint != null && query === '' && count > 0 ? <PopoverLabel>{hint}</PopoverLabel> : null}
			{shown.map((item, index) => {
				const groupLabel = item.group !== shown[index - 1]?.group ? item.group : undefined;
				return (
					<React.Fragment key={item.value}>
						{groupLabel ? <PopoverLabel>{groupLabel}</PopoverLabel> : null}
						{sorted.has(item.value) ? (
							<SortableItem id={item.value} render={<ListRow {...rowProps(item, index)} />}>
								<SortableHandle tabIndex={-1} className="-ml-1" />
								{rowContent(item)}
							</SortableItem>
						) : (
							<ListRow {...rowProps(item, index)}>{rowContent(item)}</ListRow>
						)}
					</React.Fragment>
				);
			})}
			{canCreate ? (
				<ListRow
					aria-selected={false}
					{...navigation.row(shown.length)}
					onClick={() => pick(shown.length)}
				>
					<PlusIcon />
					<span className="text-muted shrink-0">{createLabel ?? labels.create}</span>
					{renderCreate != null ? (
						renderCreate(query.trim())
					) : (
						<span className="truncate">{query.trim()}</span>
					)}
				</ListRow>
			) : null}
			{count === 0 && !isLoading ? (
				<div className="text-subtle px-2 py-1.5 text-sm">{emptyText}</div>
			) : null}
		</>
	);

	return (
		<div className={cn('flex min-h-0 flex-col', className)}>
			{/* Once the rows scroll under the field, a line marks where they go, as a picker's does, unless what is below
			    the field draws its own */}
			<div
				className={cn(
					'shrink-0 border-b-[0.5px] border-transparent p-(--menu-inset) transition-colors duration-100',
					below == null && edges['data-overflow-start'] != null && 'border-separator',
					below != null && 'pb-0'
				)}
			>
				<MenuSearch
					ref={isFocused ? focusOnMount : undefined}
					leading={header}
					value={query}
					onChange={(e) => onQueryChange(e.target.value)}
					onKeyDown={onKeyDown}
					// Beside chosen values' chips the field takes only what is typed, as Notion's, so no hint is cut short
					placeholder={header == null ? placeholder : undefined}
					aria-label={placeholder}
				/>
			</div>
			{below}
			{sortable != null ? (
				<SortableList
					items={sortable.items}
					onMove={sortable.onMove}
					canMove={sortable.canMove}
					nameOf={(value) => items.find((item) => item.value === value)?.label ?? value}
					{...listProps}
				>
					{rows}
				</SortableList>
			) : (
				<div {...listProps}>{rows}</div>
			)}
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
	/** What the create row shows for the text, such as the chip a new option will be */
	renderCreate?: (text: string) => React.ReactNode;
	/** A line over the items before anything is typed, such as Notion's "Select an option or create one" */
	hint?: string;
	/** Backspace in the empty field, such as to remove the last chosen value */
	onBackspace?: () => void;
	/** → at the query's end or ⌘Enter on a highlighted item, such as to open an option's ⋯ menu */
	onItemMenu?: (value: GValue) => void;
	/** Enter while no row is highlighted, such as to close a picker that opened on its chosen value */
	onEnterWithoutHighlight?: () => void;
	/** Shown before the field, such as chips of chosen values */
	header?: React.ReactNode;
	/** Shown under the field, over the list, such as a link's title */
	below?: React.ReactNode;
	placeholder?: string;
	emptyText?: string;
	isFiltered?: boolean;
	/** Tab picks the row highlighted by what is typed or by the arrow keys, for an owner that closes by it */
	isPickedByTab?: boolean;
	/** Takes focus as it shows, which a list that shows on its own rather than by a press leaves where it is */
	isFocused?: boolean;
	/** The items are still on their way, so an empty list says nothing rather than that nothing was found */
	isLoading?: boolean;
	/**
	 * The item highlighted at first and again as the query changes, the first by default, so Enter picks it. A list
	 * with a chosen value opens on it, checked, with nothing highlighted until the pointer or the keys put it somewhere
	 * or something is typed, as Notion's pickers do
	 */
	initialHighlight?: number;
	/** Items that drag into order by a ⋮⋮ before their content, such as a property's options */
	sortable?: TSearchListSortable<GValue>;
	className?: string;
}

/** What of a `SearchList` drags into order, see `SortableList` */
export interface TSearchListSortable<GValue extends string> {
	/** The values that drag, in the order their items show; others, such as a value that isn't an option, stay */
	items: readonly GValue[];
	onMove: (from: number, to: number) => void;
	canMove?: (from: number, to: number) => boolean;
}

export interface TSearchListItem<GValue extends string> {
	value: GValue;
	/** Matched by the search and read by screen readers */
	label: string;
	content?: React.ReactNode;
	/** Items with the same group follow each other under its label; without one, or with an empty one, under none */
	group?: string;
	isChecked?: boolean;
	/** A control before the content shown on hover, such as an option's ⋮⋮ */
	leading?: React.ReactNode;
	/** A control at the row's end shown on hover, such as an option's ⋯ */
	trailing?: React.ReactNode;
}
