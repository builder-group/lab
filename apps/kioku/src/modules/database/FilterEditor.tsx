import { FileText, Plus, X } from 'lucide-react';
import React from 'react';
import {
	Button,
	buttonVariants,
	DatePicker,
	IconButton,
	Input,
	Popover,
	PopoverContent,
	PopoverTrigger,
	SearchList,
	Select
} from '@/components';
import { cn } from '@/lib';
import {
	conditionsFor,
	RELATIVE_DAYS,
	relativeDay,
	resolveDatabase,
	STATUS_GROUPS,
	TITLE,
	type TDatabaseSchema,
	type TFilter,
	type TFilterNode,
	type TProperty
} from './database';
import { dayLabel, describeFilter } from './describe-view';
import {
	filterRoot,
	groupOf,
	isCondition,
	needsValue,
	newFilter,
	RELATIVE_DATES,
	toGroup,
	withFilterRoot,
	type TConjunction,
	type TFilterRoot
} from './filters';
import type { TViews } from './PropertyMenu';
import { useRowSearch } from './use-database';

/**
 * The shown view's filter, like Notion's advanced filter: rules joined by And or Or, and groups of rules with
 * their own And or Or. Deeper groups written in database.yaml show as a summary that can be removed.
 */
export const FilterEditor: React.FC<TFilterEditorProps> = (props) => {
	const { views, properties, schemas } = props;
	const root = filterRoot(views.view);
	const setRoot = (next: TFilterRoot): void => views.updateView((v) => withFilterRoot(v, next));
	const first = properties[0]?.name ?? TITLE;

	return (
		// Room for a rule's fields once there is one; until then only as wide as its buttons
		<div className={cn('flex flex-col gap-1', root.items.length > 0 && 'w-[544px]')}>
			<FilterList
				root={root}
				onChange={setRoot}
				properties={properties}
				schemas={schemas}
				depth={0}
			/>
			<div className="flex items-center gap-1">
				<Button
					variant="ghost"
					size="xs"
					onClick={() => setRoot({ ...root, items: [...root.items, newFilter(first, properties)] })}
				>
					<Plus />
					Add a filter
				</Button>
				<Button
					variant="ghost"
					size="xs"
					onClick={() =>
						setRoot({
							...root,
							items: [
								...root.items,
								{ [root.conjunction === 'all' ? 'any' : 'all']: [newFilter(first, properties)] } as
									{ any: TFilterNode[] } | { all: TFilterNode[] }
							]
						})
					}
				>
					<Plus />
					Add a group
				</Button>
			</div>
		</div>
	);
};

interface TFilterEditorProps {
	views: TViews;
	/** Every property a filter can name, reverse sides included */
	properties: TProperty[];
	schemas: ReadonlyMap<string, TDatabaseSchema>;
}

const CONJUNCTIONS: { value: TConjunction; label: string }[] = [
	{ value: 'all', label: 'And' },
	{ value: 'any', label: 'Or' }
];

const FilterList: React.FC<{
	root: TFilterRoot;
	onChange: (root: TFilterRoot) => void;
	properties: TProperty[];
	schemas: ReadonlyMap<string, TDatabaseSchema>;
	depth: number;
}> = (props) => {
	const { root, onChange, properties, schemas, depth } = props;
	const update = (i: number, node: TFilterNode | null): void =>
		onChange({
			...root,
			items:
				node == null
					? root.items.filter((_n, j) => j !== i)
					: root.items.map((n, j) => (j === i ? node : n))
		});

	return (
		<div className="flex flex-col gap-1">
			{root.items.map((node, i) => (
				// Filters have no identity beyond their place in the list
				// eslint-disable-next-line @eslint-react/no-array-index-key
				<div key={i} className="flex items-start gap-1">
					<div className="text-muted-foreground-2 flex h-7 w-16 shrink-0 items-center text-xs">
						{i === 0 ? (
							<span className="px-2">Where</span>
						) : i === 1 ? (
							<Select
								variant="ghost"
								value={root.conjunction}
								label="And or Or"
								options={CONJUNCTIONS}
								onValueChange={(conjunction) => onChange({ ...root, conjunction })}
								className="text-muted-foreground-1 w-16 text-xs"
							/>
						) : (
							<span className="px-2">{root.conjunction === 'all' ? 'And' : 'Or'}</span>
						)}
					</div>
					{isCondition(node) ? (
						<FilterRow
							filter={node}
							properties={properties}
							schemas={schemas}
							onChange={(f) => update(i, f)}
						/>
					) : depth === 0 ? (
						<div className="bg-secondary/60 border-border-1 flex min-w-0 flex-1 flex-col gap-1 rounded-md border-[0.5px] p-1">
							<FilterList
								root={groupOf(node)}
								onChange={(next) => update(i, next.items.length > 0 ? toGroup(next) : null)}
								properties={properties}
								schemas={schemas}
								depth={depth + 1}
							/>
							<Button
								variant="ghost"
								size="xs"
								className="self-start"
								onClick={() => {
									const group = groupOf(node);
									update(
										i,
										toGroup({
											...group,
											items: [...group.items, newFilter(properties[0]?.name ?? TITLE, properties)]
										})
									);
								}}
							>
								<Plus />
								Add a filter
							</Button>
						</div>
					) : (
						<p className="text-muted-foreground-1 flex h-7 min-w-0 flex-1 items-center truncate px-2 text-sm">
							{describeFilter(node, properties)}
						</p>
					)}
					<IconButton
						label={isCondition(node) ? 'Remove filter' : 'Remove group'}
						size="xs"
						className="mt-0.5"
						onClick={() => update(i, null)}
					>
						<X />
					</IconButton>
				</div>
			))}
		</div>
	);
};

const FilterRow: React.FC<{
	filter: TFilter;
	properties: TProperty[];
	schemas: ReadonlyMap<string, TDatabaseSchema>;
	onChange: (filter: TFilter) => void;
}> = (props) => {
	const { filter, properties, schemas, onChange } = props;
	const property = properties.find((p) => p.name === filter.property);
	const type = filter.property === TITLE ? 'title' : (property?.type ?? 'text');
	const conditions = conditionsFor(type);
	const conditionIndex = Math.max(
		0,
		conditions.findIndex(
			(c) => c.op === filter.op && (c.value === undefined || c.value === filter.value)
		)
	);
	const condition = conditions[conditionIndex];
	const hasValue = condition?.value === undefined && needsValue(filter.op);
	const names = [TITLE, ...properties.map((p) => p.name)];

	return (
		<div className="flex min-w-0 flex-1 items-center gap-1">
			<Select
				value={filter.property}
				label="Filter property"
				options={[
					// A view can name a property that was since removed; it shows until changed
					...(names.includes(filter.property)
						? []
						: [{ value: filter.property, label: `${filter.property} (removed)` }]),
					...names.map((name) => ({ value: name, label: name }))
				]}
				onValueChange={(name) => onChange(newFilter(name, properties))}
				className="w-32"
			/>
			<Select
				value={String(conditionIndex)}
				label="Condition"
				options={conditions.map((c, i) => ({ value: String(i), label: c.label }))}
				onValueChange={(index) => {
					const next = conditions[Number(index)];
					if (next != null) {
						// A day stays when "is" becomes "is before", but isn't a status group or a relative date
						const kind = (op: string): string =>
							op === 'in_group' || op === 'within' ? op : 'value';
						const keepsValue = kind(next.op) === kind(filter.op);
						onChange({
							...filter,
							op: next.op,
							value: next.value ?? (needsValue(next.op) && keepsValue ? filter.value : null)
						});
					}
				}}
				className="w-28"
			/>
			{hasValue ? (
				<FilterValue
					filter={filter}
					property={property}
					schemas={schemas}
					onChange={(value) => onChange({ ...filter, value })}
				/>
			) : (
				<span className="flex-1" />
			)}
		</div>
	);
};

const FilterValue: React.FC<{
	filter: TFilter;
	property: TProperty | undefined;
	schemas: ReadonlyMap<string, TDatabaseSchema>;
	onChange: (value: unknown) => void;
}> = (props) => {
	const { filter, property, schemas, onChange } = props;
	const text = filter.value == null ? '' : String(filter.value);
	const fill = 'min-w-0 flex-1';
	const type = property?.type;

	if (filter.op === 'in_group') {
		return (
			<Select
				value={text === '' ? null : text}
				placeholder="Choose"
				label="Filter value"
				options={STATUS_GROUPS.map((g) => ({ value: g.group, label: g.label }))}
				onValueChange={onChange}
				className={fill}
			/>
		);
	}
	if (filter.op === 'within') {
		return (
			<Select
				value={text === '' ? null : text}
				placeholder="Choose"
				label="Filter value"
				options={RELATIVE_DATES}
				onValueChange={onChange}
				className={fill}
			/>
		);
	}
	if (type === 'select' || type === 'status' || type === 'multi_select') {
		return (
			<Select
				value={text === '' ? null : text}
				placeholder="Choose"
				label="Filter value"
				options={(property?.options ?? []).map((o) => ({ value: o, label: o }))}
				onValueChange={onChange}
				className={fill}
			/>
		);
	}
	if (type === 'relation' && property != null) {
		const target =
			property.isReverse === true
				? (property.database ?? null)
				: resolveDatabase(property.database ?? '', [...schemas.keys()]);
		return <RowValue folder={target} value={text} onChange={onChange} />;
	}
	if (type === 'date' || type === 'created' || type === 'edited') {
		return <DayValue value={text} onChange={onChange} />;
	}
	return (
		<Input
			size="sm"
			autoFocus
			inputMode={type === 'number' || type === 'rollup' ? 'decimal' : undefined}
			value={text}
			placeholder="Value"
			aria-label="Filter value"
			onChange={(e) => onChange(e.target.value === '' ? null : e.target.value)}
			className={fill}
		/>
	);
};

const VALUE_TRIGGER = cn(
	buttonVariants({ variant: 'solid', size: 'sm' }),
	'min-w-0 flex-1 justify-start text-left text-sm font-normal'
);

/** A page of the related database, stored by title */
const RowValue: React.FC<{
	folder: string | null;
	value: string;
	onChange: (value: unknown) => void;
}> = (props) => {
	const { folder, value, onChange } = props;
	const [isOpen, setIsOpen] = React.useState(false);
	const [query, setQuery] = React.useState('');
	const results = useRowSearch(isOpen ? folder : null, query);
	return (
		<Popover open={isOpen} onOpenChange={setIsOpen}>
			<PopoverTrigger className={VALUE_TRIGGER}>
				{value === '' ? (
					<span className="text-muted-foreground-3">Choose a page</span>
				) : (
					<>
						<FileText className="text-icon-muted size-3.5 shrink-0" />
						<span className="truncate">{value === 'this' ? 'This page' : value}</span>
					</>
				)}
			</PopoverTrigger>
			<PopoverContent className="flex max-h-80 w-60 flex-col overflow-hidden p-0">
				<SearchList
					items={results.map((r) => ({
						value: r.title,
						label: r.title,
						isSelected: r.title === value,
						content: (
							<>
								<FileText className="text-icon-muted size-3.5" />
								<span className="truncate">{r.title}</span>
							</>
						)
					}))}
					isFiltered
					query={query}
					onQueryChange={setQuery}
					onSelect={(title) => {
						onChange(title);
						setIsOpen(false);
					}}
					placeholder="Search pages"
					emptyText="No pages"
				/>
			</PopoverContent>
		</Popover>
	);
};

/**
 * A day for is, before and after, picked in the date picker, or Today, Yesterday or Tomorrow, which move with the
 * day like Notion's relative dates
 */
const DayValue: React.FC<{ value: string; onChange: (value: unknown) => void }> = (props) => {
	const { value, onChange } = props;
	const [isOpen, setIsOpen] = React.useState(false);
	const [now] = React.useState(() => new Date());
	const day = relativeDay(value, now) ?? (value === '' ? null : value.slice(0, 10));
	const pick = (day: string): void => {
		onChange(day);
		setIsOpen(false);
	};
	return (
		<Popover open={isOpen} onOpenChange={setIsOpen}>
			<PopoverTrigger className={cn(VALUE_TRIGGER, 'tabular-nums')}>
				{value === '' ? (
					<span className="text-muted-foreground-3">Pick a day</span>
				) : (
					dayLabel(value)
				)}
			</PopoverTrigger>
			<PopoverContent className="w-64 p-0">
				<DatePicker
					value={day != null ? { start: day, end: null } : null}
					hasEnd={false}
					hasTime={false}
					onChange={(next) => onChange(next?.start ?? '')}
					onDone={() => setIsOpen(false)}
				>
					<div className="flex gap-1 px-2 pb-1">
						{[...RELATIVE_DAYS.keys()].map((relativeDay) => (
							<Button
								variant="ghost"
								key={relativeDay}
								size="xs"
								aria-pressed={value === relativeDay}
								className={cn('flex-1', value === relativeDay && 'text-primary-ink')}
								onClick={() => pick(relativeDay)}
							>
								{dayLabel(relativeDay)}
							</Button>
						))}
					</div>
				</DatePicker>
			</PopoverContent>
		</Popover>
	);
};
