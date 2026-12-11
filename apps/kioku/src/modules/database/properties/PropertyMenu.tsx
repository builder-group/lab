import React from 'react';
import { createPortal } from 'react-dom';
import {
	ArrowDownIcon,
	ArrowDownUpIcon,
	ArrowLeftToLineIcon,
	ArrowRightToLineIcon,
	ArrowUpIcon,
	Button,
	ChevronRightIcon,
	CopyIcon,
	EyeIcon,
	EyeOffIcon,
	GripVerticalIcon,
	IconButton,
	Input,
	ListFilterIcon,
	PinIcon,
	PinOffIcon,
	PlusIcon,
	Popover,
	PopoverContent,
	PopoverItem,
	PopoverLabel,
	PopoverSeparator,
	PopoverSubContent,
	PopoverSubmenu,
	PopoverSubTrigger,
	PopoverTrigger,
	RefreshCwIcon,
	Row,
	Rows3Icon,
	Select,
	Settings2Icon,
	SigmaIcon,
	SUBMENU_OFFSET,
	Trash2Icon,
	tryOrTell,
	WrapTextIcon,
	type TPopoverContentProps,
	type TPopupOpener
} from '@/components';
import {
	OPTION_COLORS,
	type DatabaseEdit,
	type DatabaseEdited,
	type PropertyOption,
	type PropertyVisibility,
	type Setting
} from '@/environment';
import { cn } from '@/lib';
import { PageIcon, useWorkspace } from '../../workspace';
import {
	calculationNamed,
	calculationsFor,
	columnName,
	databaseChoices,
	freeName,
	groupedBy,
	isDateType,
	isGroupableType,
	STATUS_GROUPS,
	takenNames,
	TITLE,
	VISIBILITIES,
	withCalculation,
	withWrap,
	wraps,
	type TDatabaseSchema,
	type TNumberFormat,
	type TProperty,
	type TPropertyType,
	type TSort,
	type TView
} from '../database';
import type { TLayout } from '../layouts';
import { carriedStyle, type TDragging } from '../use-pointer-drag';
import { moved, useReorder, type TReorder } from '../use-reorder';
import type { TViewsState } from '../views/use-views';
import { AddPropertyPopover } from './AddProperty';
import { DATE_FORMATS, isNumberRollup } from './format';
import { OPTION_FILL, optionColor, optionStyle } from './option-colors';
import { OptionBadge, PROPERTY_TYPES, PropertyIcon } from './PropertyValue';
import { RelatedTo } from './RelatedTo';

/**
 * The views and the shown one, with what Rust works out of the shown one: the properties it shows, and a view in
 * another layout with what that layout fills in, which a view switched to it gets written, as Notion's new board gets
 * its group. A linked view also adds views of other databases.
 */
export type TViews = TViewsState & {
	columns: readonly string[];
	inLayout: (view: TView, layout: TLayout) => Promise<TView>;
	linked?: TLinkedViews;
};

/** What a linked view's + offers besides a new view of the shown view's database */
export interface TLinkedViews {
	/** The database's title */
	database: string;
	/** Its own views, to copy */
	saved: readonly TView[];
	/** Adds a view of another database, which it asks for */
	addOther: () => void;
}

/** What a database's own page can change: its saved views and its database.yaml */
export interface TDatabaseControls {
	views: TViews;
	/** Changes database.yaml through Rust, telling a refusal, which answers `null` */
	editSchema: (edit: DatabaseEdit) => Promise<DatabaseEdited | null>;
	/** Reads database.yaml again, after a change made through Rust such as a rename */
	reload: () => Promise<void>;
	/** Adds a filter chip on a property, or opens the one there */
	openFilter: (property: string) => void;
	/** Shows the filter chips and opens the first */
	editFilters: () => void;
}

/**
 * Changes `folder`'s database.yaml through Rust, telling a refusal as a failure to change `name`, for an option edited
 * where the database's page isn't, such as a cell's picker or a board's column; the database reads it again once it
 * is written
 */
export function tellingEdit(
	workspace: ReturnType<typeof useWorkspace>,
	folder: string,
	name: string
): TSchemaControls {
	return {
		editSchema: async (edit) => {
			let edited: DatabaseEdited | null = null;
			await tryOrTell(`Couldn't change ${name}`, async () => {
				edited = await workspace.databases.edit(folder, edit);
			});
			return edited;
		},
		reload: () => Promise.resolve()
	};
}

/** What a row's page can change of its database: its database.yaml, without a view to sort, filter or hide in */
export interface TSchemaControls {
	editSchema: TDatabaseControls['editSchema'];
	reload: TDatabaseControls['reload'];
}

/**
 * A property's name among a row's properties under its title, which opens the property's menu as Notion's does:
 * rename, Edit property, Change type, Property visibility, Duplicate and Delete. Under the pointer its icon is a
 * grip, since dragging the name reorders the page's properties. What a view does with a column is the column header's.
 */
export const PropertyName: React.FC<TPropertyNameProps> = (props) => {
	const { folder, property, properties, schemas, controls, visibility, drag, className } = props;
	const [isOpen, setIsOpen] = React.useState(false);
	const label = (
		<>
			<PropertyIcon property={property} className="group-hover/name:hidden" />
			<GripVerticalIcon className="text-faint size-icon-sm hidden shrink-0 group-hover/name:block" />
			<span className="truncate">{property.name}</span>
		</>
	);
	if (controls == null) {
		return <div className={className}>{label}</div>;
	}
	return (
		<Popover
			open={isOpen}
			opener="trigger"
			// The click that ends a drag of the name doesn't open its menu
			onOpenChange={(next) => setIsOpen(next && drag.wasDropped() ? false : next)}
		>
			<PopoverTrigger
				aria-label={`${property.name} property`}
				onPointerDown={drag.start}
				className={cn(
					'group/name hover:bg-fill-hover active:bg-fill-pressed data-popup-open:bg-fill-pressed focus-visible:outline-ring-inset rounded text-left transition-colors duration-100 outline-none',
					className
				)}
			>
				{label}
			</PopoverTrigger>
			<CarriedName
				carried={drag.carried}
				className={cn(className, 'm-0 text-(length:--content-property)')}
			>
				{label}
			</CarriedName>
			<PopoverContent className="w-(--w-menu) p-(--menu-inset)">
				<PropertyMenu
					folder={folder}
					property={property}
					properties={properties}
					schemas={schemas}
					controls={controls}
					visibility={visibility}
					onDone={() => setIsOpen(false)}
				/>
			</PopoverContent>
		</Popover>
	);
};

interface TPropertyNameProps {
	folder: string;
	property: TProperty;
	properties: TProperty[];
	schemas: ReadonlyMap<string, TDatabaseSchema>;
	/** `null` where the database can't be changed */
	controls: TSchemaControls | null;
	/** When a row's page shows it, which its menu changes; left out on a template, which shows every property */
	visibility?: PropertyVisibility;
	drag: TPropertyDrag;
	className?: string;
}

/**
 * A column title that opens the property's menu, like Notion's: rename, type and its settings, options,
 * sort, filter, group, hide and delete. The title column only sorts and filters; reverse sides are named by the
 * database that declares them.
 */
export const ColumnHeader: React.FC<TColumnHeaderProps> = (props) => {
	const { folder, property, properties, schemas, controls, edge, drag, style, className } = props;
	const name = columnName(property?.name ?? TITLE);
	const [isOpen, setIsOpen] = React.useState(false);
	// Only the type's icon and the name, as Notion's: a sort or filter shows on the toolbar's icons and chips
	const label = (
		<>
			<PropertyIcon property={property} className="size-icon-row" />
			<span className="truncate">{name}</span>
		</>
	);
	// Numbers align right in their cells, so their title does too. The hover fill is square, as Notion's
	const trigger = cn(
		'flex h-(--content-table-row) w-full items-center gap-1.5 px-2 text-left transition-colors duration-100',
		property?.type === 'number' && 'justify-end'
	);

	return (
		// Named by its property alone, so the resize handle at its edge doesn't join the name
		<th
			aria-label={name}
			data-column={drag != null ? '' : undefined}
			style={style}
			className={cn('relative h-(--content-table-row) p-0 font-normal', className)}
		>
			{controls == null ? (
				<div className={trigger}>{label}</div>
			) : (
				<Popover
					open={isOpen}
					opener="trigger"
					// The click that ends a drag of the header doesn't open its menu
					onOpenChange={(next) => setIsOpen(next && drag?.wasDropped() === true ? false : next)}
				>
					<PopoverTrigger
						onPointerDown={drag?.start}
						className={cn(
							trigger,
							'hover:bg-fill-hover active:bg-fill-pressed data-popup-open:bg-fill-pressed focus-visible:outline-ring-inset outline-none',
							drag?.carried != null && 'opacity-40'
						)}
					>
						{label}
					</PopoverTrigger>
					<PopoverContent className="w-(--w-menu) p-(--menu-inset)">
						<PropertyMenu
							folder={folder}
							property={property}
							properties={properties}
							schemas={schemas}
							controls={controls}
							onDone={() => setIsOpen(false)}
						/>
					</PopoverContent>
				</Popover>
			)}
			{edge}
			<CarriedName
				carried={drag?.carried ?? null}
				className={cn(trigger, 'text-(length:--content-table)')}
			>
				{label}
			</CarriedName>
		</th>
	);
};

interface TColumnHeaderProps {
	folder: string;
	/** `null` for the title column */
	property: TProperty | null;
	properties: TProperty[];
	schemas: ReadonlyMap<string, TDatabaseSchema>;
	controls: TDatabaseControls | null;
	/** Something at the column's right edge, such as the handle that resizes it */
	edge?: React.ReactNode;
	/** Dragging the header to reorder the columns; left out, it doesn't move */
	drag?: TPropertyDrag;
	style?: React.CSSProperties;
	className?: string;
}

/**
 * A property's name following the pointer while it is carried. It is drawn over the whole window, since a peek places
 * what is fixed in it by its own corner and cuts it off at its edge.
 */
const CarriedName: React.FC<{
	carried: TPropertyDrag['carried'];
	className: string;
	children: React.ReactNode;
}> = (props) => {
	const { carried, className, children } = props;
	if (carried == null) {
		return null;
	}
	return createPortal(
		<div
			aria-hidden
			style={carriedStyle(carried)}
			className={cn(className, 'bg-overlay text-muted shadow-overlay rounded')}
		>
			{children}
		</div>,
		document.body
	);
};

/** A property's part in dragging it among the others, a column's header or its name on a row's page */
export interface TPropertyDrag {
	start: (event: React.PointerEvent<HTMLElement>) => void;
	wasDropped: () => boolean;
	/** Where it is carried while it is; the table or the list draws the drop line */
	carried: TDragging<unknown> | null;
}

/**
 * Notion's property menu, a floating menu: the name, Edit property with its options and settings, Change type, then
 * what the view does with the column, and Insert left and right, Duplicate and Delete. Edit property, Change type,
 * Sort and Calculate open beside it, as Notion's submenus do. The title column renames nothing and changes no type;
 * reverse sides belong to the database that declares them. Opened from a row's page, which has no view, it has when
 * the page shows the property in place of what a view does with the column.
 */
const PropertyMenu: React.FC<
	Omit<TColumnHeaderProps, 'className' | 'style' | 'controls'> & {
		controls: TDatabaseControls | TSchemaControls;
		visibility?: PropertyVisibility;
		/** Closes the menu after an action, like Notion */
		onDone: () => void;
	}
> = (props) => {
	const { folder, property, properties, schemas, controls, visibility, onDone } = props;
	const workspace = useWorkspace();
	const { editSchema, reload } = controls;
	// Change type to a relation asks for its database in the menu's place
	const [isRelating, setIsRelating] = React.useState(false);
	// A row's page has no views, so the menu leaves out what a view does with the column
	const viewControls = 'views' in controls ? controls : null;
	const views = viewControls?.views ?? null;
	const name = property?.name ?? TITLE;
	const isOwn = property != null && property.isReverse !== true;
	const isWrapped = views != null && wraps(views.view, name);
	const taken = takenNames(properties);

	const sortBy = (direction: TSort['direction']): void => {
		views?.updateView((v) => ({ ...v, sorts: [{ property: name, direction }] }));
		onDone();
	};
	const rename = async (to: string): Promise<void> => {
		const next = to.trim();
		if (property == null || next === '' || next === name || taken.includes(next)) {
			return;
		}
		// Rust renames it in the rows and every database.yaml naming it in one op, which a file that can't take it
		// refuses before anything is written, so the rename never ends half done
		await tryOrTell(`Couldn't rename ${name}`, () =>
			workspace.databases.renameProperty(folder, name, next)
		);
		await reload();
	};
	const changeType = (type: TPropertyType, settings: TSettings = {}): void => {
		void editSchema({ kind: 'setProperty', name, type, settings });
		onDone();
	};
	// The view lists its columns once one is placed by hand, as Notion keeps each view's own order
	const placeColumn = (added: string, after: string | null): void =>
		views?.updateView((v) => {
			const columns = views.columns.filter((n) => n !== added);
			const at = after == null ? 0 : columns.indexOf(after) + 1;
			columns.splice(at, 0, added);
			return { ...v, columns };
		});
	const insert = async (side: 'left' | 'right'): Promise<void> => {
		onDone();
		const added = freeName(taken, 'Property');
		await editSchema({ kind: 'addProperty', name: added, type: 'text' });
		const shown = views?.columns ?? [];
		const index = property == null ? -1 : shown.indexOf(name);
		placeColumn(
			added,
			side === 'left' ? (shown[index - 1] ?? null) : property == null ? null : name
		);
	};
	// Rust takes it out of the views too, after the view changes still waiting, and names what read it, which stays
	// broken as in Notion
	const remove = async (): Promise<void> => {
		let broken: TBroken = [];
		const step = await workspace.history.action(async () => {
			await views?.flush();
			const edited = await editSchema({ kind: 'removeProperty', name });
			broken = edited?.broken ?? [];
		});
		if (broken.length > 0) {
			workspace.history.toast(step, {
				title: `Deleted ${name}`,
				description: brokenText(broken, folder),
				type: 'warning',
				failure: `Couldn't bring ${name} back`
			});
		}
	};
	const duplicate = async (): Promise<void> => {
		onDone();
		const copy = freeName(taken, name);
		await editSchema({ kind: 'duplicateProperty', name, copy });
		placeColumn(copy, name);
	};
	const sort = views?.view.sorts?.find((s) => s.property === name);
	const calculation = views?.view.calculate?.[name] ?? null;
	// The columns up to this one, Name the first, and whether they are those that stay in place
	const upTo = views == null || property == null ? 1 : views.columns.indexOf(name) + 2;
	const isLastFrozen =
		upTo === Math.min(views?.view.frozenColumns ?? 1, (views?.columns.length ?? 0) + 1);

	if (isRelating) {
		return (
			<RelatedTo
				folder={folder}
				folders={[...schemas.keys()]}
				onPick={(database) => changeType('relation', { database })}
			/>
		);
	}
	return (
		<div className="flex flex-col">
			<div className="flex items-center gap-1 p-1">
				<span className="flex size-(--field-h) shrink-0 items-center justify-center">
					<PropertyIcon property={property} />
				</span>
				{isOwn ? (
					<Input
						autoFocus
						defaultValue={name}
						aria-label="Property name"
						onBlur={(e) => void rename(e.currentTarget.value)}
						onKeyDown={(e) => {
							// Escape closes the menu keeping the typed name, as Enter does
							if (e.key === 'Enter' || e.key === 'Escape') {
								e.currentTarget.blur();
							}
						}}
					/>
				) : (
					<span className="text-base-content truncate text-sm">{columnName(name)}</span>
				)}
			</div>
			{isOwn ? (
				<>
					{hasSettings(property.type) ? (
						<PopoverSubmenu>
							<PopoverSubTrigger>
								<Settings2Icon />
								Edit property
							</PopoverSubTrigger>
							<PopoverSubContent aria-label="Edit property" className="w-(--w-menu-lg)">
								<div className="flex flex-col gap-1 p-1 empty:hidden">
									<PropertySettings
										property={property}
										properties={properties}
										schemas={schemas}
										editSchema={editSchema}
									/>
								</div>
								{OPTION_TYPES.has(property.type) ? (
									<OptionsEditor
										folder={folder}
										property={property}
										editSchema={editSchema}
										reload={reload}
									/>
								) : null}
							</PopoverSubContent>
						</PopoverSubmenu>
					) : null}
					<PopoverSubmenu>
						<PopoverSubTrigger value={PROPERTY_TYPES.find((t) => t.type === property.type)?.label}>
							<RefreshCwIcon />
							Change type
						</PopoverSubTrigger>
						<PopoverSubContent aria-label="Change type">
							{PROPERTY_TYPES.map((t) => (
								<PopoverItem
									key={t.type}
									isChecked={t.type === property.type}
									onClick={() => {
										if (t.type === 'relation' && property.type !== 'relation') {
											setIsRelating(true);
										} else {
											changeType(t.type);
										}
									}}
								>
									<PropertyIcon property={{ name: t.label, type: t.type }} />
									{t.label}
								</PopoverItem>
							))}
						</PopoverSubContent>
					</PopoverSubmenu>
					<PopoverSeparator />
				</>
			) : null}
			{viewControls != null ? (
				<>
					<PopoverItem
						onClick={() => {
							onDone();
							viewControls.openFilter(name);
						}}
					>
						<ListFilterIcon />
						Filter
					</PopoverItem>
					{/* Notion's Sort, its two directions beside it, with the view's sort on this column checked */}
					<PopoverSubmenu>
						<PopoverSubTrigger>
							<ArrowDownUpIcon />
							Sort
						</PopoverSubTrigger>
						<PopoverSubContent aria-label="Sort">
							<PopoverItem
								isChecked={sort?.direction === 'ascending'}
								onClick={() => sortBy('ascending')}
							>
								<ArrowUpIcon />
								Sort ascending
							</PopoverItem>
							<PopoverItem
								isChecked={sort?.direction === 'descending'}
								onClick={() => sortBy('descending')}
							>
								<ArrowDownIcon />
								Sort descending
							</PopoverItem>
						</PopoverSubContent>
					</PopoverSubmenu>
					{property != null && isGroupableType(property.type) ? (
						<PopoverItem
							onClick={() => {
								viewControls.views.updateView((v) =>
									groupedBy(v, name, viewControls.views.layout.groups)
								);
								onDone();
							}}
						>
							<Rows3Icon />
							Group
						</PopoverItem>
					) : null}
					{property != null ? (
						<PopoverItem
							onClick={() => {
								viewControls.views.updateView((v) => ({
									...v,
									columns: viewControls.views.columns.filter((n) => n !== name)
								}));
								onDone();
							}}
						>
							<EyeOffIcon />
							Hide
						</PopoverItem>
					) : null}
					{viewControls.views.layout.calculates ? (
						<PopoverSubmenu>
							<PopoverSubTrigger value={calculationNamed(calculation)?.label}>
								<SigmaIcon />
								Calculate
							</PopoverSubTrigger>
							<PopoverSubContent aria-label="Calculate">
								{[{ id: null, label: 'None' }, ...calculationsFor(property?.type ?? null)].map(
									(c) => (
										<PopoverItem
											key={c.id ?? 'none'}
											isChecked={c.id === calculation}
											onClick={() => {
												viewControls.views.updateView((v) => withCalculation(v, name, c.id));
												onDone();
											}}
										>
											{c.label}
										</PopoverItem>
									)
								)}
							</PopoverSubContent>
						</PopoverSubmenu>
					) : null}
					<PopoverItem
						onClick={() => {
							// Unfreezing a column leaves Name in place, as it is by itself, and Name's own nothing
							const count = !isLastFrozen ? upTo : property == null ? 0 : 1;
							viewControls.views.updateView((v) => ({
								...v,
								frozenColumns: count === 1 ? null : count
							}));
							onDone();
						}}
					>
						{isLastFrozen ? <PinOffIcon /> : <PinIcon />}
						{isLastFrozen ? 'Unfreeze' : 'Freeze'}
					</PopoverItem>
					<PopoverItem
						onClick={() => {
							viewControls.views.updateView((v) => ({
								...v,
								wrap: withWrap(v, name, !isWrapped, [TITLE, ...properties.map((p) => p.name)])
							}));
							onDone();
						}}
					>
						<WrapTextIcon />
						{isWrapped ? 'Unwrap content' : 'Wrap content'}
					</PopoverItem>
					<PopoverSeparator />
					{property != null ? (
						<PopoverItem onClick={() => void insert('left')}>
							<ArrowLeftToLineIcon />
							Insert left
						</PopoverItem>
					) : null}
					<PopoverItem onClick={() => void insert('right')}>
						<ArrowRightToLineIcon />
						Insert right
					</PopoverItem>
				</>
			) : null}
			{visibility != null ? (
				<PopoverSubmenu>
					<PopoverSubTrigger>
						<EyeIcon />
						Property visibility
					</PopoverSubTrigger>
					<PopoverSubContent aria-label="Property visibility">
						{VISIBILITIES.map((v) => (
							<PopoverItem
								key={v.value}
								isChecked={v.value === visibility}
								onClick={() => {
									void editSchema({ kind: 'setVisibility', name, visibility: v.value });
									onDone();
								}}
							>
								{v.label}
							</PopoverItem>
						))}
					</PopoverSubContent>
				</PopoverSubmenu>
			) : null}
			{isOwn ? (
				<>
					<PopoverItem onClick={() => void duplicate()}>
						<CopyIcon />
						Duplicate property
					</PopoverItem>
					<PopoverItem
						intent="error"
						onClick={() => {
							onDone();
							void remove();
						}}
					>
						<Trash2Icon />
						Delete property
					</PopoverItem>
				</>
			) : null}
		</div>
	);
};

const OPTION_TYPES = new Set<TPropertyType>(['select', 'multi_select', 'status']);

type TBroken = DatabaseEdited['broken'];

/** What a removed property left broken, such as "Score and Director rating in Films read it and show an error now." */
function brokenText(broken: TBroken, folder: string): string {
	const byDatabase = new Map<string, string[]>();
	for (const item of broken) {
		const where = item.database === folder ? '' : ` in ${item.title}`;
		byDatabase.set(where, [...(byDatabase.get(where) ?? []), item.property]);
	}
	const parts = [...byDatabase].map(([where, names]) => `${listed(names)}${where}`);
	const verb = broken.length === 1 ? 'reads it and shows' : 'read it and show';
	return `${listed(parts)} ${verb} an error now.`;
}

function listed(items: string[]): string {
	return items.length <= 1
		? (items[0] ?? '')
		: `${items.slice(0, -1).join(', ')} and ${items.at(-1) ?? ''}`;
}

const FORMATS: { value: TNumberFormat; label: string }[] = [
	{ value: 'number', label: 'Number' },
	{ value: 'percent', label: 'Percent' },
	{ value: 'currency', label: 'Currency' }
];
const CURRENCIES = ['USD', 'EUR', 'GBP', 'CHF', 'JPY'].map((c) => ({ value: c, label: c }));
const ROLLUP_FUNCTIONS = [
	{ value: 'show', label: 'Show original' },
	{ value: 'count', label: 'Count all' },
	{ value: 'count_values', label: 'Count values' },
	{ value: 'sum', label: 'Sum' },
	{ value: 'average', label: 'Average' },
	{ value: 'min', label: 'Min' },
	{ value: 'max', label: 'Max' },
	{ value: 'checked', label: 'Checked' },
	{ value: 'unchecked', label: 'Unchecked' },
	{ value: 'percent_checked', label: 'Percent checked' }
];

/**
 * Whether Edit property has anything for a type: its options, or what `PropertySettings` shows, so a type without
 * settings, such as text or Files & media, has no Edit property, rather than an empty submenu
 */
function hasSettings(type: TPropertyType): boolean {
	return OPTION_TYPES.has(type) || SETTINGS_TYPES.has(type) || isDateType(type);
}

// The types `PropertySettings` shows settings for, besides the dates' format
const SETTINGS_TYPES = new Set<TPropertyType>(['relation', 'formula', 'rollup', 'number']);

/** The settings a type needs: a relation's database, a rollup's source, a formula, a number format */
const PropertySettings: React.FC<{
	property: TProperty;
	properties: TProperty[];
	schemas: ReadonlyMap<string, TDatabaseSchema>;
	editSchema: TDatabaseControls['editSchema'];
}> = (props) => {
	const { property, properties, schemas, editSchema } = props;
	const workspace = useWorkspace();
	const set = (settings: TSettings): void =>
		void editSchema({ kind: 'setProperty', name: property.name, settings });
	const row = 'flex items-center gap-2';
	const fieldLabel = 'text-subtle w-16 shrink-0 text-xs';

	if (property.type === 'relation') {
		const target = property.databaseFolder ?? null;
		// By title and icon, as Notion's, the folder only where two share a title
		const choices = databaseChoices(schemas.keys(), (f) => workspace.tree.titleOf(f));
		return (
			<>
				<div className={row}>
					<span className={cn(fieldLabel, 'w-24')}>Related to</span>
					<Select
						kind="dropdown"
						value={target}
						placeholder="Choose"
						label="Related database"
						options={choices.map((c) => ({
							value: c.folder,
							label: c.title,
							icon: <PageIcon path={c.folder} kind="database" />,
							...(c.detail != null ? { detail: c.detail } : {})
						}))}
						onValueChange={(database) => set({ database })}
						className="min-w-0 flex-1"
					/>
				</div>
				<div className={row}>
					<span className={cn(fieldLabel, 'w-24')}>Related property</span>
					<Input
						defaultValue={property.reverse ?? ''}
						placeholder="None"
						aria-label={
							target != null
								? `Property on ${workspace.tree.titleOf(target)}`
								: 'Property on the related database'
						}
						onBlur={(e) => set({ reverse: e.currentTarget.value.trim() || null })}
						className="min-w-0 flex-1"
					/>
				</div>
			</>
		);
	}
	if (property.type === 'formula') {
		return (
			<>
				<Input
					defaultValue={property.formula ?? ''}
					placeholder='prop("Done") / prop("Goal")'
					aria-label="Formula"
					onBlur={(e) => set({ formula: e.currentTarget.value })}
					onKeyDown={(e) => {
						if (e.key === 'Enter' || e.key === 'Escape') {
							e.currentTarget.blur();
						}
					}}
					className="font-mono text-xs"
				/>
				<NumberFormat property={property} set={set} />
			</>
		);
	}
	if (property.type === 'rollup') {
		return (
			<RollupSetup
				property={property}
				properties={properties}
				schemas={schemas}
				editSchema={editSchema}
			/>
		);
	}
	if (property.type === 'number') {
		return <NumberFormat property={property} set={set} />;
	}
	if (isDateType(property.type)) {
		return (
			<div className={row}>
				<span className={fieldLabel}>Format</span>
				<Select
					kind="dropdown"
					value={property.dateFormat ?? 'default'}
					options={DATE_FORMATS}
					onValueChange={(format) => set({ format: format === 'default' ? null : format })}
					label="Date format"
					className="min-w-0 flex-1"
				/>
			</div>
		);
	}
	return null;
};

/**
 * A rollup's setup, Notion's Relation, Property and Calculate, then a format where its result is a number: in Edit
 * property, and over a rollup's cell, which a click on it opens, as Notion's does
 */
export const RollupSetup: React.FC<{
	property: TProperty;
	properties: TProperty[];
	schemas: ReadonlyMap<string, TDatabaseSchema>;
	editSchema: TDatabaseControls['editSchema'];
}> = (props) => {
	const { property, properties, schemas, editSchema } = props;
	const set = (settings: TSettings): void =>
		void editSchema({ kind: 'setProperty', name: property.name, settings });
	const row = 'flex items-center gap-2';
	const fieldLabel = 'text-subtle w-16 shrink-0 text-xs';
	const relations = properties.filter((p) => p.type === 'relation');
	const relation = relations.find((p) => p.name === property.relation);
	const targetFolder = relation?.databaseFolder ?? null;
	const targetSchema = targetFolder != null ? schemas.get(targetFolder) : undefined;
	const targetProperties = [TITLE, ...(targetSchema?.properties ?? []).map((p) => p.name)];
	// The type of the property the rollup reads, `null` for the title or one not known
	const shownType =
		targetSchema?.properties.find((p) => p.name === property.property)?.type ?? null;
	return (
		<>
			<div className={row}>
				<span className={fieldLabel}>Relation</span>
				<Select
					kind="dropdown"
					value={property.relation ?? null}
					placeholder="Choose"
					label="Rollup relation"
					options={relations.map((p) => ({ value: p.name, label: p.name }))}
					onValueChange={(name) => set({ relation: name })}
					className="min-w-0 flex-1"
				/>
			</div>
			<div className={row}>
				<span className={fieldLabel}>Property</span>
				<Select
					kind="dropdown"
					value={property.property ?? null}
					placeholder="Choose"
					label="Rollup property"
					options={targetProperties.map((p) => ({ value: p, label: columnName(p) }))}
					onValueChange={(name) => set({ property: name })}
					className="min-w-0 flex-1"
				/>
			</div>
			<div className={row}>
				<span className={fieldLabel}>Calculate</span>
				<Select
					kind="dropdown"
					value={property.function ?? null}
					placeholder="Choose"
					label="Rollup calculation"
					options={ROLLUP_FUNCTIONS}
					onValueChange={(fn) => set({ function: fn })}
					className="min-w-0 flex-1"
				/>
			</div>
			{/* As Notion's, a format only where the rollup's result is a number */}
			{isNumberRollup(property.function ?? null, shownType) ? (
				<NumberFormat property={property} set={set} />
			) : null}
		</>
	);
};

const NumberFormat: React.FC<{ property: TProperty; set: (settings: TSettings) => void }> = (
	props
) => {
	const { property, set } = props;
	const row = 'flex items-center gap-2';
	return (
		<div className={row}>
			<span className="text-subtle w-16 shrink-0 text-xs">Format</span>
			<Select
				kind="dropdown"
				value={property.format ?? 'number'}
				options={FORMATS}
				onValueChange={(format) =>
					set({
						format: format === 'number' ? null : format,
						currency: format === 'currency' ? (property.currency ?? 'USD') : null
					})
				}
				className="min-w-0 flex-1"
			/>
			{property.format === 'currency' ? (
				<Select
					kind="dropdown"
					value={property.currency ?? 'USD'}
					options={CURRENCIES}
					onValueChange={(currency) => set({ currency })}
					className="w-20"
				/>
			) : null}
		</div>
	);
};

/** A property's settings by their key in database.yaml, `null` taking one out */
type TSettings = Partial<Record<Setting, string | null>>;

/** The group of a status's option */
function groupOf(property: TProperty, option: string): NonNullable<PropertyOption['group']> {
	return property.groups?.[option] ?? 'todo';
}

/** A property's options as database.yaml lists them, with their groups and colors */
export function optionsOf(property: TProperty): PropertyOption[] {
	return (property.options ?? []).map((name) => ({
		name,
		...(property.type === 'status' ? { group: groupOf(property, name) } : {}),
		...(property.colors?.[name] != null ? { color: property.colors[name] } : {})
	}));
}

/**
 * A select, multi-select or status property's options in Notion's Edit property: dragged by their handle to
 * reorder, clicked to open the option's menu below its row, and added at the end. A status lists them under its
 * groups.
 */
const OptionsEditor: React.FC<{
	folder: string;
	property: TProperty;
	editSchema: TDatabaseControls['editSchema'];
	reload: TDatabaseControls['reload'];
}> = (props) => {
	const { folder, property, editSchema, reload } = props;
	const [draft, setDraft] = React.useState('');
	// The option whose menu is open, kept by name so a rename keeps it open on the renamed row
	const [open, setOpen] = React.useState<string | null>(null);
	const options = optionsOf(property);
	const save = async (options: PropertyOption[]): Promise<void> => {
		await editSchema({ kind: 'setProperty', name: property.name, options });
	};
	const add = (): void => {
		const name = draft.trim();
		if (name === '' || options.some((o) => o.name === name)) {
			return;
		}
		setDraft('');
		void save([
			...options,
			{ name, ...(property.type === 'status' ? { group: 'todo' as const } : {}) }
		]);
	};
	const order = useOptionOrder(property, save);
	const rows = (names: readonly string[]): React.ReactNode => (
		<div className="flex flex-col">
			{names.map((option) => (
				// The library's row, highlighted under the pointer, while its menu is open and where a dragged option lands
				<Row
					key={option}
					data-reorder-row=""
					data-highlighted={order.dragged === option ? '' : undefined}
					className="list-row-hover"
				>
					<OptionHandle option={option} handle={order.handle(option)} />
					<OptionPopover
						place="below"
						trigger={
							<Button
								variant="bare"
								size="auto"
								aria-label={`Edit ${option}`}
								className="group/option h-full min-w-0 flex-1 justify-start gap-1 font-normal"
							>
								<OptionBadge property={property} option={option} className="min-w-0" />
								{/* `›` turns to `⌄` while the option's menu is open below it, as Notion's */}
								<ChevronRightIcon className="text-faint size-icon-sm ml-auto shrink-0 transition-transform duration-100 group-data-popup-open/option:rotate-90" />
							</Button>
						}
						isOpen={open === option}
						onOpenChange={(isOpen) => setOpen(isOpen ? option : null)}
						folder={folder}
						property={property}
						option={option}
						editSchema={editSchema}
						reload={reload}
						onRenamed={setOpen}
					/>
				</Row>
			))}
		</div>
	);

	return (
		<div className="flex flex-col">
			<PopoverLabel>Options</PopoverLabel>
			{property.type === 'status'
				? STATUS_GROUPS.map((g) => (
						<React.Fragment key={g.group}>
							<div className="text-subtle px-2 pt-1 text-xs">{g.label}</div>
							{rows(order.names.filter((name) => groupOf(property, name) === g.group))}
						</React.Fragment>
					))
				: rows(order.names)}
			<div className="p-1">
				<Input
					value={draft}
					placeholder="Add an option"
					aria-label="Add an option"
					onChange={(e) => setDraft(e.target.value)}
					onBlur={add}
					onKeyDown={(e) => {
						if (e.key === 'Enter') {
							add();
						}
					}}
				/>
			</div>
		</div>
	);
};

/**
 * A property's options in the order they show, a status's by its groups, and the handles that drag them into another,
 * which `save` writes: a status's within their group, since the groups keep their order
 */
export function useOptionOrder(
	property: TProperty,
	save: (options: PropertyOption[]) => Promise<unknown>
): TOptionOrder {
	const options =
		property.type === 'status'
			? STATUS_GROUPS.flatMap((g) => optionsOf(property).filter((o) => o.group === g.group))
			: optionsOf(property);
	const names = options.map((option) => option.name);
	const reorder = useReorder(
		names,
		(from, to) => void save(moved(options, from, to)),
		(from, to) => options[from]?.group === options[to]?.group
	);
	const order = reorder.order.flatMap((i) => names[i] ?? []);
	return {
		names: order,
		dragged: reorder.target == null ? null : (order[reorder.target] ?? null),
		handle: (option) => reorder.handle(names.indexOf(option))
	};
}

interface TOptionOrder {
	names: readonly string[];
	/** The option being dragged */
	dragged: string | null;
	handle: (option: string) => ReturnType<TReorder['handle']>;
}

/** An option's ⋮⋮ before its name, which drags it, see `useOptionOrder` */
export const OptionHandle: React.FC<{
	option: string;
	handle: ReturnType<TReorder['handle']>;
}> = (props) => {
	const { option, handle } = props;
	return (
		<span
			aria-label={`Move ${option}`}
			// Never the row's own click, which edits or picks the option
			onClick={(e) => e.stopPropagation()}
			className="text-faint flex cursor-grab touch-none items-center active:cursor-grabbing"
			{...handle}
		>
			<GripVerticalIcon className="size-icon-sm" />
		</span>
	);
};

/**
 * An option's menu as a popover at the option, as Notion's: below its row in Edit property and on a board's column,
 * beside the picker's row in a cell's picker, which stays open behind it. One part for every place an option is
 * edited, so it opens the same way in each. `trigger` opens it from its row; `anchor` places it at a row a picker
 * highlights, opened by `isOpen`.
 */
export const OptionPopover: React.FC<TOptionPopoverProps> = (props) => {
	const {
		place,
		trigger,
		anchor,
		opener = 'trigger',
		isOpen,
		onOpenChange,
		finalFocus,
		onRenamed,
		...menu
	} = props;
	// A rename answers once Rust has written the rows and database.yaml, so the menu may have closed meanwhile, such as
	// by Escape right after Enter. It follows the option's new name only while it is still open, and never opens again.
	const isOpenRef = React.useRef(isOpen);
	React.useEffect(() => {
		isOpenRef.current = isOpen;
		return () => {
			isOpenRef.current = false;
		};
	}, [isOpen]);
	const openChange = (next: boolean): void => {
		isOpenRef.current = next;
		onOpenChange(next);
	};
	return (
		<Popover open={isOpen} opener={opener} onOpenChange={openChange}>
			{trigger != null ? <PopoverTrigger render={trigger} /> : null}
			<PopoverContent
				anchor={anchor}
				side={place === 'beside' ? 'right' : 'bottom'}
				align="start"
				sideOffset={place === 'beside' ? SUBMENU_OFFSET.side : 4}
				alignOffset={place === 'beside' ? SUBMENU_OFFSET.align : 0}
				finalFocus={finalFocus}
				aria-label={`${menu.option} option`}
				// ← goes back to the picker's row as it does from a submenu; in the name field it moves the caret
				onKeyDown={(event) => {
					if (
						place === 'beside' &&
						event.key === 'ArrowLeft' &&
						!(event.target instanceof HTMLInputElement)
					) {
						event.preventDefault();
						openChange(false);
					}
				}}
				className="flex w-(--w-menu-sm) flex-col p-1"
			>
				<OptionMenu
					{...menu}
					onDone={() => openChange(false)}
					onRenamed={(option) => {
						if (isOpenRef.current) {
							onRenamed(option);
						}
					}}
				/>
			</PopoverContent>
		</Popover>
	);
};

type TOptionPopoverProps = Omit<TOptionMenuProps, 'onDone'> & {
	/** Below its row in a panel or on a column, beside its row in a picker */
	place: 'below' | 'beside';
	trigger?: React.ReactElement;
	anchor?: TPopoverContentProps['anchor'];
	/** What opened it, `trigger` unless given */
	opener?: TPopupOpener;
	isOpen: boolean;
	onOpenChange: (isOpen: boolean) => void;
	finalFocus?: TPopoverContentProps['finalFocus'];
};

/**
 * One option, like Notion's: its name, Delete, a status's group, and Notion's ten colors. A board's column menu shows
 * it as its own, `asColumn`: the column's actions in place of Delete, as Notion's column menu has them above its
 * colors.
 */
const OptionMenu: React.FC<TOptionMenuProps> = (props) => {
	const { folder, property, option, editSchema, reload, onDone, onRenamed, asColumn } = props;
	const workspace = useWorkspace();
	const options = optionsOf(property);
	const current = options.find((o) => o.name === option);
	const color = optionColor(property, option);
	const save = async (options: PropertyOption[]): Promise<void> => {
		await editSchema({ kind: 'setProperty', name: property.name, options });
	};
	// Renaming or removing an option changes the rows that have it and database.yaml in one op in Rust, so neither
	// is left with a stale value
	const renameOption = async (to: string | null): Promise<boolean> => {
		const isDone = await tryOrTell(`Couldn't change ${property.name}`, () =>
			workspace.databases.renameOption(folder, property.name, option, to)
		);
		await reload();
		return isDone;
	};
	const rename = async (to: string): Promise<void> => {
		const name = to.trim();
		if (name === '' || name === option || options.some((o) => o.name === name)) {
			return;
		}
		if (await renameOption(name)) {
			onRenamed(name);
		}
	};

	return (
		<div className="flex flex-col">
			<div className="p-1">
				<Input
					autoFocus={asColumn == null}
					defaultValue={option}
					aria-label="Option name"
					onBlur={(e) => void rename(e.currentTarget.value)}
					onKeyDown={(e) => {
						if (e.key === 'Enter' || e.key === 'Escape') {
							e.currentTarget.blur();
						}
					}}
				/>
			</div>
			{property.type === 'status' ? (
				<div className="flex items-center gap-2 px-2 py-1">
					<span className="text-subtle flex-1 text-xs">Group</span>
					<Select
						kind="dropdown"
						variant="ghost"
						value={current?.group ?? 'todo'}
						label="Status group"
						options={STATUS_GROUPS.map((g) => ({ value: g.group, label: g.label }))}
						onValueChange={(group) =>
							void save(options.map((o) => (o.name === option ? { ...o, group } : o)))
						}
					/>
				</div>
			) : null}
			{asColumn ?? (
				<PopoverItem
					intent="error"
					onClick={async () => {
						if (await renameOption(null)) {
							onDone();
						}
					}}
				>
					<Trash2Icon />
					Delete
				</PopoverItem>
			)}
			<PopoverSeparator />
			<PopoverLabel>Colors</PopoverLabel>
			{OPTION_COLORS.map((c) => (
				<PopoverItem
					key={c}
					aria-pressed={c === color}
					isChecked={c === color}
					onClick={() =>
						void save(options.map((o) => (o.name === option ? { ...o, color: c } : o)))
					}
				>
					<span
						style={optionStyle(c)}
						className={cn(
							OPTION_FILL,
							'border-separator size-4 shrink-0 rounded-(--radius-inline) border-[0.5px]'
						)}
					/>
					{c[0]?.toUpperCase()}
					{c.slice(1)}
				</PopoverItem>
			))}
		</div>
	);
};

interface TOptionMenuProps {
	folder: string;
	property: TProperty;
	option: string;
	editSchema: TDatabaseControls['editSchema'];
	reload: TDatabaseControls['reload'];
	/** After Delete, which leaves nothing to show */
	onDone: () => void;
	onRenamed: (option: string) => void;
	/** The column's actions, such as Hide group, for a board's column menu */
	asColumn?: React.ReactNode;
}

/**
 * The "+" after the last column, or "Add a property" under a row page's properties, like Notion's: a name, then
 * a type from a grid with their icons. Typing a type's name points at it, and Enter takes it, Text otherwise.
 */
export const AddPropertyButton: React.FC<{
	properties: TProperty[];
	/** Writes the database's `database.yaml` */
	editSchema: TDatabaseControls['editSchema'];
	/** The database page's views, so a view listing its columns shows the new one too */
	views?: TViews;
	schemas: ReadonlyMap<string, TDatabaseSchema>;
	folder: string;
	trigger?: React.ReactElement;
}> = (props) => {
	const { properties, editSchema, views, schemas, folder, trigger } = props;

	const add = async (name: string, type: TPropertyType, database: string | null): Promise<void> => {
		const settings: TSettings = database != null ? { database } : {};
		await editSchema({ kind: 'addProperty', name, type, settings });
		views?.updateView((v) => (v.columns == null ? v : { ...v, columns: [...v.columns, name] }));
	};

	return (
		<AddPropertyPopover
			types={PROPERTY_TYPES.map((t) => t.type)}
			taken={takenNames(properties)}
			related={{ folder, folders: [...schemas.keys()] }}
			align={trigger != null ? 'start' : 'end'}
			trigger={
				trigger ?? (
					<IconButton label="Add a property" className="mx-1">
						<PlusIcon />
					</IconButton>
				)
			}
			onAdd={add}
		/>
	);
};
