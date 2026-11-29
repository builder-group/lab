import { Check, Copy, FileText, Group, MoreHorizontal, Plus, Trash2 } from 'lucide-react';
import React from 'react';
import {
	Button,
	buttonVariants,
	Checkbox,
	DatePicker,
	IconButton,
	Input,
	Menu,
	MenuContent,
	MenuItem,
	MenuTrigger,
	Popover,
	PopoverContent,
	PopoverTrigger,
	SearchList,
	Select
} from '@/components';
import { OVERLAY_BUTTON_ROW, OVERLAY_LABEL, OVERLAY_ROW } from '@/components/overlay';
import { cn } from '@/lib';
import {
	conditionsFor,
	isDaySpan,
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
import { dayLabel } from './describe-view';
import {
	advancedRoot,
	filterType,
	filterValues,
	fromValues,
	groupOf,
	isCondition,
	needsValue,
	newFilter,
	RELATIVE_DATES,
	toGroup,
	withAdvancedRoot,
	type TConjunction,
	type TFilterRoot
} from './filters';
import type { TViews } from './PropertyMenu';
import { OptionBadge, PropertyIcon } from './PropertyValue';
import { useRowSearch } from './use-database';

/** A filter's value in words, as its chip and its button show it: "Done, Doing", "This week", "Checked" */
export function valueText(filter: TFilter, property: TProperty | undefined): string {
	const { op, value } = filter;
	if (op === 'within') {
		return RELATIVE_DATES.find((d) => d.value === value)?.label ?? String(value ?? '');
	}
	if (op === 'in_group') {
		return STATUS_GROUPS.find((g) => g.group === value)?.label ?? String(value ?? '');
	}
	if (property?.type === 'checkbox') {
		return value === true || value === 'true' ? 'Checked' : 'Unchecked';
	}
	if (isDaySpan(value)) {
		return `${dayLabel(value.start)} → ${dayLabel(value.end)}`;
	}
	const values = filterValues(value);
	const type = property?.type;
	if (type === 'date' || type === 'created' || type === 'edited') {
		return values.map(dayLabel).join(', ');
	}
	if (type === 'status') {
		// Every option of a group reads as the group, like Notion's status filter
		const group = STATUS_GROUPS.find((g) => {
			const options = (property?.options ?? []).filter((o) => property?.groups?.[o] === g.group);
			return options.length > 0 && sameSet(options, values);
		});
		if (group != null) {
			return group.label;
		}
	}
	return values.map((v) => (v === 'this' && type === 'relation' ? 'This page' : v)).join(', ');
}

/** Typed text as a filter keeps it: a number for a number property, so database.yaml reads `at_least: 3` */
function typedValue(text: string, isNumber: boolean): unknown {
	if (text.trim() === '') {
		return null;
	}
	const number = Number(text);
	return isNumber && Number.isFinite(number) ? number : text;
}

function sameSet(a: string[], b: string[]): boolean {
	return a.length === b.length && a.every((item) => b.includes(item));
}

/**
 * What a filter's condition compares with, like Notion's filter popover: ticked options, a page, a day or two,
 * a relative period, checked or unchecked, or typed text. `onDone` closes the editor after a pick that finishes it.
 */
export const FilterValueEditor: React.FC<TFilterValueEditorProps> = (props) => {
	const { filter, property, schemas, onChange, onDone } = props;
	const type = filter.property === TITLE ? 'title' : property?.type;
	const pick = (value: unknown): void => {
		onChange(value);
		onDone();
	};

	if (!needsValue(filter.op)) {
		return null;
	}
	if (filter.op === 'in_group') {
		return (
			<ChoiceList
				choices={STATUS_GROUPS.map((g) => ({ value: g.group, label: g.label }))}
				value={filter.value}
				onPick={pick}
			/>
		);
	}
	if (filter.op === 'within') {
		return <ChoiceList choices={RELATIVE_DATES} value={filter.value} onPick={pick} />;
	}
	if (type === 'checkbox') {
		return (
			<ChoiceList
				choices={[
					{ value: 'true', label: 'Checked' },
					{ value: 'false', label: 'Unchecked' }
				]}
				value={filter.value == null ? null : String(filter.value)}
				onPick={(value) => pick(value === 'true')}
			/>
		);
	}
	if (property != null && (type === 'select' || type === 'status' || type === 'multi_select')) {
		return <OptionsValue property={property} value={filter.value} onChange={onChange} />;
	}
	if (type === 'relation' && property != null) {
		const target =
			property.isReverse === true
				? (property.database ?? null)
				: resolveDatabase(property.database ?? '', [...schemas.keys()]);
		return <RowValue folder={target} value={filterValues(filter.value)[0] ?? ''} onPick={pick} />;
	}
	if (type === 'date' || type === 'created' || type === 'edited') {
		return filter.op === 'between' ? (
			<SpanValue value={filter.value} onChange={onChange} onDone={onDone} />
		) : (
			<DayValue value={filterValues(filter.value)[0] ?? ''} onChange={onChange} onDone={onDone} />
		);
	}
	const isNumber = type === 'number' || type === 'rollup' || type === 'formula';
	return (
		<div className="p-1">
			<TextValue
				value={filter.value}
				isNumber={isNumber}
				autoFocus
				placeholder="Type a value…"
				onChange={onChange}
				onEnter={onDone}
			/>
		</div>
	);
};

/**
 * Typed text, kept as typed while the filter takes it as a number for a number property, so `1.` doesn't lose
 * its dot
 */
const TextValue: React.FC<{
	value: unknown;
	isNumber: boolean;
	autoFocus?: boolean;
	placeholder: string;
	onChange: (value: unknown) => void;
	onEnter?: () => void;
	className?: string;
}> = (props) => {
	const { value, isNumber, autoFocus, placeholder, onChange, onEnter, className } = props;
	const [text, setText] = React.useState(value == null ? '' : String(value));
	return (
		<Input
			size="sm"
			autoFocus={autoFocus}
			inputMode={isNumber ? 'decimal' : undefined}
			value={text}
			placeholder={placeholder}
			aria-label="Filter value"
			onChange={(e) => {
				setText(e.target.value);
				onChange(typedValue(e.target.value, isNumber));
			}}
			onKeyDown={(e) => {
				if (e.key === 'Enter') {
					onEnter?.();
				}
			}}
			className={className}
		/>
	);
};

interface TFilterValueEditorProps {
	filter: TFilter;
	property: TProperty | undefined;
	schemas: ReadonlyMap<string, TDatabaseSchema>;
	onChange: (value: unknown) => void;
	/** The pick finished the filter, so its popover can close */
	onDone: () => void;
}

/** One of a few fixed values, such as a relative period or Checked */
const ChoiceList: React.FC<{
	choices: { value: string; label: string }[];
	value: unknown;
	onPick: (value: string) => void;
}> = (props) => {
	const { choices, value, onPick } = props;
	return (
		<div role="listbox" className="flex max-h-72 flex-col overflow-y-auto">
			{choices.map((choice) => (
				<button
					key={choice.value}
					type="button"
					role="option"
					aria-selected={choice.value === value}
					onClick={() => onPick(choice.value)}
					className={cn(OVERLAY_ROW, OVERLAY_BUTTON_ROW, 'pr-7')}
				>
					{choice.label}
					{choice.value === value ? <Check className="text-foreground absolute right-2" /> : null}
				</button>
			))}
		</div>
	);
};

/**
 * Options ticked with checkboxes, any of which a row may have, like Notion's select filter. A status lists its
 * options under their groups, whose checkbox ticks the whole group.
 */
const OptionsValue: React.FC<{
	property: TProperty;
	value: unknown;
	onChange: (value: unknown) => void;
}> = (props) => {
	const { property, value, onChange } = props;
	const [query, setQuery] = React.useState('');
	const ticked = filterValues(value);
	const needle = query.trim().toLowerCase();
	const options = (property.options ?? []).filter((o) => o.toLowerCase().includes(needle));
	const set = (next: string[]): void => onChange(fromValues(next));
	const toggle = (option: string): void =>
		set(ticked.includes(option) ? ticked.filter((o) => o !== option) : [...ticked, option]);

	const row = (option: string): React.ReactNode => (
		<label key={option} className={cn(OVERLAY_ROW, OVERLAY_BUTTON_ROW, 'cursor-pointer')}>
			<Checkbox
				checked={ticked.includes(option)}
				onCheckedChange={() => toggle(option)}
				aria-label={option}
			/>
			<OptionBadge property={property} option={option} className="min-w-0" />
		</label>
	);
	const groups =
		property.type === 'status'
			? STATUS_GROUPS.map((g) => ({
					...g,
					options: options.filter((o) => (property.groups?.[o] ?? 'todo') === g.group)
				})).filter((g) => g.options.length > 0)
			: null;

	return (
		<div className="flex min-h-0 flex-col">
			<div className="flex flex-wrap items-center gap-1 p-1">
				<Input
					size="sm"
					autoFocus
					value={query}
					placeholder={ticked.length > 0 ? 'Select more options…' : 'Select one or more options…'}
					aria-label="Search options"
					onChange={(e) => setQuery(e.target.value)}
				/>
			</div>
			<div className="flex max-h-72 flex-col overflow-y-auto">
				{groups != null
					? groups.map((g) => {
							const all = g.options.every((o) => ticked.includes(o));
							const some = g.options.some((o) => ticked.includes(o));
							return (
								<React.Fragment key={g.group}>
									<label className={cn(OVERLAY_LABEL, 'cursor-pointer gap-2 px-2')}>
										<Checkbox
											checked={all}
											indeterminate={some && !all}
											aria-label={g.label}
											onCheckedChange={() =>
												set(
													all
														? ticked.filter((o) => !g.options.includes(o))
														: [...ticked.filter((o) => !g.options.includes(o)), ...g.options]
												)
											}
										/>
										{g.label}
									</label>
									{g.options.map(row)}
								</React.Fragment>
							);
						})
					: options.map(row)}
				{options.length === 0 ? (
					<p className="text-muted-foreground-2 px-2 py-1.5 text-sm">No options</p>
				) : null}
			</div>
			{ticked.length > 0 ? (
				<Button variant="ghost" size="xs" className="mt-1 justify-start" onClick={() => set([])}>
					Clear selection
				</Button>
			) : null}
		</div>
	);
};

/** A page of the related database, stored by title, or this page */
const RowValue: React.FC<{
	folder: string | null;
	value: string;
	onPick: (value: unknown) => void;
}> = (props) => {
	const { folder, value, onPick } = props;
	const [query, setQuery] = React.useState('');
	const results = useRowSearch(folder, query);
	const page = (title: string, label = title): TPageItem => ({
		value: title,
		label,
		isSelected: title === value,
		content: (
			<>
				<FileText className="text-icon-muted size-3.5" />
				<span className="truncate">{label}</span>
			</>
		)
	});
	const isThis = query.trim() === '' || 'this page'.includes(query.trim().toLowerCase());
	return (
		<SearchList
			className="max-h-72"
			items={[...(isThis ? [page('this', 'This page')] : []), ...results.map((r) => page(r.title))]}
			isFiltered
			query={query}
			onQueryChange={setQuery}
			onSelect={onPick}
			placeholder="Search pages"
			emptyText="No pages"
		/>
	);
};

interface TPageItem {
	value: string;
	label: string;
	isSelected: boolean;
	content: React.ReactNode;
}

/**
 * A day for is, before and after, in the date picker, or Today, Yesterday or Tomorrow, which move with the day
 * like Notion's relative dates
 */
const DayValue: React.FC<{
	value: string;
	onChange: (value: unknown) => void;
	onDone: () => void;
}> = (props) => {
	const { value, onChange, onDone } = props;
	const [now] = React.useState(() => new Date());
	const day = relativeDay(value, now) ?? (value === '' ? null : value.slice(0, 10));
	return (
		<DatePicker
			value={day != null ? { start: day, end: null } : null}
			hasEnd={false}
			hasTime={false}
			onChange={(next) => onChange(next?.start ?? null)}
			onDone={onDone}
		>
			<div className="flex gap-1 px-2 pb-1">
				{[...RELATIVE_DAYS.keys()].map((relative) => (
					<Button
						variant="ghost"
						key={relative}
						size="xs"
						aria-pressed={value === relative}
						className={cn('flex-1', value === relative && 'text-primary-ink')}
						onClick={() => {
							onChange(relative);
							onDone();
						}}
					>
						{dayLabel(relative)}
					</Button>
				))}
			</div>
		</DatePicker>
	);
};

/** Two days for "Is between", picked as a range in the same picker as a date's range */
const SpanValue: React.FC<{
	value: unknown;
	onChange: (value: unknown) => void;
	onDone: () => void;
}> = (props) => {
	const { value, onChange, onDone } = props;
	const span = isDaySpan(value) ? value : null;
	return (
		<DatePicker
			value={span != null ? { start: span.start, end: span.end } : null}
			isRangeOnly
			hasEnd={false}
			hasTime={false}
			onChange={(next) =>
				onChange(next == null ? null : { start: next.start, end: next.end ?? next.start })
			}
			onDone={onDone}
		/>
	);
};

// MARK: - Advanced filter

const CONJUNCTIONS: { value: TConjunction; label: string }[] = [
	{ value: 'all', label: 'And' },
	{ value: 'any', label: 'Or' }
];

/**
 * Notion's advanced filter: rules joined by And or Or, and groups of rules with their own And or Or. Deeper
 * groups written in database.yaml show as a summary that can be removed.
 */
export const AdvancedFilterEditor: React.FC<TAdvancedFilterEditorProps> = (props) => {
	const { views, properties, schemas, onDelete } = props;
	const root = advancedRoot(views.view);
	const setRoot = (next: TFilterRoot): void => views.updateView((v) => withAdvancedRoot(v, next));
	const first = properties[0]?.name ?? TITLE;
	const lastRule = [...root.items].reverse().find(isCondition);

	return (
		<div className="flex w-[600px] max-w-full flex-col gap-1">
			<RuleList
				root={root}
				onChange={setRoot}
				properties={properties}
				schemas={schemas}
				depth={0}
			/>
			<div className="flex items-center gap-1">
				<Menu>
					<MenuTrigger render={<Button variant="ghost" size="xs" />}>
						<Plus />
						Add filter rule
					</MenuTrigger>
					<MenuContent>
						<MenuItem
							onClick={() =>
								setRoot({
									...root,
									items: [...root.items, lastRule ?? newFilter(first, properties)]
								})
							}
						>
							<Plus />
							Add filter rule
						</MenuItem>
						<MenuItem
							onClick={() =>
								setRoot({
									...root,
									items: [
										...root.items,
										root.conjunction === 'all'
											? { any: [newFilter(first, properties)] }
											: { all: [newFilter(first, properties)] }
									]
								})
							}
						>
							<Group />
							Add filter group
						</MenuItem>
					</MenuContent>
				</Menu>
				<span className="flex-1" />
				<Button variant="ghost" size="xs" intent="danger" onClick={onDelete}>
					<Trash2 />
					Delete filter
				</Button>
			</div>
		</div>
	);
};

interface TAdvancedFilterEditorProps {
	views: TViews;
	/** Every property a filter can name, reverse sides included */
	properties: TProperty[];
	schemas: ReadonlyMap<string, TDatabaseSchema>;
	onDelete: () => void;
}

const RuleList: React.FC<{
	root: TFilterRoot;
	onChange: (root: TFilterRoot) => void;
	properties: TProperty[];
	schemas: ReadonlyMap<string, TDatabaseSchema>;
	depth: number;
}> = (props) => {
	const { root, onChange, properties, schemas, depth } = props;
	const update = (i: number, nodes: TFilterNode[]): void =>
		onChange({
			...root,
			items: [...root.items.slice(0, i), ...nodes, ...root.items.slice(i + 1)]
		});

	return (
		<div className="flex flex-col gap-1">
			{root.items.map((node, i) => (
				// Rules have no identity beyond their place in the list
				// eslint-disable-next-line @eslint-react/no-array-index-key
				<div key={i} className="flex items-start gap-1">
					<div className="text-muted-foreground-2 flex h-7 w-16 shrink-0 items-center text-sm">
						{i === 0 ? (
							<span className="px-2">Where</span>
						) : i === 1 ? (
							<Select
								variant="ghost"
								value={root.conjunction}
								label="And or Or"
								options={CONJUNCTIONS}
								onValueChange={(conjunction) => onChange({ ...root, conjunction })}
								className="text-muted-foreground-1 w-16"
							/>
						) : (
							<span className="px-2">{root.conjunction === 'all' ? 'And' : 'Or'}</span>
						)}
					</div>
					{isCondition(node) ? (
						<RuleRow
							filter={node}
							properties={properties}
							schemas={schemas}
							onChange={(f) => update(i, [f])}
						/>
					) : depth === 0 ? (
						<div className="bg-secondary/60 border-border-1 flex min-w-0 flex-1 flex-col gap-1 rounded-md border-[0.5px] p-1">
							<RuleList
								root={groupOf(node)}
								onChange={(next) => update(i, next.items.length > 0 ? [toGroup(next)] : [])}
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
									const last = [...group.items].reverse().find(isCondition);
									update(i, [
										toGroup({
											...group,
											items: [
												...group.items,
												last ?? newFilter(properties[0]?.name ?? TITLE, properties)
											]
										})
									]);
								}}
							>
								<Plus />
								Add filter rule
							</Button>
						</div>
					) : (
						<p className="text-muted-foreground-1 flex h-7 min-w-0 flex-1 items-center truncate px-2 text-sm">
							{groupOf(node).items.length} rules
						</p>
					)}
					<Menu>
						<MenuTrigger
							render={
								<IconButton
									label={isCondition(node) ? 'Rule options' : 'Group options'}
									size="xs"
									className="mt-0.5"
								/>
							}
						>
							<MoreHorizontal />
						</MenuTrigger>
						<MenuContent align="end">
							<MenuItem intent="danger" onClick={() => update(i, [])}>
								<Trash2 />
								Remove
							</MenuItem>
							<MenuItem onClick={() => update(i, [node, node])}>
								<Copy />
								Duplicate
							</MenuItem>
							{isCondition(node) && depth === 0 ? (
								<MenuItem
									onClick={() =>
										update(i, [root.conjunction === 'all' ? { any: [node] } : { all: [node] }])
									}
								>
									<Group />
									Turn into group
								</MenuItem>
							) : null}
						</MenuContent>
					</Menu>
				</div>
			))}
		</div>
	);
};

/** A rule: its property, condition and value, each a field of its own */
const RuleRow: React.FC<{
	filter: TFilter;
	properties: TProperty[];
	schemas: ReadonlyMap<string, TDatabaseSchema>;
	onChange: (filter: TFilter) => void;
}> = (props) => {
	const { filter, properties, schemas, onChange } = props;
	const property = properties.find((p) => p.name === filter.property);
	const names = [TITLE, ...properties.map((p) => p.name)];
	const type = filterType(filter.property, properties);
	const isTyped =
		type === 'title' ||
		type === 'text' ||
		type === 'url' ||
		type === 'email' ||
		type === 'phone' ||
		type === 'number' ||
		type === 'rollup' ||
		type === 'formula';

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
				className="w-36"
			/>
			<OperatorSelect
				filter={filter}
				properties={properties}
				onChange={onChange}
				className="w-36"
			/>
			{!needsValue(filter.op) ? (
				<span className="flex-1" />
			) : isTyped && filter.op !== 'in_group' ? (
				<FilterValueEditorInline filter={filter} type={type} onChange={onChange} />
			) : (
				<ValueButton
					filter={filter}
					property={property}
					schemas={schemas}
					onChange={(value) => onChange({ ...filter, value })}
				/>
			)}
		</div>
	);
};

/** The condition of a filter; a day stays when "Is" becomes "Is before", other values go */
export const OperatorSelect: React.FC<{
	filter: TFilter;
	properties: TProperty[];
	onChange: (filter: TFilter) => void;
	variant?: 'solid' | 'ghost';
	size?: 'xs' | 'sm';
	className?: string;
}> = (props) => {
	const { filter, properties, onChange, variant, size, className } = props;
	const conditions = conditionsFor(filterType(filter.property, properties));
	const known = conditions.some((c) => c.op === filter.op);
	return (
		<Select
			variant={variant}
			size={size}
			value={filter.op}
			label="Condition"
			options={[
				...(known ? [] : [{ value: filter.op, label: filter.op.replaceAll('_', ' ') }]),
				...conditions.map((c) => ({ value: c.op, label: c.label }))
			]}
			onValueChange={(op) => {
				const kind = (o: string): string =>
					o === 'in_group' || o === 'within' || o === 'between' ? o : 'value';
				const keepsValue = kind(op) === kind(filter.op) && needsValue(op);
				onChange({ ...filter, op, value: keepsValue ? filter.value : null });
			}}
			className={className}
		/>
	);
};

const FilterValueEditorInline: React.FC<{
	filter: TFilter;
	type: string;
	onChange: (filter: TFilter) => void;
}> = (props) => {
	const { filter, type, onChange } = props;
	return (
		<TextValue
			key={`${filter.property}:${filter.op}`}
			value={filter.value}
			isNumber={type === 'number' || type === 'rollup' || type === 'formula'}
			placeholder="Value"
			onChange={(value) => onChange({ ...filter, value })}
			className="min-w-0 flex-1"
		/>
	);
};

const VALUE_TRIGGER = cn(
	buttonVariants({ variant: 'solid', size: 'sm' }),
	'min-w-0 flex-1 justify-start text-left text-sm font-normal'
);

/** A rule's value as a button opening the same editor as a filter's chip */
const ValueButton: React.FC<{
	filter: TFilter;
	property: TProperty | undefined;
	schemas: ReadonlyMap<string, TDatabaseSchema>;
	onChange: (value: unknown) => void;
}> = (props) => {
	const { filter, property, schemas, onChange } = props;
	const [isOpen, setIsOpen] = React.useState(false);
	const text = valueText(filter, property);
	return (
		<Popover open={isOpen} onOpenChange={setIsOpen}>
			<PopoverTrigger aria-label="Filter value" className={VALUE_TRIGGER}>
				{property != null ? <PropertyIcon property={property} /> : null}
				{filter.value == null || text === '' ? (
					<span className="text-muted-foreground-3">Choose</span>
				) : (
					<span className="truncate">{text}</span>
				)}
			</PopoverTrigger>
			<PopoverContent className="w-64 p-1">
				<FilterValueEditor
					filter={filter}
					property={property}
					schemas={schemas}
					onChange={onChange}
					onDone={() => setIsOpen(false)}
				/>
			</PopoverContent>
		</Popover>
	);
};
