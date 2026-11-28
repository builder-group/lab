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
	Table2,
	Trash2,
	TriangleAlert,
	X
} from 'lucide-react';
import React from 'react';
import {
	Button,
	IconButton,
	Menu,
	MenuCheckboxItem,
	MenuContent,
	MenuGroup,
	MenuItem,
	MenuLabel,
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
	GROUP_TYPES,
	shownProperties,
	TITLE,
	type TDatabaseSchema,
	type TProperty,
	type TSort,
	type TViewType
} from './database';
import { FilterEditor } from './FilterEditor';
import { countConditions } from './filters';
import type { TViews } from './PropertyMenu';
import { PropertyIcon } from './PropertyValue';

/**
 * View tabs on the left; the row count, Filter, Sort, Group and Properties for the shown view on the right,
 * like Notion
 */
export const ViewBar: React.FC<TViewBarProps> = (props) => {
	const { views, properties, schemas, count, countLabel, isFilterOpen, setIsFilterOpen, trailing } =
		props;
	const { view } = views;
	const activeFilters = countConditions(view);
	const activeSorts = view.sorts.length;
	const active = 'text-primary-ink hover:text-primary-ink data-popup-open:text-primary-ink';

	return (
		<div className="border-border-2 flex h-10 items-center gap-1 border-b-[0.5px]">
			<ViewTabs views={views} />
			<span className="flex-1" />
			<span aria-label={countLabel} className="text-muted-foreground-2 mr-1 text-xs tabular-nums">
				{count}
			</span>
			<Popover open={isFilterOpen} onOpenChange={setIsFilterOpen}>
				<PopoverTrigger render={<Button className={cn(activeFilters > 0 && active)} />}>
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
				<PopoverTrigger render={<Button className={cn(activeSorts > 0 && active)} />}>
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
							className={cn(view.groupBy != null && active)}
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
				<PopoverTrigger render={<IconButton label="Properties" />}>
					<Settings2 />
				</PopoverTrigger>
				<PopoverContent align="end" className="w-64">
					<ColumnsEditor views={views} properties={properties} />
				</PopoverContent>
			</Popover>
			{trailing != null ? <div className="ml-1">{trailing}</div> : null}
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
	/** After the view's settings, such as the New button */
	trailing?: React.ReactNode;
}

const TAB =
	'flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium whitespace-nowrap transition-colors duration-100 [&_svg]:size-3.5 [&_svg]:shrink-0';

const LAYOUTS: { type: TViewType; label: string; icon: React.FC<{ className?: string }> }[] = [
	{ type: 'table', label: 'Table', icon: Table2 },
	{ type: 'list', label: 'List', icon: List },
	{ type: 'gallery', label: 'Gallery', icon: LayoutGrid }
];

const ViewTabs: React.FC<{ views: TViews }> = (props) => {
	const { views } = props;
	const [renaming, setRenaming] = React.useState<number | null>(null);

	return (
		<div className="flex min-w-0 [scrollbar-width:none] items-center gap-0.5 overflow-x-auto">
			{views.views.map((view, i) => {
				const isActive = i === views.activeIndex;
				const Icon = LAYOUTS.find((l) => l.type === (view.type ?? 'table'))?.icon ?? Table2;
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
							className={cn(TAB, 'text-foreground bg-secondary w-32')}
						/>
					);
				}
				if (!isActive) {
					return (
						<button
							key={view.name}
							type="button"
							onClick={() => views.select(view.name)}
							className={cn(TAB, 'text-muted-foreground-2 hover:bg-secondary hover:text-foreground')}
						>
							<Icon className="text-icon-muted" />
							{view.name}
						</button>
					);
				}
				// The shown view opens its menu, like Notion
				return (
					<Menu key={view.name}>
						<MenuTrigger className={cn(TAB, 'bg-secondary text-foreground')}>
							<Icon className="text-icon-muted" />
							{view.name}
							<ChevronDown className="text-icon-muted size-3!" />
						</MenuTrigger>
						<MenuContent>
							<MenuGroup>
								<MenuLabel>Layout</MenuLabel>
								{LAYOUTS.map((layout) => (
									<MenuCheckboxItem
										key={layout.type}
										closeOnClick
										checked={(view.type ?? 'table') === layout.type}
										onCheckedChange={() =>
											views.updateView((v) => ({
												...v,
												type: layout.type === 'table' ? undefined : layout.type
											}))
										}
									>
										<layout.icon />
										{layout.label}
									</MenuCheckboxItem>
								))}
							</MenuGroup>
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
								variant="danger"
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
			<IconButton
				label="Add a view"
				size="xs"
				onClick={() => {
					views.addView();
					setRenaming(views.views.length);
				}}
			>
				<Plus />
			</IconButton>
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
		<div className={cn('flex flex-col gap-1 p-1', sorts.length > 0 && 'w-[352px]')}>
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
	return (
		<div className="flex flex-col gap-1 p-1">
			<div className="flex items-center gap-2">
				<span className="text-muted-foreground-2 w-20 shrink-0 px-1 text-xs">Group by</span>
				<Select
					value={groupBy?.property ?? NO_GROUP}
					label="Group by"
					options={[
						{ value: NO_GROUP, label: 'None' },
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
		<div className="flex flex-col p-1">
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
				<Button size="xs" disabled={!shown.length} onClick={() => setColumns([])}>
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
						<Button size="xs" onClick={() => setColumns(properties.map((p) => p.name))}>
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
