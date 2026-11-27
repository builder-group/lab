import { ArrowDownUp, ChevronDown, Copy, ListFilter, Pencil, Plus, Trash2, X } from 'lucide-react';
import React from 'react';
import { Button, MenuItem, Popover } from '@/components';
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

/** View tabs on the left, Filter and Sort for the shown view on the right, like Notion */
export const ViewBar: React.FC<TViewBarProps> = (props) => {
	const { schema, views, isFilterOpen, setIsFilterOpen } = props;
	const [filterAnchor, setFilterAnchor] = React.useState<HTMLButtonElement | null>(null);
	const [sortAnchor, setSortAnchor] = React.useState<HTMLButtonElement | null>(null);
	const [isSortOpen, setIsSortOpen] = React.useState(false);
	const { view } = views;
	const activeFilters = view.filters.length;
	const activeSorts = view.sorts.length;

	return (
		<div className="border-border-1 flex h-10 items-center gap-1 border-b">
			<ViewTabs views={views} />
			<span className="flex-1" />
			<Button
				ref={setFilterAnchor}
				onClick={() => setIsFilterOpen(!isFilterOpen)}
				className={cn(activeFilters > 0 && 'text-primary hover:text-primary')}
			>
				<ListFilter />
				{activeFilters > 0
					? `${activeFilters} ${activeFilters === 1 ? 'filter' : 'filters'}`
					: 'Filter'}
			</Button>
			<Button
				ref={setSortAnchor}
				onClick={() => setIsSortOpen(!isSortOpen)}
				className={cn(activeSorts > 0 && 'text-primary hover:text-primary')}
			>
				<ArrowDownUp />
				{activeSorts > 0 ? `${activeSorts} ${activeSorts === 1 ? 'sort' : 'sorts'}` : 'Sort'}
			</Button>
			<Popover
				anchor={filterAnchor}
				isOpen={isFilterOpen}
				onClose={() => setIsFilterOpen(false)}
				align="end"
				className="w-[480px] p-2"
			>
				<FilterEditor schema={schema} views={views} />
			</Popover>
			<Popover
				anchor={sortAnchor}
				isOpen={isSortOpen}
				onClose={() => setIsSortOpen(false)}
				align="end"
				className="w-[360px] p-2"
			>
				<SortEditor schema={schema} views={views} />
			</Popover>
		</div>
	);
};

interface TViewBarProps {
	schema: TDatabaseSchema;
	views: TViews;
	isFilterOpen: boolean;
	setIsFilterOpen: (isOpen: boolean) => void;
}

type TViews = ReturnType<typeof useViews>;

const ViewTabs: React.FC<{ views: TViews }> = (props) => {
	const { views } = props;
	const [renaming, setRenaming] = React.useState<number | null>(null);
	const [menuAnchor, setMenuAnchor] = React.useState<HTMLElement | null>(null);
	const [isMenuOpen, setIsMenuOpen] = React.useState(false);

	return (
		// Full height, so the shown view's underline sits on the bar's border without being clipped
		<div className="flex min-w-0 [scrollbar-width:none] items-stretch gap-0.5 self-stretch overflow-x-auto">
			{views.views.map((view, i) => {
				const isActive = i === views.activeIndex;
				if (renaming === i) {
					return (
						<input
							key={view.name}
							autoFocus
							defaultValue={view.name}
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
							className="text-fg bg-hover h-7 w-32 self-center rounded-md px-2 text-sm outline-none"
						/>
					);
				}
				return (
					<button
						key={view.name}
						type="button"
						ref={isActive ? setMenuAnchor : undefined}
						// The shown view opens its menu, like Notion; the others switch to it
						onClick={() => (isActive ? setIsMenuOpen(true) : views.select(view.name))}
						className={cn(
							'group relative flex shrink-0 items-center text-sm whitespace-nowrap',
							isActive ? 'text-fg font-medium' : 'text-fg-3 hover:text-fg-2',
							isActive && 'after:bg-fg after:absolute after:inset-x-2 after:bottom-0 after:h-0.5'
						)}
					>
						<span className="group-hover:bg-hover flex h-7 items-center gap-1 rounded-md px-2">
							{view.name}
							{isActive ? <ChevronDown className="text-fg-3 size-3.5" /> : null}
						</span>
					</button>
				);
			})}
			<Button
				size="icon-xs"
				className="self-center"
				aria-label="Add a view"
				title="Add a view"
				onClick={() => {
					views.addView();
					setRenaming(views.views.length);
				}}
			>
				<Plus />
			</Button>
			<Popover
				anchor={menuAnchor}
				isOpen={isMenuOpen}
				onClose={() => setIsMenuOpen(false)}
				className="w-44"
			>
				<MenuItem
					onClick={() => {
						setIsMenuOpen(false);
						setRenaming(views.activeIndex);
					}}
				>
					<Pencil />
					Rename
				</MenuItem>
				<MenuItem
					onClick={() => {
						setIsMenuOpen(false);
						views.addView({ ...views.view, name: `${views.view.name} copy` });
					}}
				>
					<Copy />
					Duplicate
				</MenuItem>
				<MenuItem
					disabled={views.views.length <= 1}
					onClick={() => {
						setIsMenuOpen(false);
						views.removeView(views.activeIndex);
					}}
					className="text-danger [&_svg]:text-danger"
				>
					<Trash2 />
					Delete view
				</MenuItem>
			</Popover>
		</div>
	);
};

const FIELD =
	'text-fg bg-hover/70 hover:bg-hover h-7 min-w-0 rounded-md px-1.5 text-sm outline-none';

/** Every filter of the shown view; rows must match all of them */
const FilterEditor: React.FC<{ schema: TDatabaseSchema; views: TViews }> = (props) => {
	const { schema, views } = props;
	const { filters } = views.view;
	const setFilters = (next: TFilter[]): void => views.updateView((v) => ({ ...v, filters: next }));
	const update = (i: number, filter: TFilter): void =>
		setFilters(filters.map((f, j) => (j === i ? filter : f)));

	return (
		<div className="flex flex-col gap-1">
			{!filters.length ? (
				<p className="text-fg-3 px-1 py-1.5 text-sm">No filters. Every page shows.</p>
			) : (
				filters.map((filter, i) => (
					<FilterRow
						// Filters have no identity beyond their place in the list
						// eslint-disable-next-line @eslint-react/no-array-index-key
						key={i}
						schema={schema}
						filter={filter}
						onChange={(f) => update(i, f)}
						onRemove={() => setFilters(filters.filter((_f, j) => j !== i))}
					/>
				))
			)}
			<MenuItem
				onClick={() => {
					const property = schema.properties[0];
					setFilters([...filters, newFilter(property?.name ?? TITLE, schema)]);
				}}
				className="text-fg-2"
			>
				<Plus />
				Add a filter
			</MenuItem>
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
			<select
				value={conditionIndex}
				onChange={(e) => {
					const next = conditions[Number(e.target.value)];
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
				className={cn(FIELD, 'w-28 shrink-0')}
			>
				{conditions.map((c, i) => (
					<option key={c.label} value={i}>
						{c.label}
					</option>
				))}
			</select>
			{needsValue ? (
				<FilterValue
					property={property}
					value={filter.value}
					onChange={(value) => onChange({ ...filter, value })}
				/>
			) : (
				<span className="flex-1" />
			)}
			<Button size="icon-xs" aria-label="Remove filter" title="Remove filter" onClick={onRemove}>
				<X />
			</Button>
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
			<select
				value={text}
				onChange={(e) => onChange(e.target.value === '' ? null : e.target.value)}
				className={cn(FIELD, 'flex-1', text === '' && 'text-fg-3')}
			>
				<option value="">Choose…</option>
				{property.options?.map((option) => (
					<option key={option} value={option}>
						{option}
					</option>
				))}
			</select>
		);
	}
	return (
		<input
			autoFocus
			type={property?.type === 'date' ? 'date' : property?.type === 'number' ? 'number' : 'text'}
			value={text}
			placeholder="Value"
			onChange={(e) => onChange(e.target.value === '' ? null : e.target.value)}
			className={cn(FIELD, 'placeholder:text-fg-3 flex-1')}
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
			{!sorts.length ? (
				<p className="text-fg-3 px-1 py-1.5 text-sm">Pages are in name order.</p>
			) : (
				sorts.map((sort, i) => (
					<div key={sort.property} className="flex items-center gap-1">
						<PropertySelect
							schema={schema}
							value={sort.property}
							onChange={(name) =>
								setSorts(sorts.map((s, j) => (j === i ? { ...s, property: name } : s)))
							}
						/>
						<select
							value={sort.descending ? 'descending' : 'ascending'}
							onChange={(e) =>
								setSorts(
									sorts.map((s, j) =>
										j === i ? { ...s, descending: e.target.value === 'descending' } : s
									)
								)
							}
							className={cn(FIELD, 'w-28 shrink-0')}
						>
							<option value="ascending">Ascending</option>
							<option value="descending">Descending</option>
						</select>
						<span className="flex-1" />
						<Button
							size="icon-xs"
							aria-label="Remove sort"
							title="Remove sort"
							onClick={() => setSorts(sorts.filter((_s, j) => j !== i))}
						>
							<X />
						</Button>
					</div>
				))
			)}
			<MenuItem
				disabled={unused == null}
				onClick={() =>
					unused != null && setSorts([...sorts, { property: unused, descending: false }])
				}
				className="text-fg-2"
			>
				<Plus />
				Add a sort
			</MenuItem>
		</div>
	);
};

const PropertySelect: React.FC<{
	schema: TDatabaseSchema;
	value: string;
	onChange: (name: string) => void;
}> = (props) => {
	const { schema, value, onChange } = props;
	const names = [TITLE, ...schema.properties.map((p) => p.name)];
	return (
		<select
			value={value}
			onChange={(e) => onChange(e.target.value)}
			className={cn(FIELD, 'w-32 shrink-0')}
		>
			{/* A view can name a property that was since removed; it shows until changed */}
			{!names.includes(value) ? <option value={value}>{value} (removed)</option> : null}
			{names.map((name) => (
				<option key={name} value={name}>
					{name}
				</option>
			))}
		</select>
	);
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
