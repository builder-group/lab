import React from 'react';
import {
	ArrowDownIcon,
	ArrowDownUpIcon,
	ArrowLeftToLineIcon,
	ArrowRightToLineIcon,
	ArrowUpIcon,
	CheckIcon,
	ChevronLeftIcon,
	ChevronRightIcon,
	CopyIcon,
	EyeOffIcon,
	GripVerticalIcon,
	IconButton,
	Input,
	ListFilterIcon,
	PlusIcon,
	Popover,
	PopoverContent,
	PopoverItem,
	PopoverLabel,
	PopoverSeparator,
	PopoverTrigger,
	RefreshCwIcon,
	Rows3Icon,
	Select,
	Settings2Icon,
	SigmaIcon,
	Trash2Icon,
	tryOrTell,
	WrapTextIcon
} from '@/components';
import {
	OPTION_COLORS,
	type DatabaseEdit,
	type DatabaseEdited,
	type PropertyOption,
	type Setting
} from '@/environment';
import { cn } from '@/lib';
import { PageIcon, useWorkspace } from '../../workspace';
import {
	calculationNamed,
	calculationsFor,
	databaseChoices,
	freeName,
	groupedBy,
	isDateType,
	isGroupableType,
	STATUS_GROUPS,
	TITLE,
	withCalculation,
	type TCalculationFunction,
	type TDatabaseSchema,
	type TNumberFormat,
	type TProperty,
	type TPropertyType,
	type TView
} from '../database';
import type { TLayout } from '../layouts';
import { carriedStyle, type TDragging } from '../use-pointer-drag';
import { moved, useReorder } from '../use-reorder';
import type { useViews } from '../views/use-views';
import { AddPropertyPopover } from './AddProperty';
import { DATE_FORMATS, isNumberRollup } from './format';
import { optionColor, optionStyle } from './option-colors';
import { OptionBadge, PROPERTY_TYPES, PropertyIcon } from './PropertyValue';

/**
 * The views and the shown one, with what Rust works out of the shown one: the properties it shows, and a view in
 * another layout with what that layout fills in, which a view switched to it gets written, as Notion's new board gets
 * its group
 */
export type TViews = ReturnType<typeof useViews> & {
	columns: readonly string[];
	inLayout: (view: TView, layout: TLayout) => Promise<TView>;
};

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

/** What a row's page can change of its database: its database.yaml, without a view to sort, filter or hide in */
export interface TSchemaControls {
	editSchema: TDatabaseControls['editSchema'];
	reload: TDatabaseControls['reload'];
}

/**
 * A property's name among a row's properties under its title, which opens the property's menu as Notion's does:
 * rename, Edit property, Change type, Duplicate and Delete. What a view does with a column is the column header's.
 */
export const PropertyName: React.FC<TPropertyNameProps> = (props) => {
	const { folder, property, properties, schemas, controls, className, children } = props;
	const [isOpen, setIsOpen] = React.useState(false);
	if (controls == null) {
		return <div className={className}>{children}</div>;
	}
	return (
		<Popover open={isOpen} onOpenChange={setIsOpen}>
			<PopoverTrigger
				aria-label={`${property.name} property`}
				className={cn(
					'hover:bg-base-content/5 data-popup-open:bg-base-content/5 rounded text-left transition-colors duration-100',
					className
				)}
			>
				{children}
			</PopoverTrigger>
			<PopoverContent className="w-(--w-menu) p-1">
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
	);
};

interface TPropertyNameProps {
	folder: string;
	property: TProperty;
	properties: TProperty[];
	schemas: ReadonlyMap<string, TDatabaseSchema>;
	/** `null` where the database can't be changed */
	controls: TSchemaControls | null;
	className?: string;
	children: React.ReactNode;
}

/**
 * A column title that opens the property's menu, like Notion's: rename, type and its settings, options,
 * sort, filter, group, hide and delete. The title column only sorts and filters; reverse sides are named by the
 * database that declares them.
 */
export const ColumnHeader: React.FC<TColumnHeaderProps> = (props) => {
	const { folder, property, properties, schemas, controls, edge, drag, className } = props;
	const name = property?.name ?? TITLE;
	const [isOpen, setIsOpen] = React.useState(false);
	// Only the type's icon and the name, as Notion's: a sort or filter shows on the toolbar's icons and chips
	const label = (
		<>
			<PropertyIcon property={property} className="size-(--icon-row)" />
			<span className="truncate">{name}</span>
		</>
	);
	// Numbers align right in their cells, so their title does too. The hover fill is square, as Notion's; an outlined
	// table's frame clips it at its rounded corner.
	const trigger = cn(
		'flex h-9 w-full items-center gap-1.5 px-2 text-left transition-colors duration-100',
		property?.type === 'number' && 'justify-end'
	);

	return (
		// Named by its property alone, so the resize handle at its edge doesn't join the name
		<th
			aria-label={name}
			data-column={drag != null ? '' : undefined}
			className={cn('relative h-9 p-0 font-normal', className)}
		>
			{controls == null ? (
				<div className={trigger}>{label}</div>
			) : (
				<Popover
					open={isOpen}
					// The click that ends a drag of the header doesn't open its menu
					onOpenChange={(next) => setIsOpen(next && drag?.wasDropped() === true ? false : next)}
				>
					<PopoverTrigger
						onPointerDown={drag?.start}
						className={cn(
							trigger,
							'hover:bg-base-content/5 data-popup-open:bg-base-content/5',
							drag?.carried != null && 'opacity-40'
						)}
					>
						{label}
					</PopoverTrigger>
					<PopoverContent className="w-(--w-menu) p-1">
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
			{drag?.line != null ? (
				// Where the dragged column goes, Notion's blue line on this column's edge
				<span
					aria-hidden
					className={cn(
						'bg-primary pointer-events-none absolute inset-y-0 z-[4] w-(--w-indicator)',
						drag.line === 'left' ? '-left-px' : '-right-px'
					)}
				/>
			) : null}
			{drag?.carried != null ? (
				// The header follows the pointer while it is carried
				<div
					aria-hidden
					style={carriedStyle(drag.carried)}
					className={cn(trigger, 'bg-overlay text-muted shadow-overlay rounded')}
				>
					{label}
				</div>
			) : null}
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
	drag?: TColumnDrag;
	className?: string;
}

/** A column header's part in dragging it among the others */
export interface TColumnDrag {
	start: (event: React.PointerEvent<HTMLElement>) => void;
	wasDropped: () => boolean;
	/** Where it is carried while it is */
	carried: TDragging<unknown> | null;
	/** The edge the drop line shows on, while the dragged column would go there */
	line: 'left' | 'right' | null;
}

type TPanel = 'main' | 'edit' | 'type' | 'sort' | 'calculate' | { option: string };

/**
 * Notion's property menu: the name, Edit property with its options and settings, Change type, then what the view
 * does with the column, and Insert left and right, Duplicate and Delete. The title column renames nothing and
 * changes no type; reverse sides belong to the database that declares them. Opened from a row's page, which has no
 * view, it leaves out what a view does with the column.
 */
const PropertyMenu: React.FC<
	Omit<TColumnHeaderProps, 'className' | 'controls'> & {
		controls: TDatabaseControls | TSchemaControls;
		/** Closes the menu after an action, like Notion */
		onDone: () => void;
	}
> = (props) => {
	const { folder, property, properties, schemas, controls, onDone } = props;
	const workspace = useWorkspace();
	const { editSchema, reload } = controls;
	// A row's page has no views, so the menu leaves out what a view does with the column
	const viewControls = 'views' in controls ? controls : null;
	const views = viewControls?.views ?? null;
	const [panel, setPanel] = React.useState<TPanel>('main');
	const name = property?.name ?? TITLE;
	const isOwn = property != null && property.isReverse !== true;
	const isWrapped = views?.view.wrap?.includes(name) ?? false;
	const taken = [TITLE, ...properties.map((p) => p.name)];

	const sortBy = (descending: boolean): void => {
		views?.updateView((v) => ({ ...v, sorts: [{ property: name, descending }] }));
		// The menu opens on its first panel next time, as it stays drawn while the table changes under it
		setPanel('main');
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
	const changeType = (type: TPropertyType): void => {
		const settings: TSettings = {};
		if (type === 'relation') {
			settings.database = [...schemas.keys()].find((f) => f !== folder) ?? folder;
		}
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

	if (panel === 'edit' && property != null) {
		return (
			<div className="flex flex-col">
				<BackRow label="Edit property" onBack={() => setPanel('main')} />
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
						onOpen={(option) => setPanel({ option })}
					/>
				) : null}
			</div>
		);
	}
	if (typeof panel === 'object' && property != null) {
		return (
			<OptionMenu
				key={panel.option}
				folder={folder}
				property={property}
				option={panel.option}
				editSchema={editSchema}
				reload={reload}
				onBack={() => setPanel('edit')}
				onRenamed={(option) => setPanel({ option })}
			/>
		);
	}
	// Notion's Sort, its two directions in a panel of their own, with the view's sort on this column checked
	if (panel === 'sort' && views != null) {
		const current = views.view.sorts?.find((s) => s.property === name);
		return (
			<div className="flex flex-col">
				<BackRow label="Sort" onBack={() => setPanel('main')} />
				<PopoverItem onClick={() => sortBy(false)}>
					<ArrowUpIcon />
					Sort ascending
					{current?.descending === false ? (
						<CheckIcon className="text-base-content! ml-auto" />
					) : null}
				</PopoverItem>
				<PopoverItem onClick={() => sortBy(true)}>
					<ArrowDownIcon />
					Sort descending
					{current?.descending === true ? (
						<CheckIcon className="text-base-content! ml-auto" />
					) : null}
				</PopoverItem>
			</div>
		);
	}
	if (panel === 'calculate' && views != null) {
		const current = views.view.calculate?.[name] ?? null;
		const pick = (fn: TCalculationFunction | null): void => {
			views.updateView((v) => withCalculation(v, name, fn));
			onDone();
		};
		return (
			<div className="flex flex-col">
				<BackRow label="Calculate" onBack={() => setPanel('main')} />
				<PopoverItem onClick={() => pick(null)}>
					None
					{current == null ? <CheckIcon className="text-base-content! ml-auto" /> : null}
				</PopoverItem>
				{calculationsFor(property?.type ?? null).map((c) => (
					<PopoverItem key={c.id} onClick={() => pick(c.id)}>
						{c.label}
						{c.id === current ? <CheckIcon className="text-base-content! ml-auto" /> : null}
					</PopoverItem>
				))}
			</div>
		);
	}
	if (panel === 'type' && property != null) {
		return (
			<div className="flex flex-col">
				<BackRow label="Change type" onBack={() => setPanel('main')} />
				{PROPERTY_TYPES.map((t) => (
					<PopoverItem key={t.type} onClick={() => changeType(t.type)}>
						<PropertyIcon property={{ name: t.label, type: t.type }} />
						{t.label}
						{t.type === property.type ? <CheckIcon className="text-base-content! ml-auto" /> : null}
					</PopoverItem>
				))}
			</div>
		);
	}
	return (
		<div className="flex flex-col">
			<div className="flex items-center gap-1 p-1">
				<span className="flex size-7 shrink-0 items-center justify-center">
					<PropertyIcon property={property} />
				</span>
				{isOwn ? (
					<Input
						size="sm"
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
					<span className="text-base-content truncate text-sm">{name}</span>
				)}
			</div>
			{isOwn ? (
				<>
					<PopoverItem onClick={() => setPanel('edit')}>
						<Settings2Icon />
						Edit property
						<ChevronRightIcon className="text-faint ml-auto" />
					</PopoverItem>
					<PopoverItem onClick={() => setPanel('type')}>
						<RefreshCwIcon />
						Change type
						<span className="text-muted ml-auto flex items-center gap-1.5">
							{PROPERTY_TYPES.find((t) => t.type === property.type)?.label}
							<ChevronRightIcon className="text-faint" />
						</span>
					</PopoverItem>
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
					<PopoverItem onClick={() => setPanel('sort')}>
						<ArrowDownUpIcon />
						Sort
						<ChevronRightIcon className="text-faint ml-auto" />
					</PopoverItem>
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
						<PopoverItem onClick={() => setPanel('calculate')}>
							<SigmaIcon />
							Calculate
							<span className="text-muted ml-auto flex items-center gap-1.5">
								{calculationNamed(views?.view.calculate?.[name])?.label}
								<ChevronRightIcon className="text-faint" />
							</span>
						</PopoverItem>
					) : null}
					<PopoverItem
						onClick={() => {
							viewControls.views.updateView((v) => {
								const wrap = (v.wrap ?? []).filter((n) => n !== name);
								return { ...v, wrap: isWrapped ? wrap : [...wrap, name] };
							});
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

const BackRow: React.FC<{ label: string; onBack: () => void }> = (props) => (
	<>
		<PopoverItem aria-label={`Back from ${props.label}`} onClick={props.onBack}>
			<ChevronLeftIcon />
			<span className="font-medium">{props.label}</span>
		</PopoverItem>
		<PopoverSeparator />
	</>
);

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
					<span className={fieldLabel}>Database</span>
					<Select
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
					<span className={fieldLabel}>Shown as</span>
					<Input
						size="sm"
						defaultValue={property.reverse ?? ''}
						placeholder={`Not on ${target != null ? workspace.tree.titleOf(target) : 'the other side'}`}
						aria-label="Name on the related database"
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
					size="sm"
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
					value={property.property ?? null}
					placeholder="Choose"
					label="Rollup property"
					options={targetProperties.map((p) => ({ value: p, label: p }))}
					onValueChange={(name) => set({ property: name })}
					className="min-w-0 flex-1"
				/>
			</div>
			<div className={row}>
				<span className={fieldLabel}>Calculate</span>
				<Select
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

/** A property's options as database.yaml lists them, with their groups and colors */
export function optionsOf(property: TProperty): PropertyOption[] {
	return (property.options ?? []).map((name) => ({
		name,
		...(property.type === 'status' ? { group: property.groups?.[name] ?? 'todo' } : {}),
		...(property.colors?.[name] != null ? { color: property.colors[name] } : {})
	}));
}

const OPTION_ROW = 28;

/**
 * A select, multi-select or status property's options in Notion's Edit property: dragged by their handle to
 * reorder, opened to rename, recolor or delete, and added at the end. A status lists them under its groups.
 */
const OptionsEditor: React.FC<{
	folder: string;
	property: TProperty;
	editSchema: TDatabaseControls['editSchema'];
	onOpen: (option: string) => void;
}> = (props) => {
	const { property, editSchema, onOpen } = props;
	const [draft, setDraft] = React.useState('');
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
	// A status's options move within their group; the groups keep their order
	const reorder = (subset: PropertyOption[], from: number, to: number): void => {
		const next = moved(subset, from, to);
		if (property.type !== 'status') {
			void save(next);
			return;
		}
		const group = subset[0]?.group;
		void save(
			STATUS_GROUPS.flatMap((g) =>
				g.group === group ? next : options.filter((o) => o.group === g.group)
			)
		);
	};

	return (
		<div className="flex flex-col">
			<PopoverLabel>Options</PopoverLabel>
			{property.type === 'status' ? (
				STATUS_GROUPS.map((g) => {
					const subset = options.filter((o) => o.group === g.group);
					return (
						<React.Fragment key={g.group}>
							<div className="text-subtle px-2 pt-1 text-xs">{g.label}</div>
							<OptionRows
								property={property}
								options={subset}
								onOpen={onOpen}
								onReorder={(from, to) => reorder(subset, from, to)}
							/>
						</React.Fragment>
					);
				})
			) : (
				<OptionRows
					property={property}
					options={options}
					onOpen={onOpen}
					onReorder={(from, to) => reorder(options, from, to)}
				/>
			)}
			<div className="p-1">
				<Input
					size="sm"
					value={draft}
					placeholder="Add an option"
					aria-label="Add an option"
					onChange={(e) => setDraft(e.target.value)}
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

const OptionRows: React.FC<{
	property: TProperty;
	options: PropertyOption[];
	onOpen: (option: string) => void;
	onReorder: (from: number, to: number) => void;
}> = (props) => {
	const { property, options, onOpen, onReorder } = props;
	const reorder = useReorder(options.length, OPTION_ROW, onReorder);
	return (
		<div className="flex flex-col">
			{reorder.order.map((i, at) => {
				const option = options[i];
				if (option == null) {
					return null;
				}
				return (
					<div
						key={option.name}
						style={{ height: OPTION_ROW }}
						className={cn(
							'hover:bg-base-content/4 flex items-center gap-1 rounded px-1',
							reorder.target === at && 'bg-base-content/5'
						)}
					>
						<span
							aria-label={`Move ${option.name}`}
							className="text-faint flex cursor-grab touch-none items-center active:cursor-grabbing"
							{...reorder.handle(i)}
						>
							<GripVerticalIcon className="size-(--icon-sm)" />
						</span>
						<button
							type="button"
							aria-label={`Edit ${option.name}`}
							onClick={() => onOpen(option.name)}
							className="flex h-full min-w-0 flex-1 items-center gap-1 text-left"
						>
							<OptionBadge property={property} option={option.name} className="min-w-0" />
							<ChevronRightIcon className="text-faint ml-auto size-(--icon-sm) shrink-0" />
						</button>
					</div>
				);
			})}
		</div>
	);
};

/**
 * One option, like Notion's: its name, Delete, a status's group, and Notion's ten colors. A board's column menu shows
 * it as its own, `asColumn`: the column's actions in place of the way back and Delete, as Notion's column menu has
 * them above its colors.
 */
export const OptionMenu: React.FC<{
	folder: string;
	property: TProperty;
	option: string;
	editSchema: TDatabaseControls['editSchema'];
	reload: TDatabaseControls['reload'];
	onBack: () => void;
	onRenamed: (option: string) => void;
	/** The column's actions, such as Hide group, for a board's column menu */
	asColumn?: React.ReactNode;
}> = (props) => {
	const { folder, property, option, editSchema, reload, onBack, onRenamed, asColumn } = props;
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
			{asColumn == null ? <BackRow label={property.name} onBack={onBack} /> : null}
			<div className="p-1">
				<Input
					size="sm"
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
						variant="ghost"
						value={current?.group ?? 'todo'}
						label="Status group"
						options={STATUS_GROUPS.map((g) => ({ value: g.group, label: g.label }))}
						onValueChange={(group) =>
							void save(options.map((o) => (o.name === option ? { ...o, group } : o)))
						}
						className="w-32"
					/>
				</div>
			) : null}
			{asColumn ?? (
				<PopoverItem
					intent="error"
					onClick={async () => {
						if (await renameOption(null)) {
							onBack();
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
					onClick={() =>
						void save(options.map((o) => (o.name === option ? { ...o, color: c } : o)))
					}
				>
					<span
						style={optionStyle(c)}
						className="border-base-content/11 size-4 shrink-0 rounded-(--radius-inline) border-[0.5px] bg-(--option-bg)"
					/>
					{c[0]?.toUpperCase()}
					{c.slice(1)}
					{c === color ? <CheckIcon className="text-base-content! ml-auto" /> : null}
				</PopoverItem>
			))}
		</div>
	);
};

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

	const add = async (name: string, type: TPropertyType): Promise<void> => {
		const settings: TSettings = {};
		if (type === 'relation') {
			settings.database = [...schemas.keys()].find((f) => f !== folder) ?? folder;
		}
		await editSchema({ kind: 'addProperty', name, type, settings });
		views?.updateView((v) => (v.columns == null ? v : { ...v, columns: [...v.columns, name] }));
	};

	return (
		<AddPropertyPopover
			types={PROPERTY_TYPES.map((t) => t.type)}
			taken={[TITLE, ...properties.map((p) => p.name)]}
			align={trigger != null ? 'start' : 'end'}
			trigger={
				trigger ?? (
					<IconButton label="Add a property" size="xs" className="mx-1">
						<PlusIcon />
					</IconButton>
				)
			}
			onAdd={add}
		/>
	);
};
