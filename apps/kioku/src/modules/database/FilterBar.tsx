import React from 'react';
import {
	ArrowDownIcon,
	ArrowDownUpIcon,
	ArrowUpIcon,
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
import {
	conditionsFor,
	TITLE,
	type TFilter,
	type TProperty,
	type TSort,
	type TView
} from './database';
import { filterValueText } from './describe-view';
import { AdvancedFilterEditor, FilterValueEditor, OperatorSelect } from './FilterEditor';
import {
	advancedRoot,
	countRules,
	filterType,
	isActive,
	needsValue,
	newFilter,
	sortDirections,
	withAdvancedRoot
} from './filters';
import type { TViews } from './PropertyMenu';
import { PropertyIcon } from './PropertyValue';
import { moved, useReorder } from './use-reorder';

/** Which chip's editor is open: `sort`, `advanced`, or a filter by its place in the view's filters */
export type TOpenChip = 'sort' | 'advanced' | `filter:${number}` | null;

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
export function hasChips(view: TView): boolean {
	return view.filters.length > 0 || view.sorts.length > 0 || countRules(view) > 0;
}

/**
 * The toolbar's Filter and Sort, Notion's icons: without chips they open the property picker, with chips they
 * show or hide the chip row, which keeps filtering while hidden
 */
export const FilterSortButtons: React.FC<TFilterSortButtonsProps> = (props) => {
	const { views, properties, chips } = props;
	const { view } = views;
	const [picking, setPicking] = React.useState<'filter' | 'sort' | null>(null);
	const filterRef = React.useRef<HTMLButtonElement>(null);
	const sortRef = React.useRef<HTMLButtonElement>(null);
	const isFiltered = view.filters.some(isActive) || countRules(view) > 0;
	const isSorted = view.sorts.length > 0;
	// Each icon shows and hides the row once it has chips of its own kind; until then it asks for a property
	const onClick = (kind: 'filter' | 'sort'): void => {
		if (hasRules(view, kind)) {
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
				intent={isFiltered ? 'accent' : 'neutral'}
				aria-expanded={picking === 'filter'}
				onClick={() => onClick('filter')}
			>
				<ListFilterIcon />
			</IconButton>
			<IconButton
				ref={sortRef}
				label="Sort"
				intent={isSorted ? 'accent' : 'neutral'}
				aria-expanded={picking === 'sort'}
				onClick={() => onClick('sort')}
			>
				<ArrowDownUpIcon />
			</IconButton>
			<Popover open={picking != null} onOpenChange={(isOpen) => !isOpen && setPicking(null)}>
				<PopoverContent
					anchor={picking === 'sort' ? sortRef : filterRef}
					align="end"
					className="flex w-64 flex-col p-0"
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
export function hasRules(view: TView, kind: 'filter' | 'sort'): boolean {
	return kind === 'filter'
		? view.filters.length > 0 || countRules(view) > 0
		: view.sorts.length > 0;
}

const AdvancedFooter: React.FC<{ onClick: () => void }> = (props) => (
	<div className="border-border-1 border-t-[0.5px] p-1">
		<Button variant="ghost" size="xs" className="w-full justify-start" onClick={props.onClick}>
			<PlusIcon />
			Add advanced filter
		</Button>
	</div>
);

/** A searchable list of the title and the properties with their type icons, like Notion's "Filter by…" */
const PropertyPicker: React.FC<{
	properties: TProperty[];
	placeholder: string;
	exclude: string[];
	onPick: (name: string) => void;
	footer?: React.ReactNode;
}> = (props) => {
	const { properties, placeholder, exclude, onPick, footer } = props;
	const [query, setQuery] = React.useState('');
	// The title first, then the rest by name, as Notion lists them
	const listed: (TProperty | null)[] = [
		null,
		...[...properties].sort((a, b) => a.name.localeCompare(b.name))
	];
	return (
		<>
			<SearchList
				className="max-h-80"
				items={listed
					.filter((p) => !exclude.includes(p?.name ?? TITLE))
					.map((p) => ({
						value: p?.name ?? TITLE,
						label: p?.name ?? TITLE,
						content: (
							<>
								<PropertyIcon property={p} />
								<span className="truncate">{p?.name ?? TITLE}</span>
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

// Notion's chip: a 24px pill, blue while it filters, grey while it waits for a value
const CHIP =
	'inline-flex h-6 max-w-72 shrink-0 items-center gap-1 rounded-full px-2 text-sm transition-colors duration-100 outline-none focus-visible:outline-ring-inset';
const CHIP_ACTIVE = 'bg-primary-soft text-primary-ink hover:bg-(--primary-soft-hover)';
const CHIP_IDLE = 'bg-secondary text-muted-foreground-1 hover:bg-secondary-hover';

/**
 * The chips of the shown view: its sorts, the advanced filter, a chip per filter with its own editor, and
 * "+ Filter". Filters that filter come first, like Notion's.
 */
export const ChipRow: React.FC<TChipRowProps> = (props) => {
	const { views, properties, chips } = props;
	const { view } = views;
	const [isAdding, setIsAdding] = React.useState(false);
	const rules = countRules(view);
	if (chips.isHidden || !hasChips(view)) {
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
				<Popover open={chips.open === 'sort'} onOpenChange={openChange('sort')}>
					<PopoverTrigger className={cn(CHIP, CHIP_ACTIVE)}>
						<SortIcon sorts={view.sorts} />
						<span className="truncate">
							{view.sorts.length === 1 ? view.sorts[0]?.property : `${view.sorts.length} sorts`}
						</span>
						<ChevronDownIcon className="size-3 shrink-0" />
					</PopoverTrigger>
					<PopoverContent className="w-[380px] p-1">
						<SortEditor views={views} properties={properties} />
					</PopoverContent>
				</Popover>
			) : null}
			{view.sorts.length > 0 && (rules > 0 || filters.length > 0) ? (
				<span aria-hidden className="bg-border-2 mx-0.5 h-4 w-px" />
			) : null}
			{rules > 0 ? (
				<Popover open={chips.open === 'advanced'} onOpenChange={openChange('advanced')}>
					<PopoverTrigger className={cn(CHIP, CHIP_ACTIVE)}>
						<ListFilterIcon className="size-3.5 shrink-0" />
						{rules === 1 ? '1 rule' : `${rules} rules`}
						<ChevronDownIcon className="size-3 shrink-0" />
					</PopoverTrigger>
					<PopoverContent className="p-2">
						<AdvancedFilterEditor
							views={views}
							properties={properties}
							onDelete={() => {
								chips.setOpen(null);
								views.updateView((v) => withAdvancedRoot(v, { conjunction: 'all', items: [] }));
							}}
						/>
					</PopoverContent>
				</Popover>
			) : null}
			{filters.map(({ filter, index }) => (
				<FilterChip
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
			<Popover open={isAdding} onOpenChange={setIsAdding}>
				<PopoverTrigger
					aria-label="Add a filter"
					className={cn(CHIP, 'text-muted-foreground-2 hover:bg-secondary hover:text-foreground')}
				>
					<PlusIcon className="size-3.5 shrink-0" />
					Filter
				</PopoverTrigger>
				<PopoverContent className="flex w-64 flex-col p-0">
					<PropertyPicker
						properties={properties}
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
	return <Icon className="size-3.5 shrink-0" />;
};

/** A filter's chip, "Status: Done, Doing", which opens its condition and value like Notion's */
const FilterChip: React.FC<TFilterChipProps> = (props) => {
	const { filter, property, properties, isOpen, onOpenChange, onChange, onRemove, onToAdvanced } =
		props;
	const active = isActive(filter);
	const type = filterType(filter.property, properties);
	const condition = conditionsFor(type).find((c) => c.op === filter.op);
	const isNumber = type === 'number' || type === 'rollup' || type === 'formula';
	// "Status: Done", "Tags: Contains Design", "Score ≥ 5", "Due: This week", "Notes: Is empty"
	const words = !active
		? ''
		: !needsValue(filter.op)
			? `: ${condition?.label ?? ''}`
			: isNumber
				? ` ${condition?.label ?? '='} ${filterValueText(filter, property)}`
				: filter.op === 'is' || filter.op === 'within' || filter.op === 'in_group'
					? `: ${filterValueText(filter, property)}`
					: `: ${condition?.label ?? ''} ${filterValueText(filter, property)}`;

	return (
		<Popover open={isOpen} onOpenChange={onOpenChange}>
			<PopoverTrigger className={cn(CHIP, active ? CHIP_ACTIVE : CHIP_IDLE)}>
				<PropertyIcon property={property ?? null} className="text-current" />
				<span className="truncate">
					{filter.property}
					{words}
				</span>
				<ChevronDownIcon className="size-3 shrink-0" />
			</PopoverTrigger>
			<PopoverContent className="flex w-72 flex-col p-1">
				<div className="flex h-7 items-center gap-1 pl-2">
					<span className="text-muted-foreground-2 truncate text-xs">{filter.property}</span>
					{type === 'checkbox' ? (
						<span className="text-muted-foreground-2 text-xs">is</span>
					) : (
						<OperatorSelect
							variant="ghost"
							size="xs"
							filter={filter}
							properties={properties}
							onChange={onChange}
							className="text-muted-foreground-1 w-auto text-xs"
						/>
					)}
					<span className="flex-1" />
					<Menu>
						<MenuTrigger render={<IconButton label="Filter options" size="xs" />}>
							<MoreHorizontalIcon />
						</MenuTrigger>
						<MenuContent align="end">
							<MenuItem intent="danger" onClick={onRemove}>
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
			</PopoverContent>
		</Popover>
	);
};

interface TFilterChipProps {
	filter: TFilter;
	property: TProperty | undefined;
	properties: TProperty[];
	isOpen: boolean;
	onOpenChange: (isOpen: boolean) => void;
	onChange: (filter: TFilter) => void;
	onRemove: () => void;
	onToAdvanced: () => void;
}

const SORT_ROW = 32;

/** The view's sorts in order, dragged by their handle; later sorts order rows the earlier ones leave tied */
export const SortEditor: React.FC<{ views: TViews; properties: TProperty[] }> = (props) => {
	const { views, properties } = props;
	const { sorts } = views.view;
	const [isAdding, setIsAdding] = React.useState(false);
	const setSorts = (next: TSort[]): void => views.updateView((v) => ({ ...v, sorts: next }));
	const reorder = useReorder(sorts.length, SORT_ROW, (from, to) =>
		setSorts(moved(sorts, from, to))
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
						style={{ height: SORT_ROW }}
						className={cn(
							'flex items-center gap-1 rounded-md px-1',
							reorder.target === at && 'bg-popover-hover'
						)}
					>
						<span
							aria-label={`Move ${sort.property}`}
							className="text-icon-muted flex cursor-grab touch-none items-center active:cursor-grabbing"
							{...reorder.handle(i)}
						>
							<GripVerticalIcon className="size-3.5" />
						</span>
						<Select
							value={sort.property}
							label="Sort property"
							options={[
								...(names.includes(sort.property)
									? []
									: [{ value: sort.property, label: `${sort.property} (removed)` }]),
								...names.map((name) => ({ value: name, label: name }))
							]}
							onValueChange={(name) =>
								setSorts(sorts.map((s, j) => (j === i ? { ...s, property: name } : s)))
							}
							className="w-36"
						/>
						<Select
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
							label={`Remove sort on ${sort.property}`}
							size="xs"
							onClick={() => setSorts(sorts.filter((_s, j) => j !== i))}
						>
							<XIcon />
						</IconButton>
					</div>
				);
			})}
			<div className="mt-1 flex items-center">
				<Popover open={isAdding} onOpenChange={setIsAdding}>
					<PopoverTrigger render={<Button variant="ghost" size="xs" />}>
						<PlusIcon />
						Add sort
					</PopoverTrigger>
					<PopoverContent className="flex w-64 flex-col p-0">
						<PropertyPicker
							properties={properties}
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
				<Button variant="ghost" size="xs" intent="danger" onClick={() => setSorts([])}>
					<Trash2Icon />
					Delete sort
				</Button>
			</div>
		</div>
	);
};
