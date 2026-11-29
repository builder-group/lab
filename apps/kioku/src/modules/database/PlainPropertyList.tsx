import { FileText, Plus } from 'lucide-react';
import React from 'react';
import { cn } from '@/lib';
import { parentPath } from '../workspace';
import { linkTitle } from './format';
import {
	PAGE_KEYS,
	plainListText,
	plainListValue,
	plainProperty,
	plainValue,
	type TPlainProperty
} from './plain-properties';
import { PropertyField } from './PropertyField';
import { OptionBadge } from './PropertyValue';

/**
 * The properties of a page outside a database, every frontmatter key but the page's own `icon` and `cover`, in
 * compact rows: the key, then the value, edited as its YAML form suggests (see `plainProperty`). There is no schema
 * to add to, so "Add a property" asks for a name and then a value.
 */
export const PlainPropertyList: React.FC<TPlainPropertyListProps> = (props) => {
	const { path, values, readOnly, isUnreadable, onChange, onOpenLink } = props;
	const [editing, setEditing] = React.useState<string | null>(null);
	const names = Object.keys(values).filter((name) => !PAGE_KEYS.has(name));

	if (isUnreadable) {
		return (
			<p className="text-muted-foreground-2 px-2 py-1.5 text-xs">The properties can't be read</p>
		);
	}
	return (
		<div role="list" aria-label="Properties" className="flex flex-col">
			{names.map((name) => (
				<div
					key={name}
					role="listitem"
					aria-label={name}
					className="flex min-h-7 items-start gap-2 px-2"
				>
					<span
						title={name}
						className="text-muted-foreground-2 flex h-7 w-24 shrink-0 items-center truncate text-xs"
					>
						{name}
					</span>
					<PlainValue
						name={name}
						plain={plainProperty(name, values[name])}
						value={values[name]}
						row={{ folder: parentPath(path), path }}
						readOnly={readOnly}
						isEditing={editing === name}
						onEditingChange={(isEditing) => setEditing(isEditing ? name : null)}
						onChange={(value) => onChange(name, value)}
						onOpenLink={onOpenLink}
					/>
				</div>
			))}
			{readOnly ? null : (
				<AddProperty taken={names} onAdd={(name, value) => onChange(name, value)} />
			)}
		</div>
	);
};

interface TPlainPropertyListProps {
	path: string;
	/** The page's frontmatter */
	values: Record<string, unknown>;
	readOnly: boolean;
	/** The frontmatter doesn't parse, so nothing shows that could be written over it */
	isUnreadable: boolean;
	/** A `null` value removes the property */
	onChange: (name: string, value: unknown) => void;
	/** A `[[link]]` in a value was clicked */
	onOpenLink: (link: string, e: React.MouseEvent) => void;
}

const PlainValue: React.FC<TPlainValueProps> = (props) => {
	const { name, plain, value, row, readOnly, isEditing, onEditingChange, onChange, onOpenLink } =
		props;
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
				className={cn(VALUE, 'flex-wrap gap-y-1')}
			/>
		);
	}
	if (plain.kind === 'other') {
		return (
			<span title={plain.text} className={cn(VALUE, 'text-muted-foreground-2 truncate')}>
				{plain.text}
			</span>
		);
	}
	if (isEditing && !readOnly) {
		return (
			<TextInput
				label={name}
				initial={plainListText(plain.items)}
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
				? plain.items.map((link, i) => (
						<button
							// Two links can name the same page
							// eslint-disable-next-line @eslint-react/no-array-index-key
							key={`${link}:${i}`}
							type="button"
							onClick={(e) => {
								e.stopPropagation();
								onOpenLink(link, e);
							}}
							className="text-foreground hover:bg-secondary inline-flex max-w-full items-center gap-1 rounded px-1 underline decoration-[var(--border-3)] underline-offset-2"
						>
							<FileText className="text-icon-muted size-(--icon-xs) shrink-0" />
							<span className="truncate">{linkTitle(link)}</span>
						</button>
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
	onOpenLink: (link: string, e: React.MouseEvent) => void;
}

/** "Add a property": a name, then its value, each confirmed with Enter; Escape or leaving the field stops */
const AddProperty: React.FC<{ taken: string[]; onAdd: (name: string, value: unknown) => void }> = (
	props
) => {
	const { taken, onAdd } = props;
	const [step, setStep] = React.useState<{ name: string | null } | null>(null);
	if (step == null) {
		return (
			<button
				type="button"
				onClick={() => setStep({ name: null })}
				className="text-muted-foreground-2 hover:bg-secondary hover:text-foreground flex h-7 w-fit items-center gap-1.5 rounded px-2 text-xs transition-colors duration-100"
			>
				<Plus className="size-(--icon-sm)" />
				Add a property
			</button>
		);
	}
	if (step.name == null) {
		return (
			<div className="flex h-7 items-center px-2">
				<TextInput
					key="name"
					label="Property name"
					placeholder="Name"
					initial=""
					onDone={(text) => {
						const name = text?.trim() ?? '';
						const isFree = name !== '' && !taken.includes(name) && !PAGE_KEYS.has(name);
						setStep(isFree ? { name } : null);
					}}
				/>
			</div>
		);
	}
	const { name } = step;
	return (
		<div className="flex min-h-7 items-center gap-2 px-2">
			<span className="text-muted-foreground-2 w-24 shrink-0 truncate text-xs">{name}</span>
			<TextInput
				key="value"
				label={`${name} value`}
				placeholder="Value"
				initial=""
				onDone={(text) => {
					setStep(null);
					const value = text != null ? plainValue(text) : null;
					if (value != null) {
						onAdd(name, value);
					}
				}}
			/>
		</div>
	);
};

/** A text field that ends with Enter, Escape (`null`) or leaving it */
const TextInput: React.FC<{
	label: string;
	initial: string;
	placeholder?: string;
	onDone: (text: string | null) => void;
}> = (props) => {
	const { label, initial, placeholder, onDone } = props;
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
			placeholder={placeholder}
			value={draft}
			onChange={(e) => setDraft(e.target.value)}
			onBlur={() => done(draft === initial ? null : draft)}
			onKeyDown={(e) => {
				e.stopPropagation();
				if (e.key === 'Enter') {
					done(draft === initial ? null : draft);
				} else if (e.key === 'Escape') {
					done(null);
				}
			}}
			className="text-foreground placeholder:text-muted-foreground-3 h-7 min-w-0 flex-1 bg-transparent text-sm outline-none"
		/>
	);
};

const VALUE =
	'hover:bg-secondary flex min-h-7 min-w-0 flex-1 items-center rounded px-1.5 py-0.5 text-sm';
