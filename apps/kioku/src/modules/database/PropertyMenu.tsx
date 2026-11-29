import {
	ArrowDown,
	ArrowUp,
	ChevronLeft,
	ChevronRight,
	EyeOff,
	ListFilter,
	Plus,
	Rows3,
	Tags,
	Trash2,
	X
} from 'lucide-react';
import React from 'react';
import {
	IconButton,
	Input,
	Popover,
	PopoverContent,
	PopoverItem,
	PopoverLabel,
	PopoverSeparator,
	PopoverTrigger,
	Select,
	tryOrTell
} from '@/components';
import { cn } from '@/lib';
import { DATABASE_FILE, joinPath, useWorkspace } from '../workspace';
import {
	freeName,
	GROUP_TYPES,
	resolveDatabase,
	shownProperties,
	STATUS_GROUPS,
	TITLE,
	type TDatabaseSchema,
	type TNumberFormat,
	type TProperty,
	type TPropertyType,
	type TStatusGroup
} from './database';
import { newFilter } from './filters';
import { OptionBadge, PROPERTY_TYPES, PropertyIcon } from './PropertyValue';
import { refuseOutsideChanges } from './rows';
import {
	withOptions,
	withPropertyAdded,
	withPropertyConfig,
	withPropertyRemoved,
	withPropertyRenamed,
	withPropertyType,
	type TOption,
	type TPropertyConfig
} from './schema-edit';
import type { useViews } from './use-views';

export type TViews = ReturnType<typeof useViews>;

/** What a database's own page can change: its saved views and its database.yaml */
export interface TDatabaseControls {
	views: TViews;
	editSchema: (change: (text: string) => string) => Promise<void>;
	/** Reads database.yaml again, after a change made through Rust such as a rename */
	reload: () => Promise<void>;
	openFilter: () => void;
}

/**
 * A column title that opens the property's menu, like Notion's: rename, type and its settings, options,
 * sort, filter, group, hide and delete. The title column only sorts and filters; reverse sides are named by the
 * database that declares them.
 */
export const ColumnHeader: React.FC<TColumnHeaderProps> = (props) => {
	const { folder, property, properties, schemas, controls, className } = props;
	const name = property?.name ?? TITLE;
	const view = controls?.views.view;
	const sort = view?.sorts.find((s) => s.property === name);
	const isFiltered = view?.filters.some((f) => f.property === name) ?? false;
	const [isOpen, setIsOpen] = React.useState(false);
	const label = (
		<>
			<PropertyIcon property={property} />
			<span className="truncate">{name}</span>
			{sort != null ? (
				sort.descending ? (
					<ArrowDown className="size-3 shrink-0" />
				) : (
					<ArrowUp className="size-3 shrink-0" />
				)
			) : null}
			{isFiltered ? <ListFilter className="text-primary-ink size-3 shrink-0" /> : null}
		</>
	);
	// Numbers align right in their cells, so their title does too
	const trigger = cn(
		'flex h-8 w-full items-center gap-1.5 rounded px-2 text-left transition-colors duration-100',
		property?.type === 'number' && 'justify-end'
	);

	return (
		<th className={cn('h-8 p-0 font-normal', className)}>
			{controls == null ? (
				<div className={trigger}>{label}</div>
			) : (
				<Popover open={isOpen} onOpenChange={setIsOpen}>
					<PopoverTrigger
						className={cn(trigger, 'hover:bg-secondary data-popup-open:bg-secondary')}
					>
						{label}
					</PopoverTrigger>
					<PopoverContent className="w-64 p-1">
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
	className?: string;
}

const PropertyMenu: React.FC<
	Omit<TColumnHeaderProps, 'className' | 'controls'> & {
		controls: TDatabaseControls;
		/** Closes the menu after an action, like Notion */
		onDone: () => void;
	}
> = (props) => {
	const { folder, property, properties, schemas, controls, onDone } = props;
	const workspace = useWorkspace();
	const { views, editSchema, reload } = controls;
	const [isEditingOptions, setIsEditingOptions] = React.useState(false);
	const name = property?.name ?? TITLE;
	const isOwn = property != null && property.isReverse !== true;

	const sortBy = (descending: boolean): void => {
		views.updateView((v) => ({ ...v, sorts: [{ property: name, descending }] }));
		onDone();
	};
	const rename = async (to: string): Promise<void> => {
		const next = to.trim();
		if (
			property == null ||
			next === '' ||
			next === name ||
			properties.some((p) => p.name === next)
		) {
			return;
		}
		// The rows and database.yaml, with every view, rollup and formula naming the property, in one op: a row or
		// the schema that can't take it refuses before anything is written, so the rename never ends half done
		const schemaPath = joinPath(folder, DATABASE_FILE);
		await tryOrTell(`Couldn't rename ${name}`, async () => {
			refuseOutsideChanges(workspace, [schemaPath]);
			const base = await workspace.read(schemaPath);
			const text = withPropertyRenamed(base, name, next);
			await workspace.renameProperty(folder, name, next, { text, base });
		});
		await reload();
	};
	const changeType = (type: TPropertyType): void => {
		const config: TPropertyConfig = {};
		if (type === 'relation') {
			config['database'] = [...schemas.keys()].find((f) => f !== folder) ?? folder;
		}
		void editSchema((text) => withPropertyType(text, name, type, config));
	};

	if (isEditingOptions && property != null) {
		return (
			<OptionsEditor
				folder={folder}
				property={property}
				editSchema={editSchema}
				onBack={() => setIsEditingOptions(false)}
			/>
		);
	}
	return (
		<div className="flex flex-col">
			{isOwn ? (
				<div className="flex flex-col gap-1 p-1">
					<Input
						size="sm"
						defaultValue={name}
						aria-label="Property name"
						onBlur={(e) => void rename(e.currentTarget.value)}
						onKeyDown={(e) => {
							if (e.key === 'Enter') {
								e.currentTarget.blur();
							}
						}}
					/>
					<Select
						value={property.type}
						options={PROPERTY_TYPES.map((t) => ({ value: t.type, label: t.label }))}
						onValueChange={changeType}
						className="w-full"
					/>
					<PropertySettings
						property={property}
						properties={properties}
						schemas={schemas}
						editSchema={editSchema}
					/>
				</div>
			) : null}
			{isOwn && ['select', 'multi_select', 'status'].includes(property.type) ? (
				<PopoverItem onClick={() => setIsEditingOptions(true)}>
					<Tags />
					Edit options
					<ChevronRight className="text-muted-foreground-3 ml-auto" />
				</PopoverItem>
			) : null}
			{isOwn ? <PopoverSeparator /> : null}
			<PopoverItem onClick={() => sortBy(false)}>
				<ArrowUp />
				Sort ascending
			</PopoverItem>
			<PopoverItem onClick={() => sortBy(true)}>
				<ArrowDown />
				Sort descending
			</PopoverItem>
			<PopoverItem
				onClick={() => {
					views.updateView((v) => ({
						...v,
						filters: [...v.filters, newFilter(name, properties)]
					}));
					onDone();
					controls.openFilter();
				}}
			>
				<ListFilter />
				Filter
			</PopoverItem>
			{property != null && GROUP_TYPES.has(property.type) ? (
				<PopoverItem
					onClick={() => {
						views.updateView((v) => ({
							...v,
							groupBy: { property: name, hideEmpty: v.groupBy?.hideEmpty ?? false }
						}));
						onDone();
					}}
				>
					<Rows3 />
					Group by {name}
				</PopoverItem>
			) : null}
			{property != null ? (
				<PopoverItem
					onClick={() => {
						views.updateView((v) => ({
							...v,
							columns: shownProperties(v, properties)
								.map((p) => p.name)
								.filter((n) => n !== name)
						}));
						onDone();
					}}
				>
					<EyeOff />
					Hide in view
				</PopoverItem>
			) : null}
			{isOwn ? (
				<>
					<PopoverSeparator />
					<PopoverItem
						intent="danger"
						onClick={() => {
							onDone();
							void editSchema((text) => withPropertyRemoved(text, name));
						}}
					>
						<Trash2 />
						Delete property
					</PopoverItem>
				</>
			) : null}
		</div>
	);
};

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
	const set = (config: TPropertyConfig): void =>
		void editSchema((text) => withPropertyConfig(text, property.name, config));
	const folders = [...schemas.keys()];
	const row = 'flex items-center gap-2';
	const fieldLabel = 'text-muted-foreground-2 w-16 shrink-0 text-xs';

	if (property.type === 'relation') {
		const target = property.database == null ? null : resolveDatabase(property.database, folders);
		return (
			<>
				<div className={row}>
					<span className={fieldLabel}>Database</span>
					<Select
						value={target}
						placeholder="Choose"
						options={folders.map((f) => ({ value: f, label: f }))}
						onValueChange={(database) => set({ database })}
						className="min-w-0 flex-1"
					/>
				</div>
				{property.matchDate == null ? (
					<div className={row}>
						<span className={fieldLabel}>Shown as</span>
						<Input
							size="sm"
							defaultValue={property.reverse ?? ''}
							placeholder={`Not on ${target?.split('/').pop() ?? 'the other side'}`}
							aria-label="Name on the related database"
							onBlur={(e) => set({ reverse: e.currentTarget.value.trim() || null })}
							className="min-w-0 flex-1"
						/>
					</div>
				) : null}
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
						if (e.key === 'Enter') {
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
		const relations = properties.filter((p) => p.type === 'relation');
		const relation = relations.find((p) => p.name === property.relation);
		const targetFolder =
			relation == null
				? null
				: relation.isReverse === true
					? (relation.database ?? null)
					: resolveDatabase(relation.database ?? '', folders);
		const targetProperties = [
			TITLE,
			...((targetFolder != null ? schemas.get(targetFolder)?.properties : undefined) ?? []).map(
				(p) => p.name
			)
		];
		return (
			<>
				<div className={row}>
					<span className={fieldLabel}>Relation</span>
					<Select
						value={property.relation ?? null}
						placeholder="Choose"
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
						options={ROLLUP_FUNCTIONS}
						onValueChange={(fn) => set({ function: fn })}
						className="min-w-0 flex-1"
					/>
				</div>
				<NumberFormat property={property} set={set} />
			</>
		);
	}
	if (property.type === 'number') {
		return <NumberFormat property={property} set={set} />;
	}
	return null;
};

const NumberFormat: React.FC<{ property: TProperty; set: (config: TPropertyConfig) => void }> = (
	props
) => {
	const { property, set } = props;
	const row = 'flex items-center gap-2';
	return (
		<div className={row}>
			<span className="text-muted-foreground-2 w-16 shrink-0 text-xs">Format</span>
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

/**
 * A select, multi-select or status property's options: rename, regroup, remove and add. Renaming or removing
 * one also changes the rows that have it.
 */
const OptionsEditor: React.FC<{
	folder: string;
	property: TProperty;
	editSchema: TDatabaseControls['editSchema'];
	onBack: () => void;
}> = (props) => {
	const { folder, property, editSchema, onBack } = props;
	const workspace = useWorkspace();
	const [draft, setDraft] = React.useState('');
	const options: TOption[] = (property.options ?? []).map((name) => ({
		name,
		...(property.type === 'status' ? { group: property.groups?.[name] ?? 'todo' } : {}),
		...(property.colors?.[name] != null ? { color: property.colors[name] } : {})
	}));
	const save = (next: TOption[]): Promise<void> =>
		editSchema((text) => withOptions(text, property.name, next));
	const rename = async (from: string, to: string): Promise<void> => {
		const name = to.trim();
		if (name === '' || name === from || options.some((o) => o.name === name)) {
			return;
		}
		if (await renameInRows(from, name)) {
			await save(options.map((o) => (o.name === from ? { ...o, name } : o)));
		}
	};
	const remove = async (name: string): Promise<void> => {
		if (await renameInRows(name, null)) {
			await save(options.filter((o) => o.name !== name));
		}
	};
	const renameInRows = (from: string, to: string | null): Promise<boolean> =>
		tryOrTell(`Couldn't change ${property.name}`, async () => {
			refuseOutsideChanges(workspace, [joinPath(folder, DATABASE_FILE)]);
			await workspace.renameOption(folder, property.name, from, to);
		});
	const add = (group?: TStatusGroup): void => {
		const name = draft.trim();
		if (name === '' || options.some((o) => o.name === name)) {
			return;
		}
		setDraft('');
		void save([...options, { name, ...(group != null ? { group } : {}) }]);
	};

	const optionRow = (option: TOption): React.ReactNode => (
		<div key={option.name} className="group flex h-8 items-center gap-1 px-1">
			<OptionBadge property={property} option={option.name} className="shrink-0" />
			<Input
				size="sm"
				variant="cell"
				defaultValue={option.name}
				aria-label={`Rename ${option.name}`}
				onBlur={(e) => void rename(option.name, e.currentTarget.value)}
				onKeyDown={(e) => {
					if (e.key === 'Enter') {
						e.currentTarget.blur();
					}
				}}
				className="min-w-0 flex-1 opacity-0 group-hover:opacity-100 focus:opacity-100"
			/>
			{property.type === 'status' ? (
				<Select
					variant="ghost"
					value={option.group ?? 'todo'}
					options={STATUS_GROUPS.map((g) => ({ value: g.group, label: g.label }))}
					onValueChange={(group) =>
						void save(options.map((o) => (o.name === option.name ? { ...o, group } : o)))
					}
					className="w-24"
				/>
			) : null}
			<IconButton
				label={`Remove ${option.name}`}
				size="2xs"
				onClick={() => void remove(option.name)}
			>
				<X />
			</IconButton>
		</div>
	);

	return (
		<div className="flex flex-col">
			<PopoverItem onClick={onBack}>
				<ChevronLeft />
				{property.name}
			</PopoverItem>
			<PopoverSeparator />
			{property.type === 'status'
				? STATUS_GROUPS.map((g) => (
						<React.Fragment key={g.group}>
							<PopoverLabel>{g.label}</PopoverLabel>
							{options.filter((o) => o.group === g.group).map(optionRow)}
						</React.Fragment>
					))
				: options.map(optionRow)}
			<div className="flex items-center gap-1 p-1">
				<Input
					size="sm"
					value={draft}
					placeholder="Add an option"
					aria-label="Add an option"
					onChange={(e) => setDraft(e.target.value)}
					onKeyDown={(e) => {
						if (e.key === 'Enter') {
							add(property.type === 'status' ? 'todo' : undefined);
						}
					}}
				/>
			</div>
		</div>
	);
};

/**
 * The "+" after the last column, or "Add a property" under a row page's properties: a name, then a type, creates
 * the property, like Notion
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
	const [isOpen, setIsOpen] = React.useState(false);
	const [name, setName] = React.useState('');
	const taken = [TITLE, ...properties.map((p) => p.name)];

	const add = async (type: TPropertyType): Promise<void> => {
		const finalName = freeName(taken, name.trim() === '' ? 'Property' : name.trim());
		const config: TPropertyConfig = {};
		if (type === 'relation') {
			config['database'] = [...schemas.keys()].find((f) => f !== folder) ?? folder;
		}
		setIsOpen(false);
		setName('');
		await editSchema((text) => withPropertyAdded(text, finalName, type, config));
		views?.updateView((v) =>
			v.columns == null ? v : { ...v, columns: [...v.columns, finalName] }
		);
	};

	return (
		<Popover open={isOpen} onOpenChange={setIsOpen}>
			<PopoverTrigger
				render={
					trigger ?? (
						<IconButton label="Add a property" size="xs" className="mx-1">
							<Plus />
						</IconButton>
					)
				}
			/>
			<PopoverContent align={trigger != null ? 'start' : 'end'} className="w-56 p-1">
				<div className="p-1">
					<Input
						size="sm"
						autoFocus
						value={name}
						placeholder="Property name"
						aria-label="New property name"
						onChange={(e) => setName(e.target.value)}
					/>
				</div>
				<PopoverLabel>Type</PopoverLabel>
				{PROPERTY_TYPES.map((t) => (
					<PopoverItem key={t.type} onClick={() => void add(t.type)}>
						<PropertyIcon property={{ name: t.label, type: t.type }} />
						{t.label}
					</PopoverItem>
				))}
			</PopoverContent>
		</Popover>
	);
};
