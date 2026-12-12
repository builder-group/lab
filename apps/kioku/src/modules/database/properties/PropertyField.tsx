import React from 'react';
import {
	DatePicker,
	EllipsisIcon,
	IconButton,
	Popover,
	PopoverContent,
	PopoverItem,
	PopoverSubContent,
	PopoverSubmenu,
	PopoverSubTrigger,
	SearchList,
	tryOrTell,
	type TSearchListItem
} from '@/components';
import { cn, isComposingKey, rankMatch } from '@/lib';
import { PLACE_ICONS } from '@/ui';
import type { TLine, TLineEdit } from '../../editor';
import { TypedLine } from '../../links';
import {
	baseName,
	hasNoSyntax,
	opensPage,
	openTargetOf,
	PageIcon,
	useTextLine,
	useWorkspace
} from '../../workspace';
import {
	isComputedType,
	parseInput,
	STATUS_GROUPS,
	type TProperty,
	type TPropertyType
} from '../database';
import { useIsViewReadOnly } from '../read-only';
import { useRowSearch, type TFoundRow } from '../use-database';
import { FilesEditor } from './FilesField';
import { DATE_FORMATS, hasValue, readDate, readLinks, readList } from './format';
import { OptionPopover, optionsOf, tellingEdit, useOptionOrder } from './PropertyMenu';
import { OptionBadge, PropertyValue } from './PropertyValue';

/** Types edited as text in place; the others open a picker */
const TEXT_TYPES = new Set<TPropertyType>(['text', 'number', 'url', 'email', 'phone']);

/** Whether a property can be changed from a cell or a page's properties */
export function isEditable(property: TProperty): boolean {
	return property.type === 'relation' || !isComputedType(property.type);
}

export function isTextType(type: TPropertyType): boolean {
	return TEXT_TYPES.has(type);
}

/**
 * A property value that edits like Notion: text in place, options, dates and relations in a picker under it,
 * checkboxes in one click. The table, a card and a page's properties decide when editing starts.
 */
export const PropertyField: React.FC<TPropertyFieldProps> = (props) => {
	const {
		property,
		value,
		row,
		paths = [row.path],
		isEditing,
		onEditingChange,
		initialText = null,
		onChange,
		variant,
		isWrapped = false,
		readOnly = false,
		onCreateOption,
		setup,
		className
	} = props;
	const workspace = useWorkspace();
	const anchorRef = React.useRef<HTMLDivElement>(null);
	const isReadOnly = useIsViewReadOnly();
	const canEdit = !readOnly && !isReadOnly && (isEditable(property) || setup != null);
	const editing = isEditing && canEdit;
	const close = (): void => onEditingChange(false);
	// A text typed with mentions or links, until Rust has written it as a value
	const [typed, setTyped] = React.useState<TLine | null>(null);
	const commitLine = (edit: TLineEdit): void => {
		if (edit.text != null && hasNoSyntax(edit.text)) {
			onChange(parseInput('text', edit.text));
			return;
		}
		setTyped(edit);
		void tryOrTell(`Couldn't change ${property.name}`, async () =>
			onChange(await workspace.texts.write(edit.content))
		).finally(() => setTyped(null));
	};

	const display = (
		<PropertyValue
			property={property}
			value={value}
			isWrapped={variant === 'property' || isWrapped}
			// A card's values keep to its width, chips wrapping and text ending in an ellipsis
			isClipped={variant === 'property' ? false : variant === 'card' || !isWrapped}
			isFullLink={variant === 'property'}
			onOpenRow={(path, press) => workspace.tabs.open(path, openTargetOf(press))}
			// A click on a relation's chip in a cell or on a card opens its picker, as Notion's does, and ⌘-click the page;
			// a card's pages it can't change, such as a rollup's, open with a click
			isChipOpenedByModifier={variant === 'cell' || (variant === 'card' && canEdit)}
			onToggle={canEdit ? (checked) => onChange(checked) : undefined}
			rowPath={row.path}
			typed={typed}
		/>
	);
	const isEmpty = !hasValue(property, value) && typed == null;

	const isOptionEditor = ['select', 'multi_select', 'status'].includes(property.type);
	const textEditor = (isWrapping: boolean): React.ReactNode =>
		property.type === 'text' ? (
			<TextLineEditor
				label={property.name}
				text={value == null ? '' : String(value)}
				path={row.path}
				initialText={initialText}
				isPageProperty={variant === 'property'}
				onEnd={(edit) => {
					close();
					if (edit != null) {
						commitLine(edit);
					}
				}}
			/>
		) : (
			<TextEditor
				property={property}
				value={value}
				initialText={initialText}
				isWrapping={isWrapping}
				onCommit={(next) => {
					close();
					if (next !== undefined) {
						onChange(next);
					}
				}}
			/>
		);
	let editor: React.ReactNode = null;
	if (editing && setup != null) {
		// A worked-out value's setup under its cell, as Notion's rollup cell opens it
		editor = (
			<Popover open opener={anchorRef} onOpenChange={(isOpen) => !isOpen && close()}>
				<PopoverContent
					anchor={anchorRef}
					finalFocus={variant === 'cell' ? false : undefined}
					sideOffset={4}
					aria-label={`${property.name} setup`}
					className="flex w-(--w-menu) flex-col gap-2 p-(--popover-inset)"
				>
					{setup}
				</PopoverContent>
			</Popover>
		);
	} else if (editing && variant !== 'property' && isTextType(property.type)) {
		// Notion's cell editor: a box over the cell, as wide as it, whose text wraps so a long value reads whole. On a
		// card the box is over the value, at least a menu wide and at most as wide as the text, at the card's size.
		editor = (
			// It covers its cell, and ends as its field loses focus
			<Popover open opener={null}>
				<PopoverContent
					anchor={anchorRef}
					finalFocus={variant === 'cell' ? false : undefined}
					isInPlace
					className={cn(
						'transition-none',
						variant === 'cell'
							? 'w-(--anchor-width) px-2 py-2 text-(length:--content-table)'
							: 'w-max max-w-[min(32rem,var(--available-width))] min-w-(--w-menu-sm) px-2 py-1.5 text-(length:--content-card) [--value-line:var(--content-card-line)] [--value-text:var(--content-card)]'
					)}
				>
					{textEditor(true)}
				</PopoverContent>
			</Popover>
		);
	} else if (editing && property.type !== 'checkbox' && !isTextType(property.type)) {
		editor = (
			<Popover open opener={anchorRef} onOpenChange={(isOpen) => !isOpen && close()}>
				<PopoverContent
					anchor={anchorRef}
					// A table takes the focus back itself, so the keys go on moving between cells
					finalFocus={variant === 'cell' ? false : undefined}
					// Tab goes on to the next cell, as from a text, once the picker's field has taken what is typed in it
					onKeyDown={(e) => {
						const isOwn = e.currentTarget.contains(e.target as Node);
						if (variant === 'cell' && e.key === 'Tab' && isOwn) {
							e.preventDefault();
							close();
						}
					}}
					// An option picker opens over its cell or card value, its chips where the value was, as Notion's does; it
					// keeps a menu's corners, being a menu of rows
					sideOffset={
						variant === 'property' ? 4 : isOptionEditor ? ({ anchor }) => -anchor.height : 0
					}
					className={cn(
						'flex w-(--w-menu) flex-col overflow-hidden p-0',
						// size: the date picker is as tall as Notion's; lists scroll inside their 22rem
						property.type === 'date'
							? 'overflow-y-auto'
							: 'max-h-[min(22rem,var(--available-height))]'
					)}
				>
					{property.type === 'date' ? (
						<DateEditor
							property={property}
							value={value}
							// A page outside a database has no database.yaml to keep a format in
							folder={onCreateOption == null ? row.folder : null}
							onChange={onChange}
							onDone={close}
						/>
					) : property.type === 'files' ? (
						<FilesEditor value={value} rowPath={row.path} onChange={onChange} />
					) : property.type === 'relation' ? (
						<RelationEditor
							property={property}
							value={value}
							folder={row.folder}
							paths={paths}
							initialQuery={initialText ?? ''}
						/>
					) : (
						<OptionEditor
							property={property}
							value={value}
							folder={row.folder}
							onCreate={onCreateOption}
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
			{editing && variant === 'property' && isTextType(property.type) ? (
				textEditor(false)
			) : isEmpty && variant === 'property' ? (
				// Like Notion, also for values worked out, such as rollups
				<span className="text-faint text-sm">Empty</span>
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
	/** The rows a relation's pick links, several while they are selected; left out, `row` alone */
	paths?: readonly string[];
	isEditing: boolean;
	onEditingChange: (isEditing: boolean) => void;
	/** A key typed on a selected cell, which replaces the text as editing starts */
	initialText?: string | null;
	onChange: (value: unknown) => void;
	/**
	 * A one-line table cell; a value on a board's or gallery's card or a list's row, which edits as a cell does over
	 * the value itself; or a row of a page's properties where badges wrap and chips open pages
	 */
	variant: 'cell' | 'card' | 'property';
	/** A cell whose view wraps its column, so text and badges take more lines */
	isWrapped?: boolean;
	readOnly?: boolean;
	/** Adds a new option where the row has no database to add it to, such as a page outside one */
	onCreateOption?: (option: string) => Promise<void>;
	/**
	 * The setup of a value worked out, such as a rollup's Relation, Property and Calculate, which a click on it opens
	 * as Notion's rollup cell does; left out, it opens nothing
	 */
	setup?: React.ReactNode;
	className?: string;
}

/** A text property typed in place, with the `@` and `[[` menu of a page's text, once what it holds is read */
const TextLineEditor: React.FC<{
	label: string;
	text: string;
	path: string;
	initialText: string | null;
	/** Among a page's properties, where it keeps the lines it shows in and Tab goes on to the next field */
	isPageProperty: boolean;
	onEnd: (typed: TLineEdit | null) => void;
}> = (props) => {
	const { text, isPageProperty, ...rest } = props;
	const line = useTextLine(text);
	return line == null ? null : (
		<TypedLine
			line={line}
			{...rest}
			hasTab={!isPageProperty}
			hasLineBreaks
			className={cn('w-full break-words', isPageProperty ? 'text-value' : 'leading-5')}
		/>
	);
};

/**
 * Numbers, web addresses, emails and phones typed in place, on one line or wrapping as a cell's box does. Enter,
 * Escape, Tab and leaving the field save what was typed, as Notion's do.
 */
const TextEditor: React.FC<{
	property: TProperty;
	value: unknown;
	initialText: string | null;
	/** Whether the text wraps and the field grows with it, one line of the value staying one line */
	isWrapping: boolean;
	/** The new value, or `undefined` when nothing changed */
	onCommit: (value: unknown) => void;
}> = (props) => {
	const { property, value, initialText, isWrapping, onCommit } = props;
	const original = value == null ? '' : String(value);
	const [draft, setDraft] = React.useState(initialText ?? original);
	const doneRef = React.useRef(false);
	const commit = (): void => {
		if (doneRef.current) {
			return;
		}
		doneRef.current = true;
		onCommit(draft === original ? undefined : parseInput(property.type, draft));
	};
	const field = {
		'autoFocus': true,
		'value': draft,
		'inputMode': property.type === 'number' ? ('decimal' as const) : undefined,
		'aria-label': property.name,
		// The caret after the text, as Notion's editors open, so a click and a key add to the value
		'onFocus': (e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => {
			const end = e.currentTarget.value.length;
			e.currentTarget.setSelectionRange(end, end);
		},
		'onBlur': commit,
		'onKeyDown': (e: React.KeyboardEvent) => {
			e.stopPropagation();
			if (isComposingKey(e)) {
				return;
			}
			// Tab goes on to the next cell from a cell's box, and on a page to the next field
			if (e.key === 'Enter' || e.key === 'Escape' || (isWrapping && e.key === 'Tab')) {
				e.preventDefault();
				commit();
			}
		}
	};
	if (!isWrapping) {
		return (
			<input
				{...field}
				onChange={(e) => setDraft(e.target.value)}
				className="text-base-content text-value h-full w-full min-w-0 bg-transparent outline-none"
			/>
		);
	}
	const text = cn(
		'col-start-1 row-start-1 leading-5 break-words whitespace-pre-wrap',
		property.type === 'number' && 'text-right'
	);
	return (
		// As tall as its text: an unseen copy of it sizes the field, and a line break pasted in becomes a space
		<span className="grid">
			<span aria-hidden className={cn(text, 'invisible')}>{`${draft} `}</span>
			<textarea
				{...field}
				rows={1}
				onChange={(e) => setDraft(e.target.value.replace(/\r?\n/g, ' '))}
				className={cn(
					text,
					'text-base-content resize-none overflow-hidden bg-transparent outline-none'
				)}
			/>
		</span>
	);
};

/**
 * Select, status and multi-select options with search. Status options are grouped as To-do, In progress and
 * Complete; select and multi-select options can be created by typing a new name. As in Notion, an option's ⋮⋮ drags
 * it into another order, the others sliding aside, and its ⋯ opens its menu beside the picker.
 */
const OptionEditor: React.FC<{
	property: TProperty;
	value: unknown;
	folder: string;
	initialQuery: string;
	onCreate?: (option: string) => Promise<void>;
	onChange: (value: unknown) => void;
	onDone: () => void;
}> = (props) => {
	const { property, value, folder, initialQuery, onCreate, onChange, onDone } = props;
	const workspace = useWorkspace();
	const [query, setQuery] = React.useState(initialQuery);
	const isMulti = property.type === 'multi_select';
	const chosen = readList(value);
	const options = property.options ?? [];
	// Values typed elsewhere that aren't options still show, so they can be removed
	const others = chosen.filter((c) => !options.includes(c));
	const order = useOptionOrder(property, (next) =>
		tellingEdit(workspace, folder, property.name).editSchema({
			kind: 'setProperty',
			name: property.name,
			options: next
		})
	);
	const groupOf = (option: string): string | undefined =>
		property.type === 'status'
			? STATUS_GROUPS.find((g) => g.group === (property.groups?.[option] ?? 'todo'))?.label
			: undefined;
	// The option whose ⋯ was clicked, its menu beside the picker to rename, recolor or delete it, as Notion's
	const [editing, setEditing] = React.useState<string | null>(null);
	const listRef = React.useRef<HTMLDivElement>(null);
	const rowOf = (option: string): Element | null =>
		listRef.current?.querySelector(`[role="option"][aria-label="${CSS.escape(option)}"]`) ?? null;
	const isOption = (option: string): boolean => options.includes(option);
	// While a search hides some, none is dragged, its ⋮⋮ keeping its room; a page outside a database has no order
	const isOrdered = query.trim() === '';
	const all = [...order.names, ...others];
	const listed =
		property.type === 'status'
			? STATUS_GROUPS.flatMap((g) => all.filter((option) => groupOf(option) === g.label))
			: all;
	const items: TSearchListItem<string>[] = listed.map((option) => ({
		value: option,
		label: option,
		group: groupOf(option),
		isChecked: chosen.includes(option),
		// The ⋮⋮'s room on a row that doesn't drag, so every option's chip starts at one edge
		leading:
			onCreate != null || (isOrdered && isOption(option)) ? undefined : (
				<span className="size-icon-sm" />
			),
		content: <OptionBadge property={property} option={option} />,
		trailing: isOption(option) ? (
			<IconButton
				label={`Edit ${option}`}
				// What opened the option's menu, which a second press closes, rather than the row's ⋮⋮
				data-option-menu=""
				// Out of the Tab order, so Tab doesn't walk every option; → or ⌘Enter opens it from the search
				tabIndex={-1}
				onPointerDown={(e) => e.preventDefault()}
				onClick={(e) => {
					e.stopPropagation();
					setEditing(option);
				}}
			>
				<EllipsisIcon />
			</IconButton>
		) : undefined
	}));

	// A new option is written before it is picked, by when Tab can have gone on to another cell
	const isShownRef = React.useRef(true);
	React.useEffect(() => {
		isShownRef.current = true;
		return () => {
			isShownRef.current = false;
		};
	}, []);

	const toggle = (option: string): void => {
		// Picking the chosen option keeps it, so Enter on a cell's open picker changes nothing, as in Notion
		if (!isMulti) {
			if (chosen[0] !== option) {
				onChange(option);
			}
			if (isShownRef.current) {
				onDone();
			}
			return;
		}
		const next = chosen.includes(option) ? chosen.filter((c) => c !== option) : [...chosen, option];
		onChange(next.length ? next : null);
		setQuery('');
	};

	const remove = (option: string): void => {
		const next = chosen.filter((c) => c !== option);
		onChange(next.length ? next : null);
	};

	const create = async (name: string): Promise<void> => {
		if (onCreate != null) {
			await onCreate(name);
			toggle(name);
			return;
		}
		const added = [...optionsOf(property), { name }];
		await workspace.databases.edit(folder, {
			kind: 'setProperty',
			name: property.name,
			options: added
		});
		toggle(name);
	};

	return (
		<div ref={listRef} className="flex min-h-0 flex-col">
			<SearchList
				items={items}
				query={query}
				onQueryChange={setQuery}
				sortable={
					isOrdered && onCreate == null
						? { items: order.names, onMove: order.onMove, canMove: order.canMove }
						: undefined
				}
				isPickedByTab
				onSelect={toggle}
				onItemMenu={(option) => {
					if (isOption(option)) {
						setEditing(option);
					}
				}}
				onCreate={property.type === 'status' ? undefined : (name) => void create(name)}
				onBackspace={
					chosen.length > 0
						? () => onChange(chosen.length > 1 ? chosen.slice(0, -1) : null)
						: undefined
				}
				// Opens with the chosen options checked and none highlighted, as Notion's, so Enter keeps the value and
				// closes; a query highlights its first match
				initialHighlight={query !== '' ? 0 : -1}
				onEnterWithoutHighlight={onDone}
				// The new option as the chip it will be, in the color it will get, as Notion's Create shows it
				renderCreate={(name) => (
					<OptionBadge property={property} option={name} className="min-w-0" />
				)}
				// A status's options are under their groups' labels, which say it already
				hint={property.type === 'status' ? undefined : 'Select an option or create one'}
				placeholder={property.type === 'status' ? 'Search status' : 'Search or create'}
				emptyText="No options"
				header={
					chosen.length > 0
						? chosen.map((option) => (
								<OptionBadge
									key={option}
									property={property}
									option={option}
									onRemove={() => remove(option)}
								/>
							))
						: null
				}
			/>
			{editing != null ? (
				<OptionPopover
					key={editing}
					place="beside"
					anchor={() => rowOf(editing)}
					// The row's ⋯
					opener={() => rowOf(editing)?.querySelector('[data-option-menu]') ?? null}
					isOpen
					onOpenChange={(isOpen) => !isOpen && setEditing(null)}
					// The keys go back to the picker's search
					finalFocus={() => listRef.current?.querySelector('input') ?? null}
					folder={folder}
					property={property}
					option={editing}
					{...tellingEdit(workspace, folder, property.name)}
					onRenamed={setEditing}
				/>
			) : null}
		</div>
	);
};

/**
 * A date property's value in the shared date picker, changed to the day or range picked, with the property's Date
 * format as Notion's picker has it when the row is in a database
 */
const DateEditor: React.FC<{
	property: TProperty;
	value: unknown;
	/** The database's folder, `null` outside one */
	folder: string | null;
	onChange: (value: unknown) => void;
	onDone: () => void;
}> = (props) => {
	const { property, value, folder, onChange, onDone } = props;
	const workspace = useWorkspace();
	const format = property.dateFormat ?? 'default';
	const setFormat = (next: string): void => {
		if (folder == null) {
			return;
		}
		const settings = { format: next === 'default' ? null : next };
		void tryOrTell(`Couldn't change ${property.name}`, () =>
			workspace.databases.edit(folder, { kind: 'setProperty', name: property.name, settings })
		);
	};
	return (
		<DatePicker
			value={readDate(value)}
			// Rust writes the date it is handed as the format stores dates, see `PropertyChanges`
			onChange={onChange}
			onDone={onDone}
			settings={
				// Notion's Date format ›, its formats beside the picker
				folder != null ? (
					<PopoverSubmenu>
						<PopoverSubTrigger value={DATE_FORMATS.find((f) => f.value === format)?.label}>
							Date format
						</PopoverSubTrigger>
						<PopoverSubContent aria-label="Date format" closeOnClick>
							{DATE_FORMATS.map((f) => (
								<PopoverItem
									key={f.value}
									isChecked={f.value === format}
									onClick={() => setFormat(f.value)}
								>
									{f.label}
								</PopoverItem>
							))}
						</PopoverSubContent>
					</PopoverSubmenu>
				) : null
			}
		/>
	);
};

/**
 * Pages of the related database, searched by title. Picking one links it to the rows at `paths` and picking a linked
 * one unlinks it, written to whichever row holds the relation.
 */
const RelationEditor: React.FC<{
	property: TProperty;
	value: unknown;
	folder: string;
	paths: readonly string[];
	initialQuery: string;
}> = (props) => {
	const { property, value, folder, paths, initialQuery } = props;
	const workspace = useWorkspace();
	const [query, setQuery] = React.useState(initialQuery);
	// Each row by the title tables show it with, such as a day's page as the day
	const linked = readLinks(value).flatMap((l) =>
		l.path != null ? [{ path: l.path, title: workspace.tree.pageTitle(l.path) }] : []
	);
	const target = property.databaseFolder ?? null;

	const results = useRowSearch(target, query);

	const linkedPaths = new Set(linked.map((l) => l.path));
	const needle = query.trim();
	const toItem = (link: TFoundRow, group?: string): TSearchListItem<string> => ({
		value: link.path,
		label: link.title,
		group,
		isChecked: linkedPaths.has(link.path),
		content: (
			<>
				<PageIcon path={link.path} />
				<span className="truncate">{link.title}</span>
				{linkedPaths.has(link.path) ? (
					<IconButton
						label={`Open ${link.title}`}
						onPointerDown={(e) => e.stopPropagation()}
						{...opensPage((target, e) => {
							e.stopPropagation();
							workspace.tabs.open(link.path, target);
						})}
						// Shown on the row under the pointer or the keys, as every open icon on a linked page
						className="text-faint ml-auto opacity-0 group-hover/item:opacity-100 group-data-highlighted/item:opacity-100 focus-visible:opacity-100"
					>
						<PLACE_ICONS.full_page />
					</IconButton>
				) : null}
			</>
		)
	});
	const items = [
		...linked
			.filter(
				(l) =>
					needle === '' ||
					rankMatch(l.title, needle) != null ||
					rankMatch(baseName(l.path), needle) != null
			)
			.map((l) => toItem(l, 'Linked')),
		...(results ?? [])
			.filter((r) => !linkedPaths.has(r.path))
			.map((r) => toItem(r, linked.length > 0 ? 'Link another page' : undefined))
	];

	if (target == null) {
		return (
			<p className="text-subtle px-3 py-2.5 text-sm">
				{property.database ?? 'The related database'} isn't in this workspace
			</p>
		);
	}
	return (
		// Never shorter than it was, so the picker stays on the side of the cell it opened on as typing narrows it
		<div ref={keepHeight} className="flex min-h-0 flex-col">
			<SearchList
				items={items}
				isFiltered
				isPickedByTab
				query={query}
				onQueryChange={setQuery}
				onSelect={(path) =>
					void tryOrTell(`Couldn't change ${property.name}`, () =>
						workspace.content.relate(
							folder,
							paths,
							property.name,
							linkedPaths.has(path) ? { link: [], unlink: [path] } : { link: [path], unlink: [] }
						)
					)
				}
				placeholder={`Link a page from ${workspace.tree.titleOf(target)}`}
				emptyText="No pages"
				isLoading={results == null}
			/>
		</div>
	);
};

/** Keeps an element at the tallest it has been, so a popover holding it never shrinks and flips side */
function keepHeight(element: HTMLDivElement | null): (() => void) | undefined {
	if (element == null) {
		return undefined;
	}
	let tallest = 0;
	const observer = new ResizeObserver(() => {
		const height = element.getBoundingClientRect().height;
		if (height > tallest) {
			tallest = height;
			element.style.minHeight = `${String(height)}px`;
		}
	});
	observer.observe(element);
	return () => observer.disconnect();
}
