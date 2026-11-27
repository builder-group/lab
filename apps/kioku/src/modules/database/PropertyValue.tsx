import {
	ArrowUpRight,
	Calendar,
	CalendarClock,
	CheckSquare,
	CircleAlert,
	CircleDot,
	Clock,
	FileText,
	Hash,
	Link,
	List,
	Mail,
	Phone,
	Sigma,
	SquareFunction,
	Tags,
	Type,
	X
} from 'lucide-react';
import React from 'react';
import { Badge, Checkbox, Tooltip } from '@/components';
import { openLink } from '@/environment';
import { cn } from '@/lib';
import type { TProperty, TPropertyType, TStatusGroup } from './database';
import {
	formatDate,
	formatNumber,
	formatValue,
	readDate,
	readError,
	readLinks,
	readList,
	type TLinkedRow
} from './format';

/**
 * A property value as it shows in a cell, a list row, a card or a page's properties: options as badges,
 * related pages as chips, dates in words and links that open with the system. Editing lives in PropertyField.
 */
export const PropertyValue: React.FC<TPropertyValueProps> = (props) => {
	const { property, value, isWrapped = false, onOpenRow, onToggle, className } = props;
	const wrap = isWrapped ? 'flex-wrap' : 'overflow-hidden';

	const error = readError(value);
	if (error != null) {
		return (
			<Tooltip content={error}>
				<span
					className={cn('text-muted-3 inline-flex items-center gap-1 text-sm', className)}
					aria-label={`Error: ${error}`}
				>
					<CircleAlert className="size-3.5 shrink-0" />
					Error
				</span>
			</Tooltip>
		);
	}

	switch (property.type) {
		case 'checkbox':
			return (
				<Checkbox
					checked={value === true}
					onCheckedChange={onToggle}
					disabled={onToggle == null}
					aria-label={property.name}
					onClick={(e) => e.stopPropagation()}
					className={className}
				/>
			);
		case 'select':
		case 'status':
		case 'multi_select': {
			const options = readList(value);
			if (!options.length) {
				return null;
			}
			return (
				<span className={cn('flex min-w-0 items-center gap-1', wrap, className)}>
					{options.map((option) => (
						<OptionBadge key={option} property={property} option={option} />
					))}
				</span>
			);
		}
		case 'relation': {
			const links = readLinks(value);
			if (!links.length) {
				return null;
			}
			return (
				<span className={cn('flex min-w-0 items-center gap-1', wrap, className)}>
					{links.map((link, i) => (
						// Links have no identity beyond their place; two can name the same page
						// eslint-disable-next-line @eslint-react/no-array-index-key
						<RowChip key={`${link.title}:${i}`} link={link} onOpen={onOpenRow} />
					))}
				</span>
			);
		}
		case 'date':
		case 'created':
		case 'edited': {
			const date = readDate(value);
			return date == null ? null : (
				<span className={cn('text-fg truncate text-sm', className)}>{formatDate(date)}</span>
			);
		}
		case 'url':
		case 'email':
		case 'phone': {
			const text = typeof value === 'string' ? value : formatValue(value);
			if (text === '') {
				return null;
			}
			const type = property.type;
			return (
				<span className={cn('flex min-w-0 items-center gap-1', className)}>
					<span className="text-fg decoration-border-3 truncate text-sm underline underline-offset-2">
						{text}
					</span>
					<button
						type="button"
						aria-label={`Open ${text}`}
						onClick={(e) => {
							e.stopPropagation();
							openLink(type, text);
						}}
						className="text-icon hover:text-fg hover:bg-secondary flex size-5 shrink-0 items-center justify-center rounded-md opacity-0 transition-opacity group-hover/cell:opacity-100 focus-visible:opacity-100"
					>
						<ArrowUpRight className="size-3.5" />
					</button>
				</span>
			);
		}
		case 'formula':
		case 'rollup':
			if (typeof value === 'boolean') {
				return (
					<Checkbox checked={value} disabled aria-label={property.name} className={className} />
				);
			}
			if (Array.isArray(value) && value.some((v) => typeof v === 'object' && v != null)) {
				return (
					<PropertyValue
						property={{ ...property, type: 'relation' }}
						value={value}
						isWrapped={isWrapped}
						onOpenRow={onOpenRow}
						className={className}
					/>
				);
			}
			return value == null || value === '' ? null : (
				<span className={cn('text-fg truncate text-sm tabular-nums', className)}>
					{typeof value === 'number'
						? formatNumber(value, numberFormat(property))
						: formatValue(value)}
				</span>
			);
		case 'number':
			return typeof value === 'number' ? (
				<span className={cn('text-fg truncate text-sm tabular-nums', className)}>
					{formatNumber(value, property)}
				</span>
			) : value == null ? null : (
				<span className={cn('text-fg truncate text-sm', className)}>{String(value)}</span>
			);
		case 'text':
			return value == null || value === '' ? null : (
				<span className={cn('text-fg truncate text-sm', className)}>{formatValue(value)}</span>
			);
	}
};

interface TPropertyValueProps {
	property: TProperty;
	value: unknown;
	/** Lets badges and chips wrap onto more lines, as in a page's properties; cells stay one line */
	isWrapped?: boolean;
	/** Makes related pages open on click */
	onOpenRow?: (path: string) => void;
	/** Makes a checkbox toggle in place */
	onToggle?: (checked: boolean) => void;
	className?: string;
}

/** A rollup of checkboxes as a share is a percentage, like in Notion */
function numberFormat(property: TProperty): TProperty {
	return property.format == null && property.function === 'percent_checked'
		? { ...property, format: 'percent' }
		: property;
}

/** An option as a badge; status options carry their group's color and a dot, like Notion */
export const OptionBadge: React.FC<{ property: TProperty; option: string; className?: string }> = (
	props
) => {
	const { property, option, className } = props;
	if (property.type !== 'status') {
		return <Badge className={className}>{option}</Badge>;
	}
	const group = property.groups?.[option] ?? 'todo';
	return (
		<Badge
			variant={STATUS_VARIANTS[group]}
			className={cn('gap-1.5 rounded-full pl-1.5', className)}
		>
			<span className={cn('size-1.5 shrink-0 rounded-full', STATUS_DOTS[group])} />
			{option}
		</Badge>
	);
};

const STATUS_VARIANTS = { todo: 'default', doing: 'primary', done: 'success' } as const;
const STATUS_DOTS: Record<TStatusGroup, string> = {
	todo: 'bg-muted-2',
	doing: 'bg-primary-ink',
	done: 'bg-success'
};

/** Status groups in order with their names in Notion */
export const STATUS_GROUPS: { group: TStatusGroup; label: string }[] = [
	{ group: 'todo', label: 'To-do' },
	{ group: 'doing', label: 'In progress' },
	{ group: 'done', label: 'Complete' }
];

/** A related page; opens it when `onOpen` is given and the link names a row */
export const RowChip: React.FC<{
	link: TLinkedRow;
	onOpen?: (path: string) => void;
	onRemove?: () => void;
}> = (props) => {
	const { link, onOpen, onRemove } = props;
	const { path } = link;
	const content = (
		<>
			<FileText className="text-icon size-3 shrink-0" />
			<span className="truncate">{link.title}</span>
		</>
	);
	const chip = cn(
		'inline-flex h-5 max-w-full shrink-0 items-center gap-1 rounded-md px-1 text-sm',
		path == null ? 'text-muted-2' : 'text-fg'
	);
	return (
		// Chips keep their width and a full cell clips the last one, like Notion, rather than squeezing every
		// chip down to its icon
		<span className="inline-flex max-w-56 shrink-0 items-center">
			{onOpen != null && path != null ? (
				<button
					type="button"
					onClick={(e) => {
						e.stopPropagation();
						onOpen(path);
					}}
					className={cn(
						chip,
						'hover:bg-secondary decoration-border-3 underline-offset-2 transition-colors duration-100 hover:underline'
					)}
				>
					{content}
				</button>
			) : (
				<span className={chip}>{content}</span>
			)}
			{onRemove != null ? (
				<button
					type="button"
					aria-label={`Remove ${link.title}`}
					onClick={(e) => {
						e.stopPropagation();
						onRemove();
					}}
					className="text-icon hover:text-fg hover:bg-secondary flex size-4 items-center justify-center rounded-sm"
				>
					<X className="size-3" />
				</button>
			) : null}
		</span>
	);
};

export const PROPERTY_ICONS: Record<TPropertyType, React.FC<{ className?: string }>> = {
	text: Type,
	number: Hash,
	select: CircleDot,
	multi_select: Tags,
	status: Clock,
	date: Calendar,
	checkbox: CheckSquare,
	url: Link,
	email: Mail,
	phone: Phone,
	created: CalendarClock,
	edited: CalendarClock,
	relation: ArrowUpRight,
	rollup: Sigma,
	formula: SquareFunction
};

/** Types in the order Notion offers them, with their names */
export const PROPERTY_TYPES: { type: TPropertyType; label: string }[] = [
	{ type: 'text', label: 'Text' },
	{ type: 'number', label: 'Number' },
	{ type: 'select', label: 'Select' },
	{ type: 'multi_select', label: 'Multi-select' },
	{ type: 'status', label: 'Status' },
	{ type: 'date', label: 'Date' },
	{ type: 'checkbox', label: 'Checkbox' },
	{ type: 'url', label: 'URL' },
	{ type: 'email', label: 'Email' },
	{ type: 'phone', label: 'Phone' },
	{ type: 'relation', label: 'Relation' },
	{ type: 'rollup', label: 'Rollup' },
	{ type: 'formula', label: 'Formula' },
	{ type: 'created', label: 'Created time' },
	{ type: 'edited', label: 'Last edited time' }
];

/** The icon of a property, or of the title */
export const PropertyIcon: React.FC<{ property: TProperty | null; className?: string }> = (
	props
) => {
	const { property, className } = props;
	const Icon = property == null ? List : PROPERTY_ICONS[property.type];
	return <Icon className={cn('text-icon size-3.5 shrink-0', className)} />;
};
