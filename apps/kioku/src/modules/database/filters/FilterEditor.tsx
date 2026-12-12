import React from 'react';
import {
	Button,
	buttonVariants,
	Checkbox,
	CopyIcon,
	DatePicker,
	FileTextIcon,
	GroupIcon,
	IconButton,
	Input,
	ListRow,
	Menu,
	MenuContent,
	MenuItem,
	MenuTrigger,
	MoreHorizontalIcon,
	PlusIcon,
	Popover,
	PopoverContent,
	PopoverItem,
	PopoverLabel,
	PopoverTrigger,
	SearchList,
	Select,
	Trash2Icon,
	useListNavigation
} from '@/components';
import { THIS_PAGE } from '@/environment';
import { cn, isComposingKey, isoDay } from '@/lib';
import { baseName } from '../../workspace';
import {
	columnName,
	conditionsFor,
	isDateType,
	isDaySpan,
	RELATIVE_DAYS,
	relativeDay,
	STATUS_GROUPS,
	TITLE,
	type TFilter,
	type TFilterNode,
	type TProperty
} from '../database';
import type { TViews } from '../properties/PropertyMenu';
import { OptionBadge, PropertyIcon } from '../properties/PropertyValue';
import { useRowSearch } from '../use-database';
import { filterDay, filterValueText } from './filter-words';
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
	withOperator,
	type TConjunction,
	type TFilterRoot
} from './filters';

/** Typed text as a filter keeps it: a number for a number property, so database.yaml reads `at_least: 3` */
function typedValue(text: string, isNumber: boolean): unknown {
	if (text.trim() === '') {
		return null;
	}
	const number = Number(text);
	return isNumber && Number.isFinite(number) ? number : text;
}

/**
 * What a filter's condition compares with, like Notion's filter popover: ticked options, a page, a day or two,
 * a relative period, checked or unchecked, or typed text. `onDone` closes the editor after a pick that finishes it.
 */
export const FilterValueEditor: React.FC<TFilterValueEditorProps> = (props) => {
	const { filter, property, onChange, onDone } = props;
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
		return (
			<RowValue
				folder={property.databaseFolder ?? null}
				value={filterValues(filter.value)[0] ?? ''}
				onPick={pick}
			/>
		);
	}
	if (isDateType(type)) {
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
				if (e.key === 'Enter' && !isComposingKey(e)) {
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
	// Plain rows of the popover, which its ↑ and ↓ move between, the chosen one marked current and checked
	return (
		<div className="flex max-h-72 flex-col overflow-y-auto">
			{choices.map((choice) => (
				<PopoverItem
					key={choice.value}
					aria-current={choice.value === value ? 'true' : undefined}
					onClick={() => onPick(choice.value)}
					isChecked={choice.value === value}
					className="pr-7"
				>
					{choice.label}
				</PopoverItem>
			))}
		</div>
	);
};

/**
 * Options ticked with checkboxes, any of which a row may have, like Notion's select filter. A status lists its
 * options under their groups, whose checkbox ticks the whole group. Typing narrows them with the first one
 * highlighted; ↑ and ↓ move the highlight and Enter ticks or unticks it and clears the search, as in Notion.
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
	const groups =
		property.type === 'status'
			? STATUS_GROUPS.map((g) => ({
					...g,
					options: options.filter((o) => (property.groups?.[o] ?? 'todo') === g.group)
				})).filter((g) => g.options.length > 0)
			: null;
	// In the order they show, groups and all
	const shown = groups != null ? groups.flatMap((g) => g.options) : options;
	const listRef = React.useRef<HTMLDivElement>(null);
	// Opens with nothing highlighted, as a picker of values does, and highlights the first match once something is typed
	const navigation = useListNavigation({
		count: shown.length,
		resetKey: query,
		initial: needle === '' ? -1 : 0,
		listRef
	});

	const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>): void => {
		if (isComposingKey(event) || !shown.length) {
			return;
		}
		if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			event.preventDefault();
			navigation.move(event.key === 'ArrowDown' ? 1 : -1);
		} else if (event.key === 'Enter') {
			event.preventDefault();
			const option = shown[navigation.active];
			if (option != null) {
				toggle(option);
				setQuery('');
				navigation.clear();
			}
		}
	};

	const row = (option: string): React.ReactNode => (
		<ListRow
			key={option}
			render={<label />}
			role={undefined}
			{...navigation.row(shown.indexOf(option))}
		>
			<Checkbox
				checked={ticked.includes(option)}
				onCheckedChange={() => toggle(option)}
				aria-label={option}
			/>
			<OptionBadge property={property} option={option} className="min-w-0" />
		</ListRow>
	);
	return (
		<div className="flex min-h-0 flex-col">
			<div className="flex flex-wrap items-center gap-1 p-1">
				{/* Typing filters the options, so the field draws no ring, as a picker's search doesn't */}
				<Input
					variant="filter"
					autoFocus
					value={query}
					placeholder={ticked.length > 0 ? 'Select more options…' : 'Select one or more options…'}
					aria-label="Search options"
					onChange={(e) => setQuery(e.target.value)}
					onKeyDown={onKeyDown}
				/>
			</div>
			<div ref={listRef} className="flex max-h-72 flex-col overflow-y-auto">
				{groups != null
					? groups.map((g) => {
							const all = g.options.every((o) => ticked.includes(o));
							const some = g.options.some((o) => ticked.includes(o));
							return (
								<React.Fragment key={g.group}>
									<PopoverLabel render={<label />} className="gap-2 px-2">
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
									</PopoverLabel>
									{g.options.map(row)}
								</React.Fragment>
							);
						})
					: options.map(row)}
				{options.length === 0 ? (
					<p className="text-subtle px-2 py-1.5 text-sm">No options</p>
				) : null}
			</div>
			{ticked.length > 0 ? (
				<Button variant="ghost" className="mt-1 justify-start" onClick={() => set([])}>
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
		isChecked: title === value,
		content: (
			<>
				<FileTextIcon className="text-faint size-icon-sm" />
				<span className="truncate">{label}</span>
			</>
		)
	});
	const isThis = query.trim() === '' || 'this page'.includes(query.trim().toLowerCase());
	return (
		<SearchList
			className="max-h-72"
			items={[
				...(isThis ? [page(THIS_PAGE, 'This page')] : []),
				// Stored by its file's name, shown as tables show it
				...(results ?? []).map((r) => page(baseName(r.path), r.title))
			]}
			isFiltered
			isLoading={results == null}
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
	isChecked: boolean;
	content: React.ReactNode;
}

/**
 * A day for is, before and after: a date in the date picker, or a relative day such as Today or One month ago, which
 * moves with the day, picked above it as Notion's relative dates are
 */
const DayValue: React.FC<{
	value: string;
	onChange: (value: unknown) => void;
	onDone: () => void;
}> = (props) => {
	const { value, onChange, onDone } = props;
	const [now] = React.useState(() => new Date());
	const day = relativeDay(value, now) ?? (value === '' ? null : value.slice(0, 10));
	const isRelative = RELATIVE_DAYS.has(value);
	return (
		<DatePicker
			value={day != null ? { start: day, end: null } : null}
			hasEnd={false}
			hasTime={false}
			onChange={(next) => onChange(next?.start ?? null)}
			onDone={onDone}
		>
			<div className="flex px-2 pb-1">
				<Select
					kind="dropdown"
					label="Relative date"
					value={isRelative ? value : EXACT_DATE}
					options={[
						{ value: EXACT_DATE, label: 'Exact date' },
						...[...RELATIVE_DAYS.keys()].map((relative) => ({
							value: relative,
							label: filterDay(relative)
						}))
					]}
					onValueChange={(picked) => {
						if (picked === EXACT_DATE) {
							// The day it means now stays, as a date that no longer moves
							onChange(day ?? isoDay(now));
							return;
						}
						onChange(picked);
						onDone();
					}}
					className="flex-1"
				/>
			</div>
		</DatePicker>
	);
};

// The relative date menu's choice for a date picked in the calendar
const EXACT_DATE = 'exact';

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
	const { views, properties, onDelete } = props;
	const root = advancedRoot(views.view);
	const setRoot = (next: TFilterRoot): void => views.updateView((v) => withAdvancedRoot(v, next));
	const first = properties[0]?.name ?? TITLE;
	const lastRule = [...root.items].reverse().find(isCondition);

	return (
		<div className="flex w-(--w-popover-lg) max-w-full flex-col gap-1">
			<RuleList root={root} onChange={setRoot} properties={properties} depth={0} />
			<div className="flex items-center gap-1">
				<Menu>
					<MenuTrigger render={<Button variant="ghost" />}>
						<PlusIcon />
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
							<PlusIcon />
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
							<GroupIcon />
							Add filter group
						</MenuItem>
					</MenuContent>
				</Menu>
				<span className="flex-1" />
				<Button variant="ghost" intent="error" onClick={onDelete}>
					<Trash2Icon />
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
	onDelete: () => void;
}

const RuleList: React.FC<{
	root: TFilterRoot;
	onChange: (root: TFilterRoot) => void;
	properties: TProperty[];
	depth: number;
}> = (props) => {
	const { root, onChange, properties, depth } = props;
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
					<div className="text-subtle flex h-(--property-row-h) w-16 shrink-0 items-center text-sm">
						{i === 0 ? (
							<span className="px-2">Where</span>
						) : i === 1 ? (
							<Select
								kind="dropdown"
								variant="ghost"
								value={root.conjunction}
								label="And or Or"
								options={CONJUNCTIONS}
								onValueChange={(conjunction) => onChange({ ...root, conjunction })}
								className="w-16 pl-2"
							/>
						) : (
							<span className="px-2">{root.conjunction === 'all' ? 'And' : 'Or'}</span>
						)}
					</div>
					{isCondition(node) ? (
						<RuleRow filter={node} properties={properties} onChange={(f) => update(i, [f])} />
					) : depth === 0 ? (
						<div className="bg-fill-subtle border-separator flex min-w-0 flex-1 flex-col gap-1 rounded border-[0.5px] p-1">
							<RuleList
								root={groupOf(node)}
								onChange={(next) => update(i, next.items.length > 0 ? [toGroup(next)] : [])}
								properties={properties}
								depth={depth + 1}
							/>
							<Button
								variant="ghost"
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
								<PlusIcon />
								Add filter rule
							</Button>
						</div>
					) : (
						<p className="text-muted flex h-(--property-row-h) min-w-0 flex-1 items-center truncate px-2 text-sm">
							{groupOf(node).items.length} rules
						</p>
					)}
					<Menu>
						<MenuTrigger
							render={
								<IconButton
									label={isCondition(node) ? 'Rule options' : 'Group options'}
									className="mt-0.5"
								/>
							}
						>
							<MoreHorizontalIcon />
						</MenuTrigger>
						<MenuContent align="end">
							<MenuItem intent="error" onClick={() => update(i, [])}>
								<Trash2Icon />
								Remove
							</MenuItem>
							<MenuItem onClick={() => update(i, [node, node])}>
								<CopyIcon />
								Duplicate
							</MenuItem>
							{isCondition(node) && depth === 0 ? (
								<MenuItem
									onClick={() =>
										update(i, [root.conjunction === 'all' ? { any: [node] } : { all: [node] }])
									}
								>
									<GroupIcon />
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
	onChange: (filter: TFilter) => void;
}> = (props) => {
	const { filter, properties, onChange } = props;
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
				kind="dropdown"
				value={filter.property}
				label="Filter property"
				options={[
					// A view can name a property that was since removed; it shows until changed
					...(names.includes(filter.property)
						? []
						: [{ value: filter.property, label: `${filter.property} (removed)` }]),
					...names.map((name) => ({ value: name, label: columnName(name) }))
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
					onChange={(value) => onChange({ ...filter, value })}
				/>
			)}
		</div>
	);
};

/**
 * The condition of a filter; a day stays when "Is" becomes "Is before", other values go. A chip's editor shows it as
 * Notion's quiet "Is ⌄" in its heading line, `ghost` and `small` as a button in a line; the advanced filter's rule as
 * a field beside its property's.
 */
export const OperatorSelect: React.FC<{
	filter: TFilter;
	properties: TProperty[];
	onChange: (filter: TFilter) => void;
	variant?: 'default' | 'ghost';
	className?: string;
}> = (props) => {
	const { filter, properties, onChange, variant = 'default', className } = props;
	const conditions = conditionsFor(filterType(filter.property, properties));
	const known = conditions.some((c) => c.op === filter.op);
	const options = [
		...(known ? [] : [{ value: filter.op, label: filter.op.replaceAll('_', ' ') }]),
		...conditions.map((c) => ({ value: c.op, label: c.label }))
	];
	return (
		<Select
			kind="dropdown"
			variant={variant}
			// size: a rule's quiet Is ⌄ is a row's, its field a regular control
			size={variant === 'ghost' ? 'small' : 'regular'}
			value={filter.op}
			label="Condition"
			options={options}
			onValueChange={(op) => onChange(withOperator(filter, op))}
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
	buttonVariants({ variant: 'default', size: 'regular' }),
	'min-w-0 flex-1 justify-start text-left text-sm font-normal'
);

/** A rule's value as a button opening the same editor as a filter's chip */
const ValueButton: React.FC<{
	filter: TFilter;
	property: TProperty | undefined;
	onChange: (value: unknown) => void;
}> = (props) => {
	const { filter, property, onChange } = props;
	const [isOpen, setIsOpen] = React.useState(false);
	const text = filterValueText(filter, property);
	return (
		<Popover open={isOpen} opener="trigger" onOpenChange={setIsOpen}>
			<PopoverTrigger aria-label="Filter value" className={VALUE_TRIGGER}>
				{property != null ? <PropertyIcon property={property} /> : null}
				{filter.value == null || text === '' ? (
					<span className="text-faint">Choose</span>
				) : (
					<span className="truncate">{text}</span>
				)}
			</PopoverTrigger>
			<PopoverContent className="w-(--w-menu) p-(--menu-inset)">
				<FilterValueEditor
					filter={filter}
					property={property}
					onChange={onChange}
					onDone={() => setIsOpen(false)}
				/>
			</PopoverContent>
		</Popover>
	);
};
