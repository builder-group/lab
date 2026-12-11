import React from 'react';
import {
	ArrowDownIcon,
	ArrowDownUpIcon,
	ArrowUpIcon,
	ArrowUpRightIcon,
	Button,
	ChevronDownIcon,
	GripVerticalIcon,
	IconButton,
	ListFilterIcon,
	ListTreeIcon,
	Menu,
	MenuContent,
	MenuItem,
	MenuTrigger,
	MoreHorizontalIcon,
	PlusIcon,
	Popover,
	PopoverContent,
	PopoverTrigger,
	SearchList,
	Select,
	Trash2Icon,
	XIcon
} from '@/components';
import { cn } from '@/lib';
import { opensPage } from '../../workspace';
import {
	columnName,
	columnsOf,
	TITLE,
	type TFilter,
	type TFilterNode,
	type TProperty,
	type TSort,
	type TView
} from '../database';
import type { TViews } from '../properties/PropertyMenu';
import { PropertyIcon } from '../properties/PropertyValue';
import { moved, useReorder } from '../use-reorder';
import { describeFilter } from '../views/describe-view';
import { useToolbarAsk } from '../views/toolbar-request';
import type { TSavedView } from '../views/use-views';
import { pillText } from './filter-words';
import { AdvancedFilterEditor, FilterValueEditor, OperatorSelect } from './FilterEditor';
import {
	advancedRoot,
	countFilters,
	countRules,
	filterType,
	isActive,
	isCondition,
	newFilter,
	savedFilters,
	sortDirections,
	withAdvancedRoot
} from './filters';

/**
 * Which chip's editor is open: `sort`, `advanced`, a filter by its place in the view's filters, or `saved` for those
 * of the saved view a view block shows
 */
export type TOpenChip = 'sort' | 'advanced' | 'saved' | `filter:${number}` | null;

/**
 * The row of chips under a view's tabs, like Notion's: whether it shows, and which chip's editor is open. The
 * toolbar's Filter and Sort show and hide it once there are chips. A view in a page starts with it hidden, like
 * Notion's linked views, so a dashboard shows its rows rather than its rules.
 */
export function useChipBar(isHiddenAtFirst = false): TChipBar {
	const [isHidden, setIsHidden] = React.useState(isHiddenAtFirst);
	const [open, setOpen] = React.useState<TOpenChip>(null);
	return { isHidden, setIsHidden, open, setOpen };
}

export interface TChipBar {
	isHidden: boolean;
	setIsHidden: (isHidden: boolean) => void;
	open: TOpenChip;
	setOpen: (open: TOpenChip) => void;
}

/**
 * Adds a filter on `property` to the shown view and opens its chip, or opens the chip already on it, as Notion
 * does from the property picker and a column's menu
 */
export function openFilterChip(
	views: TViews,
	chips: TChipBar,
	property: string,
	properties: TProperty[]
): void {
	const at = views.view.filters.findIndex((f) => f.property === property);
	if (at < 0) {
		views.updateView((v) => ({ ...v, filters: [...v.filters, newFilter(property, properties)] }));
	}
	chips.setIsHidden(false);
	chips.setOpen(`filter:${at < 0 ? views.view.filters.length : at}`);
}

/**
 * Shows the chips and opens the view's first filter, its simple ones before its advanced one, as Notion's Edit filters
 * does where the filters hide every row
 */
export function openFilters(views: TViews, chips: TChipBar): void {
	const { view } = views;
	const isOwn = view.filters.length > 0 || countRules(view) > 0 || views.saved == null;
	chips.setIsHidden(false);
	chips.setOpen(view.filters.length > 0 ? 'filter:0' : isOwn ? 'advanced' : 'saved');
}

/** Adds an empty advanced filter, or opens the one there */
function openAdvanced(views: TViews, chips: TChipBar, properties: TProperty[]): void {
	if (countRules(views.view) === 0) {
		const first = newFilter(TITLE, properties);
		views.updateView((v) => withAdvancedRoot(v, { conjunction: 'all', items: [first] }));
	}
	chips.setIsHidden(false);
	chips.setOpen('advanced');
}

/** Whether the view has chips to show */
function hasChips(views: TViews): boolean {
	return hasRules(views, 'filter') || hasRules(views, 'sort');
}

/**
 * The toolbar's Filter and Sort, Notion's icons: without chips they open the property picker, with chips they
 * show or hide the chip row, which keeps filtering while hidden
 */
export const FilterSortButtons: React.FC<TFilterSortButtonsProps> = (props) => {
	const { views, properties, chips, toolbarOf } = props;
	const [picking, setPicking] = React.useState<'filter' | 'sort' | null>(null);
	// Asked from ⌘K's Filter…: the chips that filter already, else the picker for a first one
	useToolbarAsk(toolbarOf, 'filter', () => {
		if (hasRules(views, 'filter')) {
			chips.setIsHidden(false);
		} else {
			setPicking('filter');
		}
	});
	const filterRef = React.useRef<HTMLButtonElement>(null);
	const sortRef = React.useRef<HTMLButtonElement>(null);
	// In the accent while the view has a filter or a sort, as Notion's and macOS's active filter button: accent ink is a
	// state, not a fill. A filter shows so from its first rule, which its chip in the row shows too, value or not.
	const isFiltered = hasRules(views, 'filter');
	const isSorted = hasRules(views, 'sort');
	// Each icon shows and hides the row once it has chips of its own kind; until then it asks for a property
	const onClick = (kind: 'filter' | 'sort'): void => {
		if (hasRules(views, kind)) {
			chips.setIsHidden(!chips.isHidden);
			chips.setOpen(null);
		} else {
			setPicking(kind);
		}
	};

	return (
		<>
			<IconButton
				ref={filterRef}
				label="Filter"
				intent={isFiltered ? 'primary' : 'neutral'}
				aria-expanded={picking === 'filter'}
				onClick={() => onClick('filter')}
			>
				<ListFilterIcon />
			</IconButton>
			<IconButton
				ref={sortRef}
				label="Sort"
				intent={isSorted ? 'primary' : 'neutral'}
				aria-expanded={picking === 'sort'}
				onClick={() => onClick('sort')}
			>
				<ArrowDownUpIcon />
			</IconButton>
			<Popover
				open={picking != null}
				opener={picking === 'sort' ? sortRef : filterRef}
				onOpenChange={(isOpen) => !isOpen && setPicking(null)}
			>
				<PopoverContent
					anchor={picking === 'sort' ? sortRef : filterRef}
					// Under the icon from its start, as Notion's
					align="start"
					className="flex w-(--w-menu) flex-col p-0"
				>
					{picking != null ? (
						<RulePicker
							kind={picking}
							views={views}
							properties={properties}
							chips={chips}
							onDone={() => setPicking(null)}
						/>
					) : null}
				</PopoverContent>
			</Popover>
		</>
	);
};

interface TFilterSortButtonsProps {
	views: TViews;
	properties: TProperty[];
	chips: TChipBar;
	/** The database's folder on its own page, whose Filter ⌘K can open, see `askToolbar` */
	toolbarOf?: string;
}

/**
 * The property picker that starts a filter or a sort, Notion's "Filter by…" and "Sort by…": picking adds the rule
 * and opens its chip
 */
export const RulePicker: React.FC<TRulePickerProps> = (props) => {
	const { kind, views, properties, chips, onDone } = props;
	const { view } = views;
	if (kind === 'sort') {
		return (
			<PropertyPicker
				properties={properties}
				view={view}
				placeholder="Sort by…"
				exclude={view.sorts.map((s) => s.property)}
				onPick={(name) => {
					onDone();
					views.updateView((v) => ({
						...v,
						sorts: [...v.sorts, { property: name, descending: false }]
					}));
					chips.setIsHidden(false);
					chips.setOpen('sort');
				}}
			/>
		);
	}
	return (
		<PropertyPicker
			properties={properties}
			view={view}
			placeholder="Filter by…"
			exclude={view.filters.map((f) => f.property)}
			onPick={(name) => {
				onDone();
				openFilterChip(views, chips, name, properties);
			}}
			footer={
				<AdvancedFooter
					onClick={() => {
						onDone();
						openAdvanced(views, chips, properties);
					}}
				/>
			}
		/>
	);
};

interface TRulePickerProps {
	kind: 'filter' | 'sort';
	views: TViews;
	properties: TProperty[];
	chips: TChipBar;
	/** Closes the picker once a rule is added */
	onDone: () => void;
}

/** Whether the view has rules of `kind` with chips, so Filter or Sort shows the chips rather than a picker */
export function hasRules(views: TViews, kind: 'filter' | 'sort'): boolean {
	return kind === 'filter' ? countFilters(views) > 0 : views.view.sorts.length > 0;
}

const AdvancedFooter: React.FC<{ onClick: () => void }> = (props) => (
	<div className="border-separator border-t-[0.5px] p-1">
		<Button variant="ghost" className="w-full justify-start" onClick={props.onClick}>
			<PlusIcon />
			Add advanced filter
		</Button>
	</div>
);

/**
 * A searchable list of the title and the properties with their type icons, like Notion's "Filter by…": in the
 * view's column order, as Notion lists them, the hidden ones after. Without `view`, the properties in their order and
 * without the title, as for Set property on selected rows.
 */
export const PropertyPicker: React.FC<{
	properties: TProperty[];
	view: TView | null;
	placeholder: string;
	exclude?: string[];
	onPick: (name: string) => void;
	footer?: React.ReactNode;
}> = (props) => {
	const { properties, view, placeholder, exclude = [], onPick, footer } = props;
	const [query, setQuery] = React.useState('');
	// Without `columns:`, every layout shows the first properties, so their order lists them however many it shows
	const shown = view?.columns != null ? columnsOf(view.columns, properties) : properties;
	const listed: (TProperty | null)[] =
		view != null ? [null, ...shown, ...properties.filter((p) => !shown.includes(p))] : properties;
	return (
		<>
			<SearchList
				className="max-h-80"
				items={listed
					.filter((p) => !exclude.includes(p?.name ?? TITLE))
					.map((p) => ({
						value: p?.name ?? TITLE,
						label: columnName(p?.name ?? TITLE),
						content: (
							<>
								<PropertyIcon property={p} />
								<span className="truncate">{columnName(p?.name ?? TITLE)}</span>
							</>
						)
					}))}
				query={query}
				onQueryChange={setQuery}
				onSelect={onPick}
				placeholder={placeholder}
				emptyText="No properties"
			/>
			{footer}
		</>
	);
};

/**
 * The pills of the shown view, Notion's: its sorts, the advanced filter and a pill per filter, each one control that
 * opens its editor, then "+ Filter". Filters that filter come first, like Notion's, and in a view block those of the
 * saved view it shows before all, see `SavedFiltersPill`.
 */
export const ChipRow: React.FC<TChipRowProps> = (props) => {
	const { views, properties, chips } = props;
	const { view } = views;
	const [sort] = view.sorts;
	const [isAdding, setIsAdding] = React.useState(false);
	const rules = countRules(view);
	const saved = savedFilters(views);
	if (chips.isHidden || !hasChips(views)) {
		return null;
	}
	const filters = view.filters
		.map((filter, index) => ({ filter, index }))
		.sort((a, b) => Number(isActive(b.filter)) - Number(isActive(a.filter)));
	const openChange = (key: TOpenChip) => (isOpen: boolean) =>
		chips.setOpen(isOpen ? key : chips.open === key ? null : chips.open);

	return (
		<div
			role="toolbar"
			aria-label="Filters and sorts"
			className="flex flex-wrap items-center gap-1.5 py-1.5"
		>
			{view.sorts.length > 0 ? (
				<RulePill
					label={
						sort != null && view.sorts.length === 1
							? columnName(sort.property)
							: `${view.sorts.length} sorts`
					}
					icon={<SortIcon sorts={view.sorts} />}
					isOn
					isOpen={chips.open === 'sort'}
					onOpenChange={openChange('sort')}
					className="w-(--w-popover) p-1"
				>
					<SortEditor views={views} properties={properties} />
				</RulePill>
			) : null}
			{view.sorts.length > 0 && hasRules(views, 'filter') ? (
				<span aria-hidden className="bg-separator mx-0.5 h-4 w-px" />
			) : null}
			{views.saved != null && saved != null ? (
				<SavedFiltersPill
					saved={views.saved}
					filters={[...saved.filters, ...(saved.groups ?? [])]}
					properties={properties}
					isOpen={chips.open === 'saved'}
					onOpenChange={openChange('saved')}
				/>
			) : null}
			{rules > 0 ? (
				<RulePill
					label={rules === 1 ? '1 rule' : `${rules} rules`}
					icon={<ListFilterIcon />}
					isOn
					isOpen={chips.open === 'advanced'}
					onOpenChange={openChange('advanced')}
					className="p-2"
				>
					<AdvancedFilterEditor
						views={views}
						properties={properties}
						onDelete={() => {
							chips.setOpen(null);
							views.updateView((v) => withAdvancedRoot(v, { conjunction: 'all', items: [] }));
						}}
					/>
				</RulePill>
			) : null}
			{filters.map(({ filter, index }) => (
				<FilterPill
					key={`${filter.property}:${index}`}
					filter={filter}
					property={properties.find((p) => p.name === filter.property)}
					properties={properties}
					isOpen={chips.open === `filter:${index}`}
					onOpenChange={openChange(`filter:${index}`)}
					onChange={(next) =>
						views.updateView((v) => ({
							...v,
							filters: v.filters.map((f, i) => (i === index ? next : f))
						}))
					}
					onRemove={() => {
						chips.setOpen(null);
						views.updateView((v) => ({ ...v, filters: v.filters.filter((_f, i) => i !== index) }));
					}}
					onToAdvanced={() => {
						views.updateView((v) => {
							const root = advancedRoot(v);
							const rest = { ...v, filters: v.filters.filter((_f, i) => i !== index) };
							return withAdvancedRoot(rest, { ...root, items: [...root.items, filter] });
						});
						chips.setOpen('advanced');
					}}
				/>
			))}
			<Popover open={isAdding} opener="trigger" onOpenChange={setIsAdding}>
				<PopoverTrigger render={<Button variant="ghost" aria-label="Add a filter" />}>
					<PlusIcon />
					Filter
				</PopoverTrigger>
				<PopoverContent className="flex w-(--w-menu) flex-col p-0">
					<PropertyPicker
						properties={properties}
						view={view}
						placeholder="Filter by…"
						exclude={view.filters.map((f) => f.property)}
						onPick={(name) => {
							setIsAdding(false);
							openFilterChip(views, chips, name, properties);
						}}
						footer={
							<AdvancedFooter
								onClick={() => {
									setIsAdding(false);
									openAdvanced(views, chips, properties);
								}}
							/>
						}
					/>
				</PopoverContent>
			</Popover>
		</div>
	);
};

interface TChipRowProps {
	views: TViews;
	properties: TProperty[];
	chips: TChipBar;
}

const SortIcon: React.FC<{ sorts: TSort[] }> = (props) => {
	const only = props.sorts.length === 1 ? props.sorts[0] : null;
	const Icon = only == null ? ArrowDownUpIcon : only.descending ? ArrowDownIcon : ArrowUpIcon;
	return <Icon />;
};

/*
 * A rule's pill, Notion's: a capsule of the place's control size, the token shape macOS's search fields and Notion
 * give a rule, so it reads apart from the tabs and buttons beside it while sharing their height, text and fills. In
 * the accent's soft tint while it acts on the rows, outlined while it waits for a value, and in gray when it is a saved
 * view's, which a view block can't change.
 */
const PILL = 'max-w-80 rounded-full';

/**
 * One rule as one pill, "↑ Rating ⌄" or "Status: Reading ⌄", whose click opens its editor, `children`, under it
 */
const RulePill: React.FC<TRulePillProps> = (props) => {
	const { label, icon, isOn, isSaved = false, isOpen, onOpenChange, className, children } = props;
	return (
		<Popover open={isOpen} opener="trigger" onOpenChange={onOpenChange}>
			<PopoverTrigger
				render={
					<Button
						variant={isOn || isSaved ? 'soft' : 'outline'}
						intent={isOn ? 'primary' : 'neutral'}
						className={PILL}
					/>
				}
			>
				{icon}
				<span className="truncate">{label}</span>
				<ChevronDownIcon className="size-(--control-mark)" />
			</PopoverTrigger>
			<PopoverContent className={className}>{children}</PopoverContent>
		</Popover>
	);
};

interface TRulePillProps {
	label: string;
	icon: React.ReactNode;
	/** Whether the rule acts on the rows, drawn in the accent */
	isOn: boolean;
	/** Whether it is a saved view's, drawn in gray */
	isSaved?: boolean;
	isOpen: boolean;
	onOpenChange: (isOpen: boolean) => void;
	/** The editor's popover */
	className: string;
	children: React.ReactNode;
}

/**
 * A filter's pill, "Status: Reading ⌄", or "Status ⌄" while it waits for a value, opening Notion's one editor: the
 * property with its condition's "Is ⌄", ⋯ for Delete and Add to advanced filter, and the value.
 */
const FilterPill: React.FC<TFilterPillProps> = (props) => {
	const { filter, property, properties, isOpen, onOpenChange, onChange, onRemove, onToAdvanced } =
		props;
	const type = filterType(filter.property, properties);
	const name = columnName(filter.property);
	const text = pillText(filter, property);

	return (
		<RulePill
			label={text == null ? name : `${name}: ${text}`}
			icon={<PropertyIcon property={property ?? null} className="text-current" />}
			isOn={isActive(filter)}
			isOpen={isOpen}
			onOpenChange={onOpenChange}
			className="flex w-(--w-menu-lg) flex-col p-(--menu-inset)"
		>
			<div className="flex h-(--property-row-h) items-center gap-1 pl-2">
				<span className="text-subtle truncate text-xs">{name}</span>
				{type === 'checkbox' ? (
					<span className="text-subtle text-xs">is</span>
				) : (
					<OperatorSelect
						variant="ghost"
						filter={filter}
						properties={properties}
						onChange={onChange}
					/>
				)}
				<span className="flex-1" />
				<Menu>
					<MenuTrigger render={<IconButton label="Filter options" />}>
						<MoreHorizontalIcon />
					</MenuTrigger>
					<MenuContent align="end">
						<MenuItem intent="error" onClick={onRemove}>
							<Trash2Icon />
							Delete filter
						</MenuItem>
						<MenuItem onClick={onToAdvanced}>
							<ListTreeIcon />
							Add to advanced filter
						</MenuItem>
					</MenuContent>
				</Menu>
			</div>
			<FilterValueEditor
				filter={filter}
				property={property}
				onChange={(value) => onChange({ ...filter, value })}
				onDone={() => onOpenChange(false)}
			/>
		</RulePill>
	);
};

interface TFilterPillProps {
	filter: TFilter;
	property: TProperty | undefined;
	properties: TProperty[];
	isOpen: boolean;
	onOpenChange: (isOpen: boolean) => void;
	onChange: (filter: TFilter) => void;
	onRemove: () => void;
	onToAdvanced: () => void;
}

/**
 * The filters of the saved view a view block shows, as one gray pill before the block's own: "Status: Done", or
 * "Active: 2 filters" by the view's name. Its popover lists them and opens the view, where they change.
 */
const SavedFiltersPill: React.FC<TSavedFiltersPillProps> = (props) => {
	const { saved, filters, properties, isOpen, onOpenChange } = props;
	const [only] = filters;
	if (only == null) {
		return null;
	}
	const property =
		filters.length === 1 && isCondition(only)
			? properties.find((p) => p.name === only.property)
			: undefined;
	const text = filters.length === 1 && isCondition(only) ? pillText(only, property) : null;
	const { name } = saved.view;
	return (
		<RulePill
			label={
				text != null && isCondition(only)
					? `${columnName(only.property)}: ${text}`
					: `${name}: ${filters.length === 1 ? '1 filter' : `${filters.length} filters`}`
			}
			icon={text == null ? <ListFilterIcon /> : <PropertyIcon property={property ?? null} />}
			isOn={false}
			isSaved
			isOpen={isOpen}
			onOpenChange={onOpenChange}
			className="flex w-(--w-menu-lg) flex-col gap-2 p-3"
		>
			<p className="text-subtle text-xs">
				From the view “{name}” of {saved.database}
			</p>
			<ul aria-label="Filters" className="flex flex-col gap-1">
				{filters
					.map((filter) => describeFilter(filter, properties))
					.map((words) => (
						<li key={words} className="text-base-content text-sm">
							{words}
						</li>
					))}
			</ul>
			<Button variant="outline" className="self-start" {...opensPage(saved.open)}>
				<ArrowUpRightIcon />
				Edit in {saved.database}
			</Button>
		</RulePill>
	);
};

interface TSavedFiltersPillProps {
	saved: TSavedView;
	/** The saved view's filters and its advanced filter's groups */
	filters: TFilterNode[];
	properties: TProperty[];
	isOpen: boolean;
	onOpenChange: (isOpen: boolean) => void;
}

const SORT_ROW = 32;

/** The view's sorts in order, dragged by their handle; later sorts order rows the earlier ones leave tied */
const SortEditor: React.FC<{ views: TViews; properties: TProperty[] }> = (props) => {
	const { views, properties } = props;
	const { sorts } = views.view;
	const [isAdding, setIsAdding] = React.useState(false);
	const setSorts = (next: TSort[]): void => views.updateView((v) => ({ ...v, sorts: next }));
	const reorder = useReorder(
		sorts.map((sort) => sort.property),
		(from, to) => setSorts(moved(sorts, from, to))
	);
	const names = [TITLE, ...properties.map((p) => p.name)];

	return (
		<div className="flex flex-col">
			{reorder.order.map((i, at) => {
				const sort = sorts[i];
				if (sort == null) {
					return null;
				}
				const [ascending, descending] = sortDirections(filterType(sort.property, properties));
				return (
					<div
						key={sort.property}
						data-reorder-row=""
						style={{ height: SORT_ROW }}
						className={cn(
							'flex items-center gap-1 rounded px-1',
							reorder.target === at && 'bg-fill-hover'
						)}
					>
						<span
							aria-label={`Move ${columnName(sort.property)}`}
							className="text-faint flex cursor-grab touch-none items-center active:cursor-grabbing"
							{...reorder.handle(i)}
						>
							<GripVerticalIcon className="size-icon-sm" />
						</span>
						<Select
							kind="dropdown"
							value={sort.property}
							label="Sort property"
							options={[
								...(names.includes(sort.property)
									? []
									: [{ value: sort.property, label: `${sort.property} (removed)` }]),
								...names.map((name) => ({ value: name, label: columnName(name) }))
							]}
							onValueChange={(name) =>
								setSorts(sorts.map((s, j) => (j === i ? { ...s, property: name } : s)))
							}
							className="w-36"
						/>
						<Select
							kind="dropdown"
							value={sort.descending ? 'descending' : 'ascending'}
							label="Sort direction"
							options={[
								{ value: 'ascending', label: ascending },
								{ value: 'descending', label: descending }
							]}
							onValueChange={(direction) =>
								setSorts(
									sorts.map((s, j) =>
										j === i ? { ...s, descending: direction === 'descending' } : s
									)
								)
							}
							className="min-w-0 flex-1"
						/>
						<IconButton
							label={`Remove sort on ${columnName(sort.property)}`}
							onClick={() => setSorts(sorts.filter((_s, j) => j !== i))}
						>
							<XIcon />
						</IconButton>
					</div>
				);
			})}
			<div className="mt-1 flex items-center">
				<Popover open={isAdding} opener="trigger" onOpenChange={setIsAdding}>
					<PopoverTrigger render={<Button variant="ghost" />}>
						<PlusIcon />
						Add sort
					</PopoverTrigger>
					<PopoverContent className="flex w-(--w-menu) flex-col p-0">
						<PropertyPicker
							properties={properties}
							view={views.view}
							placeholder="Search for a property…"
							exclude={sorts.map((s) => s.property)}
							onPick={(name) => {
								setIsAdding(false);
								setSorts([...sorts, { property: name, descending: false }]);
							}}
						/>
					</PopoverContent>
				</Popover>
				<span className="flex-1" />
				<Button variant="ghost" intent="error" onClick={() => setSorts([])}>
					<Trash2Icon />
					Delete sort
				</Button>
			</div>
		</div>
	);
};
