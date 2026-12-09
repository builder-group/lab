import React from 'react';
import {
	Button,
	CheckIcon,
	FileTextIcon,
	Input,
	PlusIcon,
	Popover,
	PopoverContent,
	PopoverItem,
	PopoverLabel,
	PopoverSeparator,
	PopoverTrigger,
	Trash2Icon
} from '@/components';
import { PAGE_OWN_KEYS, PLAIN_TYPES, type PropertyChanges, type PropertyLink } from '@/environment';
import { cn } from '@/lib';
import { parentPath } from '../../workspace';
import type { TPropertyType } from '../database';
import { AddPropertyPopover } from './AddProperty';
import {
	isOwnKey,
	plainListText,
	plainListValue,
	plainNames,
	plainProperty,
	type TPlainProperty,
	type TPlainTypes
} from './plain-properties';
import { PropertyField } from './PropertyField';
import { OptionBadge, PROPERTY_TYPES, PropertyIcon } from './PropertyValue';
import { usePlainTypes, useSetPlainType } from './use-plain-types';

/**
 * The properties of a page outside a database, in its page panel: every frontmatter key but the page's own, such as
 * `icon`, in compact rows of the name, which opens the property's menu, and the value. Types are the workspace's by
 * name, else read from the value, see `plainProperty`. "Add a property" picks a type, then a name, as for a database.
 */
export const PlainPropertyList: React.FC<TPlainPropertyListProps> = (props) => {
	const { path, values, links, readOnly, isUnreadable, onChange, onOpenLink } = props;
	const types = usePlainTypes();
	const setType = useSetPlainType();
	const [editing, setEditing] = React.useState<string | null>(null);
	const names = plainNames(values);

	if (isUnreadable) {
		return (
			<p className="text-subtle px-2 py-1.5 text-(length:--row-text) leading-(--row-leading)">
				The properties can't be read
			</p>
		);
	}
	const setValue = (name: string, value: unknown): void => {
		const isEmpty = value == null || value === '' || (Array.isArray(value) && !value.length);
		// Cleared, the property stays with no value, as in Notion; its menu deletes it
		onChange(isEmpty ? { empty: [name] } : { set: { [name]: value } });
	};
	const add = async (name: string, type: TPropertyType): Promise<void> => {
		// A name the workspace types otherwise gets " 2", so another page's property keeps its type
		const typed = types.get(name);
		const isOther = typed != null && typed.type !== type;
		const free = isOther ? nextName([...names, ...types.keys()], name) : name;
		// The page shows the property at once; its type follows as kioku.yaml is written
		onChange({ empty: [free] });
		if (types.get(free) == null) {
			await setType(free, { kind: 'type', to: type });
		}
	};

	return (
		<div role="list" aria-label="Properties" className="flex flex-col">
			{names.map((name) => {
				const plain = plainProperty(name, values[name], types, links[name]);
				return (
					<div
						key={name}
						role="listitem"
						aria-label={name}
						// size: Notion's 28px property line, the panel's names and values alike at every sidebar size
						className="flex min-h-(--h-row) items-start gap-1"
					>
						<PlainPropertyMenu
							name={name}
							plain={plain}
							taken={names}
							types={types}
							readOnly={readOnly}
							onChange={onChange}
							onType={(type) => void setType(name, { kind: 'type', to: type })}
						/>
						<PlainValue
							name={name}
							plain={plain}
							value={values[name]}
							row={{ folder: parentPath(path), path }}
							readOnly={readOnly}
							isEditing={editing === name}
							onEditingChange={(isEditing) => setEditing(isEditing ? name : null)}
							onChange={(value) => setValue(name, value)}
							onCreateOption={(option) => setType(name, { kind: 'addOption', option })}
							onOpenLink={onOpenLink}
						/>
					</div>
				);
			})}
			{readOnly ? null : (
				<AddPropertyPopover
					types={PLAIN_TYPES}
					taken={[...names, ...PAGE_OWN_KEYS]}
					existing={[...types]
						.filter(([name]) => !names.includes(name))
						.map(([name, typed]) => ({ name, type: typed.type }))}
					trigger={
						<Button
							variant="ghost"
							size="auto"
							// size: Notion's 28px property line, the panel's names and values alike at every sidebar size
							className="text-subtle flex h-(--h-row) gap-1.5 px-2 text-(length:--row-text) leading-(--row-leading)"
						>
							<PlusIcon className="size-(--icon-sm)" />
							Add a property
						</Button>
					}
					onAdd={add}
				/>
			)}
		</div>
	);
};

interface TPlainPropertyListProps {
	path: string;
	/** The page's frontmatter */
	values: Record<string, unknown>;
	/** The page links in its frontmatter's values, `PageFile.links` */
	links: Record<string, PropertyLink[]>;
	readOnly: boolean;
	/** The frontmatter doesn't parse, so nothing shows that could be written over it */
	isUnreadable: boolean;
	onChange: (changes: PropertyChanges) => void;
	/** A `[[link]]` in a value was clicked */
	onOpenLink: (link: string, e: React.MouseEvent) => void;
}

function nextName(taken: readonly string[], name: string): string {
	let n = 2;
	while (taken.includes(`${name} ${n}`) || isOwnKey(`${name} ${n}`)) {
		n++;
	}
	return `${name} ${n}`;
}

/**
 * A property's name, which opens its menu as a database property's does: the name to rename it on this page, its
 * type, the workspace's for every page with this name, and Delete, which takes it off this page
 */
const PlainPropertyMenu: React.FC<{
	name: string;
	plain: TPlainProperty;
	taken: string[];
	types: TPlainTypes;
	readOnly: boolean;
	onChange: (changes: PropertyChanges) => void;
	onType: (type: TPropertyType) => void;
}> = (props) => {
	const { name, plain, taken, types, readOnly, onChange, onType } = props;
	const [isOpen, setIsOpen] = React.useState(false);
	const icon = (
		<PropertyIcon property={{ name, type: iconType(plain) }} className="size-(--icon-sm)" />
	);
	const label = (
		<>
			{icon}
			<span className="truncate">{name}</span>
		</>
	);
	// The page panel's one text size, its rows', names in the secondary color and values in the label color
	// size: Notion's 28px property line, the panel's names and values alike at every sidebar size
	const box = `text-subtle flex h-(--h-row) w-(--w-panel-name) shrink-0 items-center gap-1.5 rounded px-2 ${ROW_TEXT}`;
	if (readOnly) {
		return (
			<span title={name} className={box}>
				{label}
			</span>
		);
	}
	const current = plain.kind === 'field' ? plain.property.type : null;
	const rename = (to: string): void => {
		const next = to.trim();
		if (next === '' || next === name || taken.includes(next) || isOwnKey(next)) {
			return;
		}
		onChange({ rename: [{ from: name, to: next }] });
		// The new name keeps the type when the workspace has none for it
		if (current != null && types.has(name) && !types.has(next)) {
			onType(current);
		}
	};
	return (
		<Popover open={isOpen} onOpenChange={setIsOpen}>
			<PopoverTrigger
				title={name}
				aria-label={`${name} property`}
				className={cn(
					box,
					'hover:bg-fill-hover data-popup-open:bg-fill-pressed transition-colors duration-100'
				)}
			>
				{label}
			</PopoverTrigger>
			<PopoverContent align="start" className="w-(--w-menu) p-(--menu-inset)">
				<div className="flex items-center gap-1 p-1">
					<span className="flex size-(--field-h) shrink-0 items-center justify-center">{icon}</span>
					<Input
						autoFocus
						defaultValue={name}
						aria-label="Property name"
						onBlur={(e) => rename(e.currentTarget.value)}
						onKeyDown={(e) => {
							if (e.key === 'Enter') {
								e.currentTarget.blur();
								setIsOpen(false);
							}
						}}
					/>
				</div>
				<PopoverLabel>Type, on every page</PopoverLabel>
				{PROPERTY_TYPES.filter((t) => (PLAIN_TYPES as readonly string[]).includes(t.type)).map(
					(t) => (
						<PopoverItem
							key={t.type}
							onClick={() => {
								setIsOpen(false);
								if (t.type !== current || !types.has(name)) {
									onType(t.type);
								}
							}}
						>
							<PropertyIcon property={{ name: t.label, type: t.type }} />
							{t.label}
							{t.type === current ? <CheckIcon className="text-base-content! ml-auto" /> : null}
						</PopoverItem>
					)
				)}
				<PopoverSeparator />
				<PopoverItem
					intent="error"
					onClick={() => {
						setIsOpen(false);
						onChange({ remove: [name] });
					}}
				>
					<Trash2Icon />
					Delete property
				</PopoverItem>
			</PopoverContent>
		</Popover>
	);
};

/** The icon a property shows: its type's, page links' as a relation's, and a list's as a multi-select's */
function iconType(plain: TPlainProperty): TPropertyType {
	switch (plain.kind) {
		case 'field':
			return plain.property.type;
		case 'links':
			return 'relation';
		case 'list':
			return 'multi_select';
		case 'other':
			return 'text';
	}
}

const PlainValue: React.FC<TPlainValueProps> = (props) => {
	const {
		name,
		plain,
		value,
		row,
		readOnly,
		isEditing,
		onEditingChange,
		onChange,
		onCreateOption,
		onOpenLink
	} = props;
	if (plain.kind === 'field') {
		return (
			<PropertyField
				property={plain.property}
				value={value}
				row={row}
				variant="property"
				readOnly={readOnly}
				isEditing={isEditing}
				onEditingChange={onEditingChange}
				onChange={onChange}
				onCreateOption={onCreateOption}
				className={cn(VALUE, 'flex-wrap gap-y-1')}
			/>
		);
	}
	if (plain.kind === 'other') {
		return (
			<span title={plain.text} className={cn(VALUE, 'text-subtle truncate')}>
				{plain.text}
			</span>
		);
	}
	if (isEditing && !readOnly) {
		return (
			<TextInput
				label={name}
				initial={plainListText(
					plain.kind === 'links' ? plain.links.map((link) => link.text) : plain.items
				)}
				onDone={(text) => {
					onEditingChange(false);
					if (text != null) {
						onChange(plainListValue(text, Array.isArray(value)));
					}
				}}
			/>
		);
	}
	return (
		<div
			onClick={() => !readOnly && onEditingChange(true)}
			className={cn(VALUE, 'flex-wrap gap-1', !readOnly && 'cursor-text')}
		>
			{plain.kind === 'links'
				? plain.links.map((link, i) => (
						<Button
							// Two links can name the same page
							// eslint-disable-next-line @eslint-react/no-array-index-key
							key={`${link.text}:${i}`}
							variant="bare"
							size="auto"
							onClick={(e) => {
								e.stopPropagation();
								onOpenLink(link.text, e);
							}}
							className="text-base-content hover:bg-fill-hover max-w-full gap-1 px-1 underline decoration-[color:color-mix(in_oklab,var(--base-content)_17%,transparent)] underline-offset-2"
						>
							<FileTextIcon className="text-faint size-(--icon-sm) shrink-0" />
							<span className="truncate">{link.name}</span>
						</Button>
					))
				: plain.items.map((item) => (
						<OptionBadge key={item} property={{ name, type: 'multi_select' }} option={item} />
					))}
		</div>
	);
};

interface TPlainValueProps {
	name: string;
	plain: TPlainProperty;
	value: unknown;
	row: { folder: string; path: string };
	readOnly: boolean;
	isEditing: boolean;
	onEditingChange: (isEditing: boolean) => void;
	onChange: (value: unknown) => void;
	onCreateOption: (option: string) => Promise<void>;
	onOpenLink: (link: string, e: React.MouseEvent) => void;
}

/** A text field that ends with Enter, Escape or leaving it, each keeping what was typed; `null` when nothing changed */
const TextInput: React.FC<{
	label: string;
	initial: string;
	onDone: (text: string | null) => void;
}> = (props) => {
	const { label, initial, onDone } = props;
	const [draft, setDraft] = React.useState(initial);
	const doneRef = React.useRef(false);
	const done = (text: string | null): void => {
		if (!doneRef.current) {
			doneRef.current = true;
			onDone(text);
		}
	};
	return (
		<input
			autoFocus
			aria-label={label}
			value={draft}
			onChange={(e) => setDraft(e.target.value)}
			onBlur={() => done(draft === initial ? null : draft)}
			onKeyDown={(e) => {
				e.stopPropagation();
				if (e.key === 'Enter' || e.key === 'Escape') {
					done(draft === initial ? null : draft);
				}
			}}
			// size: a name edited in place, as tall as the property row's large controls
			className="text-base-content placeholder:text-faint h-(--h-control-large) min-w-0 flex-1 bg-transparent text-sm outline-none"
		/>
	);
};

// The text of the panel's rows, which follows the Mac's sidebar size as the panel's lists do
const ROW_TEXT = 'text-(length:--row-text) leading-(--row-leading)';

// size: Notion's 28px property line, the panel's names and values alike at every sidebar size
const VALUE = `hover:bg-fill-hover flex min-h-(--h-row) min-w-0 flex-1 items-center rounded px-1.5 py-0.5 ${ROW_TEXT}`;
