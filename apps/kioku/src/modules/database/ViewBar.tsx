import {
	ArrowDownUp,
	ChevronDown,
	Copy,
	Eye,
	EyeOff,
	GripVertical,
	LayoutGrid,
	List,
	ListFilter,
	Pencil,
	Plus,
	Rows3,
	Settings2,
	SquareKanban,
	Table2,
	Trash2,
	TriangleAlert,
	X
} from 'lucide-react';
import React from 'react';
import {
	Button,
	buttonVariants,
	IconButton,
	Menu,
	MenuContent,
	MenuGroup,
	MenuItem,
	MenuLabel,
	MenuRadioGroup,
	MenuRadioItem,
	MenuSeparator,
	MenuTrigger,
	Popover,
	PopoverContent,
	PopoverLabel,
	PopoverTrigger,
	Select,
	Switch
} from '@/components';
import { cn } from '@/lib';
import {
	DEFAULT_VIEW,
	GROUP_TYPES,
	layoutView,
	shownProperties,
	TITLE,
	type TDatabaseSchema,
	type TProperty,
	type TSort,
	type TView,
	type TViewType
} from './database';
import { FilterEditor } from './FilterEditor';
import { countConditions } from './filters';
import type { TViews } from './PropertyMenu';
import { PropertyIcon } from './PropertyValue';

/**
 * View tabs on the left; the row count, Filter, Sort, Group and Properties for the shown view on the right,
 * like Notion. A database's page and a view embedded in a page share it, the embed `compact` with its database's
 * name in `leading` and its controls shown while the pointer is over the view. Tabs that don't fit go into a
 * "+N" menu.
 */
export const ViewBar: React.FC<TViewBarProps> = (props) => {
	const {
		views,
		properties,
		schemas,
		count,
		countLabel,
		isFilterOpen,
		setIsFilterOpen,
		leading,
		canEditViews = true,
		isCompact = false,
		trailing
	} = props;
	const { view } = views;
	const activeFilters = countConditions(view);
	const activeSorts = view.sorts.length;

	return (
		<div
			className={cn(
				'border-border-2 flex items-center gap-1 border-b-[0.5px]',
				isCompact ? 'h-9' : 'h-10'
			)}
		>
			{leading}
			<ViewTabs views={views} properties={properties} canEdit={canEditViews} />
			<span
				aria-label={countLabel}
				className="text-muted-foreground-2 mr-1 shrink-0 text-xs whitespace-nowrap tabular-nums"
			>
				{count}
			</span>
			{/* Inside a page, a view's controls show on hover like Notion's, so a dashboard of views stays calm */}
			<div
				className={cn(
					'flex shrink-0 items-center gap-1',
					isCompact &&
						'opacity-0 transition-opacity duration-150 group-hover/embed:opacity-100 focus-within:opacity-100 has-[[data-popup-open]]:opacity-100'
				)}
			>
				<Popover open={isFilterOpen} onOpenChange={setIsFilterOpen}>
					<PopoverTrigger
						render={
							<Button
								variant="ghost"
								intent={activeFilters > 0 ? 'accent' : 'neutral'}
								className="shrink-0"
							/>
						}
					>
						<ListFilter />
						{activeFilters > 0
							? `${activeFilters} ${activeFilters === 1 ? 'filter' : 'filters'}`
							: 'Filter'}
					</PopoverTrigger>
					<PopoverContent align="end">
						<FilterEditor views={views} properties={properties} schemas={schemas} />
					</PopoverContent>
				</Popover>
				<Popover>
					<PopoverTrigger
						render={
							<Button
								variant="ghost"
								intent={activeSorts > 0 ? 'accent' : 'neutral'}
								className="shrink-0"
							/>
						}
					>
						<ArrowDownUp />
						{activeSorts > 0 ? `${activeSorts} ${activeSorts === 1 ? 'sort' : 'sorts'}` : 'Sort'}
					</PopoverTrigger>
					<PopoverContent align="end">
						<SortEditor views={views} properties={properties} />
					</PopoverContent>
				</Popover>
				<Popover>
					<PopoverTrigger
						render={
							<IconButton
								label={view.groupBy != null ? `Grouped by ${view.groupBy.property}` : 'Group'}
								intent={view.groupBy != null ? 'accent' : 'neutral'}
							/>
						}
					>
						<Rows3 />
					</PopoverTrigger>
					<PopoverContent align="end" className="w-64">
						<GroupEditor views={views} properties={properties} />
					</PopoverContent>
				</Popover>
				<Popover>
					<PopoverTrigger
						render={
							<IconButton
								label="Properties"
								intent={view.columns != null && !canEditViews ? 'accent' : 'neutral'}
							/>
						}
					>
						<Settings2 />
					</PopoverTrigger>
					<PopoverContent align="end" className="w-64">
						<ColumnsEditor views={views} properties={properties} />
					</PopoverContent>
				</Popover>
				{trailing != null ? (
					<div className="ml-1 flex shrink-0 items-center gap-1">{trailing}</div>
				) : null}
			</div>
		</div>
	);
};

interface TViewBarProps {
	views: TViews;
	/** The database's properties and the reverse sides other databases add */
	properties: TProperty[];
	schemas: ReadonlyMap<string, TDatabaseSchema>;
	/** Rows shown, such as "12" or "3 of 12" */
	count: string;
	/** The count in words, for screen readers and tests */
	countLabel: string;
	isFilterOpen: boolean;
	setIsFilterOpen: (isOpen: boolean) => void;
	/** Before the tabs, such as an embedded view's database */
	leading?: React.ReactNode;
	/** Whether views can be added, renamed and deleted here; an embedded view only picks one */
	canEditViews?: boolean;
	/** A 36px bar for a view inside a page */
	isCompact?: boolean;
	/** After the view's settings, such as the New button */
	trailing?: React.ReactNode;
}

// Capy's tabs: ghost buttons, the shown one marked `data-selected`
const TAB = buttonVariants({ variant: 'ghost', size: 'sm' });

// In the order Notion offers them
const LAYOUTS: { type: TViewType; label: string; icon: React.FC<{ className?: string }> }[] = [
	{ type: 'table', label: 'Table', icon: Table2 },
	{ type: 'board', label: 'Board', icon: SquareKanban },
	{ type: 'list', label: 'List', icon: List },
	{ type: 'gallery', label: 'Gallery', icon: LayoutGrid }
];

/**
 * `view` in another layout. A board gets its columns' property written, the one it shows by default, like
 * Notion's new board.
 */
function withLayout(view: TView, type: TViewType, properties: TProperty[]): TView {
	const next: TView = { ...view, type: type === 'table' ? undefined : type };
	return type === 'board' ? layoutView(next, properties) : next;
}

/** The shown view's layouts, which switch it, like the Layout part of Notion's view menu */
const LayoutChoice: React.FC<{ views: TViews; properties: TProperty[] }> = (props) => {
	const { views, properties } = props;
	return (
		<MenuGroup>
			<MenuLabel>Layout</MenuLabel>
			<MenuRadioGroup
				value={views.view.type ?? 'table'}
				onValueChange={(type: TViewType) =>
					views.updateView((v) => withLayout(v, type, properties))
				}
			>
				{LAYOUTS.map((layout) => (
					<MenuRadioItem key={layout.type} value={layout.type} closeOnClick>
						<layout.icon />
						{layout.label}
					</MenuRadioItem>
				))}
			</MenuRadioGroup>
		</MenuGroup>
	);
};

const LayoutIcon: React.FC<{ view: TView }> = (props) => {
	const Icon = LAYOUTS.find((l) => l.type === (props.view.type ?? 'table'))?.icon ?? Table2;
	return <Icon />;
};

// The "+N" button's width and the gap between tabs, for fitting them
const MORE_WIDTH = 44;
const TAB_GAP = 2;

const ViewTabs: React.FC<{ views: TViews; properties: TProperty[]; canEdit: boolean }> = (
	props
) => {
	const { views, properties, canEdit } = props;
	const [renaming, setRenaming] = React.useState<number | null>(null);
	const rowRef = React.useRef<HTMLDivElement>(null);
	const measureRef = React.useRef<HTMLDivElement>(null);
	const [fitCount, setFitCount] = React.useState(views.views.length);
	const names = views.views.map((v) => v.name).join('\u0000');

	// Fits as many tabs as the row has room for, measured from an unseen copy of them
	React.useLayoutEffect(() => {
		const row = rowRef.current;
		const measure = measureRef.current;
		if (row == null || measure == null) {
			return;
		}
		const update = (): void => {
			const widths = Array.from(measure.children, (child) => (child as HTMLElement).offsetWidth);
			const available = row.clientWidth - (canEdit ? 24 + TAB_GAP : 0);
			let used = 0;
			let count = 0;
			for (const width of widths) {
				const isLast = count === widths.length - 1;
				if (used + width + (isLast ? 0 : MORE_WIDTH + TAB_GAP) > available) {
					break;
				}
				used += width + TAB_GAP;
				count++;
			}
			setFitCount(Math.max(1, count));
		};
		update();
		const observer = new ResizeObserver(update);
		observer.observe(row);
		return () => observer.disconnect();
	}, [names, canEdit]);

	// The shown view always has a tab: it takes the last place that fits
	const indexes = views.views.map((_view, i) => i);
	const shown =
		views.activeIndex < fitCount
			? indexes.slice(0, fitCount)
			: [...indexes.slice(0, fitCount - 1), views.activeIndex];
	const hidden = indexes.filter((i) => !shown.includes(i));

	return (
		<div ref={rowRef} className="relative flex min-w-0 flex-1 items-center gap-0.5 overflow-hidden">
			<div
				ref={measureRef}
				aria-hidden
				className="pointer-events-none invisible absolute top-0 left-0 flex h-0 gap-0.5 overflow-hidden"
			>
				{views.views.map((view, i) => {
					return (
						<span key={view.name} className={TAB}>
							<LayoutIcon view={view} />
							{view.name}
							{i === views.activeIndex ? <ChevronDown className="size-(--icon-xs)" /> : null}
						</span>
					);
				})}
			</div>
			{shown.map((i) => {
				const view = views.views[i];
				if (view == null) {
					return null;
				}
				const isActive = i === views.activeIndex;
				if (renaming === i) {
					return (
						<input
							key={view.name}
							autoFocus
							defaultValue={view.name}
							aria-label="View name"
							onFocus={(e) => e.currentTarget.select()}
							onBlur={(e) => {
								views.renameView(i, e.currentTarget.value);
								setRenaming(null);
							}}
							onKeyDown={(e) => {
								if (e.key === 'Enter') {
									e.currentTarget.blur();
								}
								if (e.key === 'Escape') {
									setRenaming(null);
								}
							}}
							data-selected=""
							className={cn(TAB, 'w-32')}
						/>
					);
				}
				if (isActive && !canEdit) {
					// An embedded view switches only its layout, which its block keeps
					return (
						<Menu key={view.name}>
							<MenuTrigger data-selected="" className={cn(TAB, 'min-w-0')}>
								<LayoutIcon view={view} />
								<span className="truncate">{view.name}</span>
								<ChevronDown className="text-muted-foreground-3 size-(--icon-xs)" />
							</MenuTrigger>
							<MenuContent>
								<LayoutChoice views={views} properties={properties} />
							</MenuContent>
						</Menu>
					);
				}
				if (!isActive) {
					return (
						<button
							key={view.name}
							type="button"
							data-selected={isActive ? '' : undefined}
							aria-pressed={isActive}
							onClick={() => views.select(view.name)}
							className={cn(TAB, 'min-w-0')}
						>
							<LayoutIcon view={view} />
							<span className="truncate">{view.name}</span>
						</button>
					);
				}
				// The shown view opens its menu, like Notion
				return (
					<Menu key={view.name}>
						<MenuTrigger data-selected="" className={cn(TAB, 'min-w-0')}>
							<LayoutIcon view={view} />
							<span className="truncate">{view.name}</span>
							<ChevronDown className="text-muted-foreground-3 size-(--icon-xs)" />
						</MenuTrigger>
						<MenuContent>
							<LayoutChoice views={views} properties={properties} />
							<MenuSeparator />
							<MenuItem onClick={() => setRenaming(views.activeIndex)}>
								<Pencil />
								Rename
							</MenuItem>
							<MenuItem
								onClick={() => views.addView({ ...views.view, name: `${views.view.name} copy` })}
							>
								<Copy />
								Duplicate
							</MenuItem>
							<MenuSeparator />
							<MenuItem
								intent="danger"
								disabled={views.views.length <= 1}
								onClick={() => views.removeView(views.activeIndex)}
							>
								<Trash2 />
								Delete view
							</MenuItem>
						</MenuContent>
					</Menu>
				);
			})}
			{hidden.length > 0 ? (
				<Menu>
					<MenuTrigger
						aria-label={`${hidden.length} more views`}
						className={cn(TAB, 'text-muted-foreground-2 shrink-0')}
					>
						+{hidden.length}
						<ChevronDown className="text-muted-foreground-3 size-(--icon-xs)" />
					</MenuTrigger>
					<MenuContent>
						{hidden.map((i) => {
							const view = views.views[i];
							if (view == null) {
								return null;
							}
							return (
								<MenuItem key={view.name} onClick={() => views.select(view.name)}>
									<LayoutIcon view={view} />
									{view.name}
								</MenuItem>
							);
						})}
					</MenuContent>
				</Menu>
			) : null}
			{canEdit ? (
				// Like Notion's "+", which asks for the layout first and names the view after it
				<Menu>
					<MenuTrigger render={<IconButton label="Add a view" size="xs" className="shrink-0" />}>
						<Plus />
					</MenuTrigger>
					<MenuContent>
						<MenuGroup>
							<MenuLabel>Add a view</MenuLabel>
							{LAYOUTS.map((layout) => (
								<MenuItem
									key={layout.type}
									onClick={() => {
										views.addView(
											withLayout({ ...DEFAULT_VIEW, name: layout.label }, layout.type, properties)
										);
										setRenaming(views.views.length);
									}}
								>
									<layout.icon />
									{layout.label}
								</MenuItem>
							))}
						</MenuGroup>
					</MenuContent>
				</Menu>
			) : null}
		</div>
	);
};

/** Sorts of the shown view; later sorts order rows the earlier ones leave tied */
export const SortEditor: React.FC<{ views: TViews; properties: TProperty[] }> = (props) => {
	const { views, properties } = props;
	const { sorts } = views.view;
	const setSorts = (next: TSort[]): void => views.updateView((v) => ({ ...v, sorts: next }));
	const names = [TITLE, ...properties.map((p) => p.name)];
	const unused = names.find((name) => !sorts.some((s) => s.property === name));

	return (
		// Room for a sort's fields once there is one; until then only as wide as its button
		<div className={cn('flex flex-col gap-1', sorts.length > 0 && 'w-[344px]')}>
			{sorts.map((sort, i) => (
				<div key={sort.property} className="flex items-center gap-1">
					<Select
						value={sort.property}
						options={[
							...(names.includes(sort.property)
								? []
								: [{ value: sort.property, label: `${sort.property} (removed)` }]),
							...names.map((name) => ({ value: name, label: name }))
						]}
						onValueChange={(name) =>
							setSorts(sorts.map((s, j) => (j === i ? { ...s, property: name } : s)))
						}
						className="w-32"
					/>
					<Select
						value={sort.descending ? 'descending' : 'ascending'}
						options={SORT_DIRECTIONS}
						onValueChange={(direction) =>
							setSorts(
								sorts.map((s, j) =>
									j === i ? { ...s, descending: direction === 'descending' } : s
								)
							)
						}
						className="w-28"
					/>
					<span className="flex-1" />
					<IconButton
						label="Remove sort"
						size="xs"
						onClick={() => setSorts(sorts.filter((_s, j) => j !== i))}
					>
						<X />
					</IconButton>
				</div>
			))}
			<Button
				variant="ghost"
				size="xs"
				className="justify-start"
				disabled={unused == null}
				onClick={() =>
					unused != null && setSorts([...sorts, { property: unused, descending: false }])
				}
			>
				<Plus />
				Add a sort
			</Button>
		</div>
	);
};

const SORT_DIRECTIONS = [
	{ value: 'ascending', label: 'Ascending' },
	{ value: 'descending', label: 'Descending' }
] as const;

const NO_GROUP = '\u0000none';

/** Group rows by a select, status, multi-select, relation or checkbox, in option order */
export const GroupEditor: React.FC<{ views: TViews; properties: TProperty[] }> = (props) => {
	const { views, properties } = props;
	const { groupBy } = views.view;
	const options = properties.filter((p) => GROUP_TYPES.has(p.type));
	// A board's columns are its groups, so it always groups by something
	const isBoard = views.view.type === 'board';
	return (
		<div className="flex flex-col gap-1">
			<div className="flex items-center gap-2">
				<span className="text-muted-foreground-2 w-20 shrink-0 px-1 text-xs">Group by</span>
				<Select
					value={groupBy?.property ?? NO_GROUP}
					label="Group by"
					options={[
						...(isBoard ? [] : [{ value: NO_GROUP, label: 'None' }]),
						...options.map((p) => ({ value: p.name, label: p.name }))
					]}
					onValueChange={(name) =>
						views.updateView((v) => {
							if (name === NO_GROUP) {
								const { groupBy: _removed, ...rest } = v;
								return rest;
							}
							return {
								...v,
								groupBy: { property: name, hideEmpty: v.groupBy?.hideEmpty ?? false }
							};
						})
					}
					className="min-w-0 flex-1"
				/>
			</div>
			<label
				className={cn(
					'text-foreground flex h-7 items-center gap-2 px-1 text-sm',
					groupBy == null && 'opacity-55'
				)}
			>
				<span className="flex-1">Hide empty groups</span>
				<Switch
					checked={groupBy?.hideEmpty ?? false}
					disabled={groupBy == null}
					onCheckedChange={(hideEmpty) =>
						views.updateView((v) =>
							v.groupBy == null ? v : { ...v, groupBy: { ...v.groupBy, hideEmpty } }
						)
					}
				/>
			</label>
		</div>
	);
};

const ROW_HEIGHT = 28;

/**
 * Which properties the view shows and in what order, like Notion's Properties menu. Shown ones are dragged by
 * their handle to reorder.
 */
export const ColumnsEditor: React.FC<{ views: TViews; properties: TProperty[] }> = (props) => {
	const { views, properties } = props;
	const shown = shownProperties(views.view, properties);
	const hidden = properties.filter((p) => !shown.includes(p));
	const [drag, setDrag] = React.useState<{ from: number; to: number; startY: number } | null>(null);
	const setColumns = (columns: string[]): void => views.updateView((v) => ({ ...v, columns }));
	const names = shown.map((p) => p.name);
	// Columns naming no property, such as after a rename outside Kioku; the title shows anyway
	const unknown = (views.view.columns ?? []).filter(
		(name) => name !== 'Name' && !properties.some((p) => p.name === name)
	);

	const ordered = [...shown];
	if (drag != null) {
		const [moved] = ordered.splice(drag.from, 1);
		if (moved != null) {
			ordered.splice(drag.to, 0, moved);
		}
	}

	const row = 'text-foreground flex h-7 items-center gap-2 rounded-md px-1 text-sm';
	return (
		<div className="flex flex-col">
			{unknown.length > 0 ? (
				<p
					role="note"
					className="text-muted-foreground-1 flex items-start gap-1.5 px-1 pt-0.5 pb-1.5 text-xs leading-snug"
				>
					<TriangleAlert className="text-attention mt-px size-3 shrink-0" />
					<span>
						{unknown.length === 1 ? 'No property is named ' : 'No properties are named '}
						{unknown.map((name) => `“${name}”`).join(', ')}, so{' '}
						{unknown.length === 1 ? 'it doesn’t show' : 'they don’t show'}.
					</span>
				</p>
			) : null}
			<div className="flex items-center">
				<PopoverLabel className="flex-1">Shown</PopoverLabel>
				<Button variant="ghost" size="xs" disabled={!shown.length} onClick={() => setColumns([])}>
					Hide all
				</Button>
			</div>
			{ordered.map((property, i) => (
				<div
					key={property.name}
					className={cn(row, drag?.to === i && 'bg-popover-hover')}
					style={{ height: ROW_HEIGHT }}
				>
					<span
						aria-label={`Move ${property.name}`}
						className="text-icon-muted flex cursor-grab touch-none items-center active:cursor-grabbing"
						onPointerDown={(e) => {
							e.currentTarget.setPointerCapture(e.pointerId);
							setDrag({ from: i, to: i, startY: e.clientY });
						}}
						onPointerMove={(e) => {
							if (drag != null) {
								const offset = Math.round((e.clientY - drag.startY) / ROW_HEIGHT);
								const to = Math.max(0, Math.min(shown.length - 1, drag.from + offset));
								if (to !== drag.to) {
									setDrag({ ...drag, to });
								}
							}
						}}
						onPointerUp={() => {
							if (drag != null && drag.to !== drag.from) {
								setColumns(ordered.map((p) => p.name));
							}
							setDrag(null);
						}}
						onPointerCancel={() => setDrag(null)}
					>
						<GripVertical className="size-3.5" />
					</span>
					<PropertyIcon property={property} />
					<span className="flex-1 truncate">{property.name}</span>
					<IconButton
						label={`Hide ${property.name}`}
						size="2xs"
						onClick={() => setColumns(names.filter((n) => n !== property.name))}
					>
						<Eye />
					</IconButton>
				</div>
			))}
			{hidden.length > 0 ? (
				<>
					<div className="mt-2 flex items-center">
						<PopoverLabel className="flex-1">Hidden</PopoverLabel>
						<Button
							variant="ghost"
							size="xs"
							onClick={() => setColumns(properties.map((p) => p.name))}
						>
							Show all
						</Button>
					</div>
					{hidden.map((property) => (
						<div key={property.name} className={row}>
							<span className="w-3.5" />
							<PropertyIcon property={property} />
							<span className="text-muted-foreground-1 flex-1 truncate">{property.name}</span>
							<IconButton
								label={`Show ${property.name}`}
								size="2xs"
								onClick={() => setColumns([...names, property.name])}
							>
								<EyeOff />
							</IconButton>
						</div>
					))}
				</>
			) : null}
		</div>
	);
};
