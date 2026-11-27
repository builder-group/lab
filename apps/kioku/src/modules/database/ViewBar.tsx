import { ArrowDownUp, ChevronDown, Copy, ListFilter, Pencil, Plus, Trash2, X } from 'lucide-react';
import React from 'react';
import {
	Button,
	IconButton,
	Input,
	Menu,
	MenuContent,
	MenuItem,
	MenuSeparator,
	MenuTrigger,
	Popover,
	PopoverContent,
	PopoverTrigger,
	Select
} from '@/components';
import { cn } from '@/lib';
import {
	conditionsFor,
	TITLE,
	type TDatabaseSchema,
	type TFilter,
	type TProperty,
	type TSort
} from './database';
import type { useViews } from './use-views';

/** View tabs on the left; the row count, Filter and Sort for the shown view on the right, like Notion */
export const ViewBar: React.FC<TViewBarProps> = (props) => {
	const { schema, views, count, countLabel, isFilterOpen, setIsFilterOpen } = props;
	const { view } = views;
	const activeFilters = view.filters.length;
	const activeSorts = view.sorts.length;

	return (
		<div className="border-border-2 flex h-10 items-center gap-1 border-b-[0.5px]">
			<ViewTabs views={views} />
			<span className="flex-1" />
			<span aria-label={countLabel} className="text-muted-2 mr-1 text-xs tabular-nums">
				{count}
			</span>
			<Popover open={isFilterOpen} onOpenChange={setIsFilterOpen}>
				<PopoverTrigger
					render={
						<Button
							className={cn(activeFilters > 0 && 'text-primary-ink hover:text-primary-ink')}
						/>
					}
				>
					<ListFilter />
					{activeFilters > 0
						? `${activeFilters} ${activeFilters === 1 ? 'filter' : 'filters'}`
						: 'Filter'}
				</PopoverTrigger>
				<PopoverContent align="end" className="w-[480px]">
					<FilterEditor schema={schema} views={views} />
				</PopoverContent>
			</Popover>
			<Popover>
				<PopoverTrigger
					render={
						<Button className={cn(activeSorts > 0 && 'text-primary-ink hover:text-primary-ink')} />
					}
				>
					<ArrowDownUp />
					{activeSorts > 0 ? `${activeSorts} ${activeSorts === 1 ? 'sort' : 'sorts'}` : 'Sort'}
				</PopoverTrigger>
				<PopoverContent align="end" className="w-[360px]">
					<SortEditor schema={schema} views={views} />
				</PopoverContent>
			</Popover>
		</div>
	);
};

interface TViewBarProps {
	schema: TDatabaseSchema;
	views: TViews;
	/** Rows shown, such as "12" or "3 of 12" */
	count: string;
	/** The count in words, for screen readers and tests */
	countLabel: string;
	isFilterOpen: boolean;
	setIsFilterOpen: (isOpen: boolean) => void;
}

type TViews = ReturnType<typeof useViews>;

const TAB =
	'flex h-7 shrink-0 items-center gap-1 rounded-md px-2.5 text-xs font-medium whitespace-nowrap transition-colors duration-100';

const ViewTabs: React.FC<{ views: TViews }> = (props) => {
	const { views } = props;
	const [renaming, setRenaming] = React.useState<number | null>(null);

	return (
		<div className="flex min-w-0 [scrollbar-width:none] items-center gap-0.5 overflow-x-auto">
			{views.views.map((view, i) => {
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
							className={cn(TAB, 'text-fg bg-secondary w-32')}
						/>
					);
				}
				if (!isActive) {
					return (
						<button
							key={view.name}
							type="button"
							onClick={() => views.select(view.name)}
							className={cn(TAB, 'text-muted-2 hover:bg-secondary hover:text-fg')}
						>
							{view.name}
						</button>
					);
				}
				// The shown view opens its menu, like Notion
				return (
					<Menu key={view.name}>
						<MenuTrigger className={cn(TAB, 'bg-secondary text-fg')}>
							{view.name}
							<ChevronDown className="text-icon size-3" />
						</MenuTrigger>
						<MenuContent>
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

/** Every filter of the shown view; rows must match all of them */
const FilterEditor: React.FC<{ schema: TDatabaseSchema; views: TViews }> = (props) => {
	const { schema, views } = props;
	const { filters } = views.view;
	const setFilters = (next: TFilter[]): void => views.updateView((v) => ({ ...v, filters: next }));
	const update = (i: number, filter: TFilter): void =>
		setFilters(filters.map((f, j) => (j === i ? filter : f)));

	return (
		<div className="flex flex-col gap-1">
			{filters.map((filter, i) => (
				<FilterRow
					// Filters have no identity beyond their place in the list
					// eslint-disable-next-line @eslint-react/no-array-index-key
					key={i}
					schema={schema}
					filter={filter}
					onChange={(f) => update(i, f)}
					onRemove={() => setFilters(filters.filter((_f, j) => j !== i))}
				/>
			))}
			<Button
				size="xs"
				className="justify-start"
				onClick={() => {
					const property = schema.properties[0];
					setFilters([...filters, newFilter(property?.name ?? TITLE, schema)]);
				}}
			>
				<Plus />
				Add a filter
			</Button>
		</div>
	);
};

const FilterRow: React.FC<TFilterRowProps> = (props) => {
	const { schema, filter, onChange, onRemove } = props;
	const property = schema.properties.find((p) => p.name === filter.property);
	const type = filter.property === TITLE ? 'title' : (property?.type ?? 'text');
	const conditions = conditionsFor(type);
	const conditionIndex = Math.max(
		0,
		conditions.findIndex(
			(c) => c.op === filter.op && (c.value === undefined || c.value === filter.value)
		)
	);
	const condition = conditions[conditionIndex];
	const needsValue =
		condition?.value === undefined && filter.op !== 'is_empty' && filter.op !== 'is_not_empty';

	return (
		<div className="flex items-center gap-1">
			<PropertySelect
				schema={schema}
				value={filter.property}
				onChange={(name) => onChange(newFilter(name, schema))}
			/>
			<Select
				value={String(conditionIndex)}
				options={conditions.map((c, i) => ({ value: String(i), label: c.label }))}
				onValueChange={(index) => {
					const next = conditions[Number(index)];
					if (next != null) {
						onChange({
							...filter,
							op: next.op,
							value:
								next.value ??
								(next.op === 'is_empty' || next.op === 'is_not_empty' ? null : filter.value)
						});
					}
				}}
				className="w-28"
			/>
			{needsValue ? (
				<FilterValue
					property={property}
					value={filter.value}
					onChange={(value) => onChange({ ...filter, value })}
				/>
			) : (
				<span className="flex-1" />
			)}
			<IconButton label="Remove filter" size="xs" onClick={onRemove}>
				<X />
			</IconButton>
		</div>
	);
};

interface TFilterRowProps {
	schema: TDatabaseSchema;
	filter: TFilter;
	onChange: (filter: TFilter) => void;
	onRemove: () => void;
}

const FilterValue: React.FC<{
	property: TProperty | undefined;
	value: unknown;
	onChange: (value: unknown) => void;
}> = (props) => {
	const { property, value, onChange } = props;
	const text = value == null ? '' : String(value);
	if (property?.type === 'select') {
		return (
			<Select
				value={text === '' ? null : text}
				placeholder="Choose"
				options={(property.options ?? []).map((option) => ({ value: option, label: option }))}
				onValueChange={onChange}
				className="min-w-0 flex-1"
			/>
		);
	}
	return (
		<Input
			autoFocus
			type={property?.type === 'date' ? 'date' : property?.type === 'number' ? 'number' : 'text'}
			value={text}
			placeholder="Value"
			onChange={(e) => onChange(e.target.value === '' ? null : e.target.value)}
			className="flex-1"
		/>
	);
};

/** Sorts of the shown view; later sorts order rows the earlier ones leave tied */
const SortEditor: React.FC<{ schema: TDatabaseSchema; views: TViews }> = (props) => {
	const { schema, views } = props;
	const { sorts } = views.view;
	const setSorts = (next: TSort[]): void => views.updateView((v) => ({ ...v, sorts: next }));
	const unused = [TITLE, ...schema.properties.map((p) => p.name)].find(
		(name) => !sorts.some((s) => s.property === name)
	);

	return (
		<div className="flex flex-col gap-1">
			{sorts.map((sort, i) => (
				<div key={sort.property} className="flex items-center gap-1">
					<PropertySelect
						schema={schema}
						value={sort.property}
						onChange={(name) =>
							setSorts(sorts.map((s, j) => (j === i ? { ...s, property: name } : s)))
						}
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

const PropertySelect: React.FC<{
	schema: TDatabaseSchema;
	value: string;
	onChange: (name: string) => void;
}> = (props) => {
	const { schema, value, onChange } = props;
	const names = [TITLE, ...schema.properties.map((p) => p.name)];
	const options = [
		// A view can name a property that was since removed; it shows until changed
		...(names.includes(value) ? [] : [{ value, label: `${value} (removed)` }]),
		...names.map((name) => ({ value: name, label: name }))
	];
	return <Select value={value} options={options} onValueChange={onChange} className="w-32" />;
};

/** A filter for a property with its first condition and no value yet */
export function newFilter(property: string, schema: TDatabaseSchema): TFilter {
	const type =
		property === TITLE
			? 'title'
			: (schema.properties.find((p) => p.name === property)?.type ?? 'text');
	const first = conditionsFor(type)[0];
	return { property, op: first?.op ?? 'contains', value: first?.value ?? null };
}
