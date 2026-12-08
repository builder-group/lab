import React from 'react';
import {
	ArrowDownIcon,
	ArrowDownUpIcon,
	ArrowUpIcon,
	Button,
	GripVerticalIcon,
	IconButton,
	ListFilterIcon,
	ListTreeIcon,
	Menu,
	MenuContent,
	MenuItem,
	MenuRadioGroup,
	MenuRadioItem,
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
import type { FilterOp } from '@/environment';
import { cn } from '@/lib';
import {
	columnsOf,
	conditionsFor,
	TITLE,
	type TFilter,
	type TProperty,
	type TSort,
	type TView
} from '../database';
import type { TViews } from '../properties/PropertyMenu';
import { PropertyIcon } from '../properties/PropertyValue';
import { moved, useReorder } from '../use-reorder';
import { chipWords } from './filter-words';
import { AdvancedFilterEditor, FilterValueEditor, OperatorSelect } from './FilterEditor';
import {
	advancedRoot,
	countRules,
	filterType,
	isActive,
	needsValue,
	newFilter,
	sortDirections,
	withAdvancedRoot,
	withOperator
} from './filters';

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

/**
 * Shows the chips and opens the view's first filter, its simple ones before its advanced one, as Notion's Edit filters
 * does where the filters hide every row
 */
export function openFilters(views: TViews, chips: TChipBar): void {
	chips.setIsHidden(false);
	chips.setOpen(views.view.filters.length > 0 ? 'filter:0' : 'advanced');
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
function hasChips(view: TView): boolean {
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
				intent={isFiltered ? 'primary' : 'neutral'}
				aria-expanded={picking === 'filter'}
				// Pressed while its picker shows, as a button whose own popup it is
				data-popup-open={picking === 'filter' ? '' : undefined}
				onClick={() => onClick('filter')}
			>
				<ListFilterIcon />
			</IconButton>
			<IconButton
				ref={sortRef}
				label="Sort"
				intent={isSorted ? 'primary' : 'neutral'}
				aria-expanded={picking === 'sort'}
				// Pressed while its picker shows, as a button whose own popup it is
				data-popup-open={picking === 'sort' ? '' : undefined}
				onClick={() => onClick('sort')}
			>
				<ArrowDownUpIcon />
			</IconButton>
			<Popover open={picking != null} onOpenChange={(isOpen) => !isOpen && setPicking(null)}>
				<PopoverContent
					anchor={picking === 'sort' ? sortRef : filterRef}
					align="end"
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
export function hasRules(view: TView, kind: 'filter' | 'sort'): boolean {
	return kind === 'filter'
		? view.filters.length > 0 || countRules(view) > 0
		: view.sorts.length > 0;
}

const AdvancedFooter: React.FC<{ onClick: () => void }> = (props) => (
	<div className="border-separator border-t-[0.5px] p-1">
		<Button variant="ghost" size="regular" className="w-full justify-start" onClick={props.onClick}>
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

// A segmented chip: a raised 24px plate whose parts are each their own target, divided by hairlines
const CHIP =
	'border-separator bg-base-100 shadow-plate flex h-(--h-control-regular) max-w-full shrink-0 items-center overflow-clip rounded border-[0.5px] text-xs whitespace-nowrap';
const SEGMENT =
	'border-separator flex h-full shrink-0 items-center gap-1 px-1.5 not-first:border-l-[0.5px]';
// A long name or value fades at the segment's end, its fade taking the segment's own end padding
const CHIP_TEXT = 'label-fade max-w-48 -mr-2.5 [--mask-fade-ramp:10px]';
// A segment's control, square and without a frame of its own, so only the line between segments shows
const SEGMENT_BUTTON =
	'justify-start rounded-none border-0 outline-none transition-colors duration-100 hover:bg-fill-hover hover:text-base-content focus-visible:outline-ring-inset data-popup-open:bg-fill-pressed';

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
				<RuleChip
					label={
						view.sorts.length === 1 ? (view.sorts[0]?.property ?? '') : `${view.sorts.length} sorts`
					}
					icon={<SortIcon sorts={view.sorts} />}
					removeLabel="Remove sort"
					isOpen={chips.open === 'sort'}
					onOpenChange={openChange('sort')}
					onRemove={() => {
						chips.setOpen(null);
						views.updateView((v) => ({ ...v, sorts: [] }));
					}}
					className="w-(--w-popover) p-1"
				>
					<SortEditor views={views} properties={properties} />
				</RuleChip>
			) : null}
			{view.sorts.length > 0 && (rules > 0 || filters.length > 0) ? (
				<span aria-hidden className="bg-separator mx-0.5 h-4 w-px" />
			) : null}
			{rules > 0 ? (
				<RuleChip
					label={rules === 1 ? '1 rule' : `${rules} rules`}
					icon={<ListFilterIcon />}
					removeLabel="Remove advanced filter"
					isOpen={chips.open === 'advanced'}
					onOpenChange={openChange('advanced')}
					onRemove={() => {
						chips.setOpen(null);
						views.updateView((v) => withAdvancedRoot(v, { conjunction: 'all', items: [] }));
					}}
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
				</RuleChip>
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
					className="text-subtle hover:bg-fill-hover hover:text-base-content focus-visible:outline-ring-inset inline-flex h-(--h-control-regular) shrink-0 items-center gap-1 rounded px-1.5 text-xs transition-colors duration-100 outline-none"
				>
					<PlusIcon className="size-(--icon-sm) shrink-0" />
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

/** A chip of one part and ×, for the sorts and the advanced filter: the part opens its editor */
const RuleChip: React.FC<TRuleChipProps> = (props) => {
	const { label, icon, removeLabel, isOpen, onOpenChange, onRemove, className, children } = props;
	const chipRef = React.useRef<HTMLDivElement>(null);
	return (
		<div ref={chipRef} role="group" aria-label={label} className={CHIP}>
			<Popover open={isOpen} onOpenChange={onOpenChange}>
				<PopoverTrigger
					className={cn(
						SEGMENT,
						SEGMENT_BUTTON,
						'text-base-content min-w-0 [&_svg]:size-(--icon-sm) [&_svg]:shrink-0 [&_svg]:text-current'
					)}
				>
					{icon}
					<span className={CHIP_TEXT}>{label}</span>
				</PopoverTrigger>
				<PopoverContent anchor={chipRef} className={className}>
					{children}
				</PopoverContent>
			</Popover>
			<RemoveSegment label={removeLabel} onRemove={onRemove} />
		</div>
	);
};

interface TRuleChipProps {
	label: string;
	icon: React.ReactNode;
	removeLabel: string;
	isOpen: boolean;
	onOpenChange: (isOpen: boolean) => void;
	onRemove: () => void;
	/** The editor's popover */
	className: string;
	children: React.ReactNode;
}

const RemoveSegment: React.FC<{ label: string; onRemove: () => void }> = (props) => (
	<Button
		variant="bare"
		size="auto"
		aria-label={props.label}
		// Keeps focus where it was, as chips do
		onMouseDown={(e) => e.preventDefault()}
		onClick={props.onRemove}
		className={cn(SEGMENT, SEGMENT_BUTTON, 'text-subtle px-1')}
	>
		<XIcon className="size-(--icon-xs)" />
	</Button>
);

/**
 * A filter's chip, a segmented plate in Notion's words: property, condition, value and ×. The property and
 * the value open Notion's editor under the chip, the condition opens its list, and × removes the filter.
 */
const FilterChip: React.FC<TFilterChipProps> = (props) => {
	const { filter, property, properties, isOpen, onOpenChange, onChange, onRemove, onToAdvanced } =
		props;
	const chipRef = React.useRef<HTMLDivElement>(null);
	const type = filterType(filter.property, properties);
	const words = chipWords(filter, property);
	const conditions = conditionsFor(type);
	const isKnown = conditions.some((c) => c.op === filter.op);
	const hasValueSegment = needsValue(filter.op);
	const label = [filter.property, words.operator, words.value].filter(Boolean).join(' ');

	return (
		<div ref={chipRef} role="group" aria-label={label} className={CHIP}>
			<Button
				variant="bare"
				size="auto"
				aria-haspopup="dialog"
				onClick={() => onOpenChange(true)}
				className={cn(
					SEGMENT,
					SEGMENT_BUTTON,
					'text-base-content [&_svg]:text-faint min-w-0 [&_svg]:size-(--icon-sm)'
				)}
			>
				<PropertyIcon property={property ?? null} />
				<span className={CHIP_TEXT}>{filter.property}</span>
			</Button>
			{type === 'checkbox' ? (
				<span className={cn(SEGMENT, 'text-subtle')}>{words.operator}</span>
			) : (
				<Menu>
					<MenuTrigger
						aria-label={`Condition: ${words.operator}`}
						className={cn(SEGMENT, SEGMENT_BUTTON, 'text-subtle')}
					>
						{words.operator}
					</MenuTrigger>
					<MenuContent className="w-(--w-menu-sm)">
						<MenuRadioGroup
							value={filter.op}
							onValueChange={(op: FilterOp) => onChange(withOperator(filter, op))}
						>
							{/* Picking a condition closes the list, as Notion's does */}
							{isKnown ? null : (
								<MenuRadioItem value={filter.op} closeOnClick>
									{filter.op.replaceAll('_', ' ')}
								</MenuRadioItem>
							)}
							{conditions.map((c) => (
								<MenuRadioItem key={c.op} value={c.op} closeOnClick>
									{c.label}
								</MenuRadioItem>
							))}
						</MenuRadioGroup>
					</MenuContent>
				</Menu>
			)}
			{hasValueSegment ? (
				<Button
					variant="bare"
					size="auto"
					aria-haspopup="dialog"
					onClick={() => onOpenChange(true)}
					className={cn(SEGMENT, SEGMENT_BUTTON, 'text-base-content min-w-0 shrink')}
				>
					{words.value != null ? (
						<span className={cn(CHIP_TEXT, 'text-base-content font-medium')}>{words.value}</span>
					) : (
						<span className="text-faint">Select…</span>
					)}
				</Button>
			) : null}
			<RemoveSegment label={`Remove ${filter.property} filter`} onRemove={onRemove} />
			<Popover open={isOpen} onOpenChange={onOpenChange}>
				<PopoverContent anchor={chipRef} className="flex w-(--w-menu-lg) flex-col p-(--menu-inset)">
					<div className="flex h-(--h-row) items-center gap-1 pl-2">
						<span className="text-subtle truncate text-xs">{filter.property}</span>
						{type === 'checkbox' ? (
							<span className="text-subtle text-xs">is</span>
						) : (
							<OperatorSelect
								variant="ghost"
								size="regular"
								filter={filter}
								properties={properties}
								onChange={onChange}
								className="text-muted w-auto text-xs"
							/>
						)}
						<span className="flex-1" />
						<Menu>
							<MenuTrigger render={<IconButton label="Filter options" size="regular" />}>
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
				</PopoverContent>
			</Popover>
		</div>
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
const SortEditor: React.FC<{ views: TViews; properties: TProperty[] }> = (props) => {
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
							'flex items-center gap-1 rounded px-1',
							reorder.target === at && 'bg-fill-hover'
						)}
					>
						<span
							aria-label={`Move ${sort.property}`}
							className="text-faint flex cursor-grab touch-none items-center active:cursor-grabbing"
							{...reorder.handle(i)}
						>
							<GripVerticalIcon className="size-(--icon-sm)" />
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
							size="regular"
							onClick={() => setSorts(sorts.filter((_s, j) => j !== i))}
						>
							<XIcon />
						</IconButton>
					</div>
				);
			})}
			<div className="mt-1 flex items-center">
				<Popover open={isAdding} onOpenChange={setIsAdding}>
					<PopoverTrigger render={<Button variant="ghost" size="regular" />}>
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
				<Button variant="ghost" size="regular" intent="error" onClick={() => setSorts([])}>
					<Trash2Icon />
					Delete sort
				</Button>
			</div>
		</div>
	);
};
