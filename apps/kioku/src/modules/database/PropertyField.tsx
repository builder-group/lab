import { ArrowUpRight, FileText, X } from 'lucide-react';
import React from 'react';
import {
	Button,
	Calendar,
	Popover,
	PopoverContent,
	SearchList,
	Switch,
	type TSearchListItem
} from '@/components';
import { cn } from '@/lib';
import { joinPath, tryOrTell, useWorkspace } from '../workspace';
import { DATABASE_FILE } from '../workspace/tree';
import {
	COMPUTED_TYPES,
	isEditableRelation,
	localDate,
	parseInput,
	resolveDatabase,
	STATUS_GROUPS,
	type TDatabaseSchema,
	type TProperty,
	type TPropertyType
} from './database';
import { formatDate, readDate, readLinks, readList, writeDate, type TDateValue } from './format';
import { OptionBadge, PropertyValue } from './PropertyValue';
import { withOptions } from './schema-edit';
import { useRowSearch } from './use-database';

/** Types edited as text in place; the others open a picker */
const TEXT_TYPES = new Set<TPropertyType>(['text', 'number', 'url', 'email', 'phone']);

/** Whether a property can be changed from a cell or a page's properties */
export function isEditable(property: TProperty): boolean {
	return property.type === 'relation'
		? isEditableRelation(property)
		: !COMPUTED_TYPES.has(property.type);
}

export function isTextType(type: TPropertyType): boolean {
	return TEXT_TYPES.has(type);
}

/**
 * A property value that edits like Notion: text in place, options, dates and relations in a picker under it,
 * checkboxes in one click. The table and a page's properties decide when editing starts.
 */
export const PropertyField: React.FC<TPropertyFieldProps> = (props) => {
	const {
		property,
		value,
		row,
		schemas,
		isEditing,
		onEditingChange,
		initialText = null,
		onChange,
		variant,
		readOnly = false,
		className
	} = props;
	const workspace = useWorkspace();
	const anchorRef = React.useRef<HTMLDivElement>(null);
	const canEdit = !readOnly && isEditable(property);
	const editing = isEditing && canEdit;
	const close = (): void => onEditingChange(false);

	const display = (
		<PropertyValue
			property={property}
			value={value}
			isWrapped={variant === 'property'}
			isClipped={variant !== 'cell'}
			isFullLink={variant === 'property'}
			onOpenRow={(path) => workspace.open(path)}
			onToggle={canEdit ? (checked) => onChange(checked) : undefined}
		/>
	);
	const isEmpty = readList(value).length === 0 && property.type !== 'checkbox';

	let editor: React.ReactNode = null;
	if (editing && property.type !== 'checkbox' && !isTextType(property.type)) {
		editor = (
			<Popover open onOpenChange={(isOpen) => !isOpen && close()}>
				<PopoverContent
					anchor={anchorRef}
					sideOffset={variant === 'cell' ? 0 : 4}
					className="flex max-h-[min(22rem,var(--available-height))] w-64 flex-col overflow-hidden p-0"
				>
					{property.type === 'date' ? (
						<DateEditor value={value} onChange={onChange} onDone={close} />
					) : property.type === 'relation' ? (
						<RelationEditor
							property={property}
							value={value}
							row={row}
							schemas={schemas}
							initialQuery={initialText ?? ''}
						/>
					) : (
						<OptionEditor
							property={property}
							value={value}
							folder={row.folder}
							initialQuery={initialText ?? ''}
							onChange={onChange}
							onDone={close}
						/>
					)}
				</PopoverContent>
			</Popover>
		);
	}

	return (
		<div
			ref={anchorRef}
			data-property={property.name}
			onClick={() => {
				if (canEdit && !editing && property.type !== 'checkbox') {
					onEditingChange(true);
				}
			}}
			className={cn('group/cell flex min-w-0 items-center', className)}
		>
			{editing && isTextType(property.type) ? (
				<TextEditor
					property={property}
					value={value}
					initialText={initialText}
					onCommit={(next) => {
						close();
						if (next !== undefined) {
							onChange(next);
						}
					}}
				/>
			) : isEmpty && variant === 'property' ? (
				<span className="text-muted-foreground-3 text-sm">{canEdit ? 'Empty' : ''}</span>
			) : (
				display
			)}
			{editor}
		</div>
	);
};

export interface TPropertyFieldProps {
	property: TProperty;
	value: unknown;
	/** The row the value belongs to, for relations and new options */
	row: { folder: string; path: string };
	schemas: ReadonlyMap<string, TDatabaseSchema>;
	isEditing: boolean;
	onEditingChange: (isEditing: boolean) => void;
	/** A key typed on a selected cell, which replaces the text as editing starts */
	initialText?: string | null;
	onChange: (value: unknown) => void;
	/** A one-line table cell, or a row of a page's properties where badges wrap and chips open pages */
	variant: 'cell' | 'property';
	readOnly?: boolean;
	className?: string;
}

/** Text, numbers and links typed in place. Enter and leaving the field save; Escape keeps the old value. */
const TextEditor: React.FC<{
	property: TProperty;
	value: unknown;
	initialText: string | null;
	/** The new value, or `undefined` when nothing changed */
	onCommit: (value: unknown) => void;
}> = (props) => {
	const { property, value, initialText, onCommit } = props;
	const original = value == null ? '' : String(value);
	const [draft, setDraft] = React.useState(initialText ?? original);
	const doneRef = React.useRef(false);
	const commit = (cancel: boolean): void => {
		if (doneRef.current) {
			return;
		}
		doneRef.current = true;
		onCommit(cancel || draft === original ? undefined : parseInput(property.type, draft));
	};
	return (
		<input
			autoFocus
			value={draft}
			inputMode={property.type === 'number' ? 'decimal' : undefined}
			aria-label={property.name}
			onChange={(e) => setDraft(e.target.value)}
			onFocus={(e) => {
				if (initialText == null) {
					e.currentTarget.select();
				}
			}}
			onBlur={() => commit(false)}
			onKeyDown={(e) => {
				e.stopPropagation();
				if (e.key === 'Enter') {
					commit(false);
				} else if (e.key === 'Escape') {
					commit(true);
				}
			}}
			className="text-foreground h-full w-full min-w-0 bg-transparent text-sm outline-none"
		/>
	);
};

/**
 * Select, status and multi-select options with search. Status options are grouped as To-do, In progress and
 * Complete; select and multi-select options can be created by typing a new name.
 */
const OptionEditor: React.FC<{
	property: TProperty;
	value: unknown;
	folder: string;
	initialQuery: string;
	onChange: (value: unknown) => void;
	onDone: () => void;
}> = (props) => {
	const { property, value, folder, initialQuery, onChange, onDone } = props;
	const workspace = useWorkspace();
	const [query, setQuery] = React.useState(initialQuery);
	const isMulti = property.type === 'multi_select';
	const chosen = readList(value);
	const options = property.options ?? [];
	// Values typed elsewhere that aren't options still show, so they can be removed
	const all = [...options, ...chosen.filter((c) => !options.includes(c))];
	const groupOf = (option: string): string | undefined =>
		property.type === 'status'
			? STATUS_GROUPS.find((g) => g.group === (property.groups?.[option] ?? 'todo'))?.label
			: undefined;
	const ordered =
		property.type === 'status'
			? STATUS_GROUPS.flatMap((g) =>
					all.filter((o) => (property.groups?.[o] ?? 'todo') === g.group)
				)
			: all;
	const items: TSearchListItem<string>[] = ordered.map((option) => ({
		value: option,
		label: option,
		group: groupOf(option),
		isSelected: chosen.includes(option),
		content: <OptionBadge property={property} option={option} />
	}));

	const toggle = (option: string): void => {
		if (!isMulti) {
			onChange(chosen[0] === option ? null : option);
			onDone();
			return;
		}
		const next = chosen.includes(option) ? chosen.filter((c) => c !== option) : [...chosen, option];
		onChange(next.length ? next : null);
		setQuery('');
	};

	const create = async (name: string): Promise<void> => {
		const path = joinPath(folder, DATABASE_FILE);
		const text = await workspace.read(path);
		await workspace.write(
			path,
			withOptions(text, property.name, [...options.map((o) => ({ name: o })), { name }])
		);
		await workspace.versions.refresh();
		toggle(name);
	};

	return (
		<SearchList
			items={items}
			query={query}
			onQueryChange={setQuery}
			onSelect={toggle}
			onCreate={property.type === 'status' ? undefined : (name) => void create(name)}
			onBackspace={
				isMulti && chosen.length > 0
					? () => onChange(chosen.length > 1 ? chosen.slice(0, -1) : null)
					: undefined
			}
			placeholder={property.type === 'status' ? 'Search status' : 'Search or create'}
			emptyText="No options"
			header={
				isMulti
					? chosen.map((option) => (
							<span key={option} className="inline-flex items-center">
								<OptionBadge property={property} option={option} />
								<button
									type="button"
									aria-label={`Remove ${option}`}
									onClick={() => toggle(option)}
									className="text-icon-muted hover:text-foreground flex size-4 items-center justify-center"
								>
									<X className="size-3" />
								</button>
							</span>
						))
					: null
			}
		/>
	);
};

/**
 * A day or a range picked on a calendar, like Notion's date picker. Picking a day saves it; with an end date,
 * the first pick is the start and the second the end.
 */
const DateEditor: React.FC<{
	value: unknown;
	onChange: (value: unknown) => void;
	onDone: () => void;
}> = (props) => {
	const { value, onChange, onDone } = props;
	const stored = readDate(value);
	const [date, setDate] = React.useState<TDateValue | null>(stored);
	const [isRange, setIsRange] = React.useState(stored?.end != null);
	const [pickingEnd, setPickingEnd] = React.useState(false);
	const [today] = React.useState(() => localDate(new Date()));
	const save = (next: TDateValue | null): void => {
		setDate(next);
		onChange(writeDate(next));
	};
	// A time written in the file stays when another day is picked
	const withTime = (day: string, previous: string | undefined): string =>
		previous != null && previous.length > 10 ? day + previous.slice(10) : day;

	const pick = (day: string): void => {
		if (!isRange) {
			save({ start: withTime(day, date?.start), end: null });
			onDone();
			return;
		}
		if (!pickingEnd || date == null) {
			const end = date?.end != null && date.end >= day ? date.end : day;
			save({ start: withTime(day, date?.start), end });
			setPickingEnd(true);
			return;
		}
		const [start, end] = day < date.start ? [day, date.start] : [date.start, day];
		save({ start, end });
		setPickingEnd(false);
	};

	return (
		<div className="flex flex-col">
			<div className="border-border-1 flex h-9 items-center border-b-[0.5px] px-3 text-sm">
				{date == null ? (
					<span className="text-muted-foreground-3">Pick a day</span>
				) : (
					<span className="text-foreground">{formatDate(date)}</span>
				)}
			</div>
			<Calendar
				start={date?.start.slice(0, 10) ?? null}
				end={date?.end?.slice(0, 10) ?? null}
				today={today}
				onPick={pick}
				className="p-1"
			/>
			<div className="border-border-1 flex flex-col border-t-[0.5px] p-1">
				<label className="text-foreground flex h-7 items-center gap-2 px-2 text-sm">
					<span className="flex-1">End date</span>
					<Switch
						checked={isRange}
						onCheckedChange={(checked) => {
							setIsRange(checked);
							setPickingEnd(checked);
							if (!checked && date != null) {
								save({ start: date.start, end: null });
							}
						}}
					/>
				</label>
				<Button
					variant="ghost"
					size="xs"
					className="justify-start"
					disabled={date == null}
					onClick={() => {
						save(null);
						onDone();
					}}
				>
					Clear
				</Button>
			</div>
		</div>
	);
};

/**
 * Pages of the related database, searched by title. Picking one links it and picking a linked one unlinks it,
 * written to whichever row holds the relation.
 */
const RelationEditor: React.FC<{
	property: TProperty;
	value: unknown;
	row: { folder: string; path: string };
	schemas: ReadonlyMap<string, TDatabaseSchema>;
	initialQuery: string;
}> = (props) => {
	const { property, value, row, schemas, initialQuery } = props;
	const workspace = useWorkspace();
	const [query, setQuery] = React.useState(initialQuery);
	const linked = readLinks(value).filter((l) => l.path != null) as {
		path: string;
		title: string;
	}[];
	const target =
		property.isReverse === true
			? (property.database ?? null)
			: property.database == null
				? null
				: resolveDatabase(property.database, [...schemas.keys()]);

	const results = useRowSearch(target, query);

	const linkedPaths = new Set(linked.map((l) => l.path));
	const needle = query.trim().toLowerCase();
	const toItem = (
		link: { path: string; title: string },
		group: string
	): TSearchListItem<string> => ({
		value: link.path,
		label: link.title,
		group,
		isSelected: linkedPaths.has(link.path),
		content: (
			<>
				<FileText className="text-icon-muted size-3.5" />
				<span className="truncate">{link.title}</span>
				{linkedPaths.has(link.path) ? (
					<button
						type="button"
						aria-label={`Open ${link.title}`}
						onPointerDown={(e) => e.stopPropagation()}
						onClick={(e) => {
							e.stopPropagation();
							workspace.open(link.path);
						}}
						className="text-icon-muted hover:text-foreground ml-auto flex size-5 shrink-0 items-center justify-center rounded-md"
					>
						<ArrowUpRight className="size-3.5" />
					</button>
				) : null}
			</>
		)
	});
	const items = [
		...linked
			.filter((l) => needle === '' || l.title.toLowerCase().includes(needle))
			.map((l) => toItem(l, 'Linked')),
		...results
			.filter((r) => !linkedPaths.has(r.path))
			.map((r) => toItem(r, linked.length > 0 ? 'Link another page' : ''))
	];

	if (target == null) {
		return (
			<p className="text-muted-foreground-2 px-3 py-2.5 text-sm">
				{property.database ?? 'The related database'} isn't in this workspace
			</p>
		);
	}
	return (
		<SearchList
			items={items}
			isFiltered
			query={query}
			onQueryChange={setQuery}
			onSelect={(path) =>
				void tryOrTell(`Couldn't change ${property.name}`, () =>
					workspace.linkRow(row.folder, row.path, property.name, path, !linkedPaths.has(path))
				)
			}
			placeholder={`Link a page from ${target.split('/').pop() ?? target}`}
			emptyText="No pages"
		/>
	);
};
