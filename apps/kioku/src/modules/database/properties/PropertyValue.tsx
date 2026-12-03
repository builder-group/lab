import React from 'react';
import {
	ArrowUpRightIcon,
	Badge,
	CalendarClockIcon,
	CalendarIcon,
	Checkbox,
	CheckSquareIcon,
	CircleAlertIcon,
	CircleDotIcon,
	ClockIcon,
	FileTextIcon,
	HashIcon,
	LinkIcon,
	ListIcon,
	MailIcon,
	PaperclipIcon,
	PhoneIcon,
	SigmaIcon,
	SquareFunctionIcon,
	TagsIcon,
	Tooltip,
	TypeIcon,
	XIcon
} from '@/components';
import { openLink } from '@/environment';
import { cn, dateText } from '@/lib';
import { PageIcon, useWorkspace } from '../../workspace';
import type { TProperty, TPropertyType } from '../database';
import { FilesValue } from './FilesField';
import {
	formatNumber,
	formatValue,
	readDate,
	readError,
	readLinks,
	readList,
	urlHost,
	type TLinkedRow
} from './format';
import { OPTION_PILL, optionColor, optionStyle } from './option-colors';

/**
 * A property value as it shows in a cell, a list row, a card or a page's properties: options as badges,
 * related pages as chips, dates in words and links that open with the system. Editing lives in PropertyField.
 */
export const PropertyValue: React.FC<TPropertyValueProps> = (props) => {
	const {
		property,
		value,
		isWrapped = false,
		isClipped = true,
		isFullLink = false,
		onOpenRow,
		onToggle,
		rowPath,
		className
	} = props;
	const wrap = isWrapped ? 'flex-wrap' : isClipped ? 'overflow-hidden' : '';
	const clip = isClipped
		? 'truncate'
		: isWrapped
			? 'break-words whitespace-normal'
			: 'whitespace-nowrap';

	const error = readError(value);
	if (error != null) {
		return (
			<Tooltip content={error}>
				<span
					className={cn('text-faint text-value inline-flex items-center gap-1', className)}
					aria-label={`Error: ${error}`}
				>
					<CircleAlertIcon className="size-(--icon-sm) shrink-0" />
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
				<span className={cn('text-base-content text-value', clip, className)}>
					{dateText(date, property.dateFormat ?? null)}
				</span>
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
			const shown = type === 'url' && !isFullLink ? urlHost(text) : text;
			const label = (
				<span className="text-base-content decoration-base-content/17 text-value truncate underline underline-offset-2">
					{shown}
				</span>
			);
			return (
				<span className={cn('flex min-w-0 items-center gap-1', className)}>
					{shown === text ? (
						label
					) : (
						<Tooltip content={text} className="max-w-96 break-all">
							{label}
						</Tooltip>
					)}
					<button
						type="button"
						aria-label={`Open ${text}`}
						onClick={(e) => {
							e.stopPropagation();
							openLink(type, text);
						}}
						className="text-faint hover:text-base-content hover:bg-base-content/5 flex size-5 shrink-0 items-center justify-center rounded opacity-0 transition-opacity group-hover/cell:opacity-100 focus-visible:opacity-100"
					>
						<ArrowUpRightIcon className="size-(--icon-sm)" />
					</button>
				</span>
			);
		}
		case 'files':
			return (
				<FilesValue value={value} rowPath={rowPath} isWrapped={isWrapped} className={className} />
			);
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
						isClipped={isClipped}
						onOpenRow={onOpenRow}
						className={className}
					/>
				);
			}
			return value == null || value === '' ? null : (
				<span className={cn('text-base-content text-value tabular-nums', clip, className)}>
					{typeof value === 'number'
						? formatNumber(value, numberFormat(property))
						: formatValue(value)}
				</span>
			);
		case 'number':
			return typeof value === 'number' ? (
				<span className={cn('text-base-content text-value tabular-nums', clip, className)}>
					{formatNumber(value, property)}
				</span>
			) : value == null ? null : (
				<span className={cn('text-base-content text-value', clip, className)}>{String(value)}</span>
			);
		case 'text':
			return value == null || value === '' ? null : (
				<span className={cn('text-base-content text-value', clip, className)}>
					{formatValue(value)}
				</span>
			);
	}
};

interface TPropertyValueProps {
	property: TProperty;
	value: unknown;
	/** The row the value belongs to, which a file's path is relative to */
	rowPath?: string;
	/** Lets badges and chips wrap onto more lines, as in a page's properties; cells stay one line */
	isWrapped?: boolean;
	/**
	 * Ends long values with an ellipsis. Table cells turn it off and fade the value out at their own edge
	 * instead.
	 */
	isClipped?: boolean;
	/** Shows a link's whole address; otherwise its site, with the address on hover */
	isFullLink?: boolean;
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

/**
 * An option as a badge in its color, see `optionColor`. Status options also have a dot in the badge's color
 * whose fill shows the group, so to-do, in progress and complete read apart whatever their options' colors: an
 * empty ring, half filled, then full.
 */
export const OptionBadge: React.FC<{ property: TProperty; option: string; className?: string }> = (
	props
) => {
	const { property, option, className } = props;
	const isStatus = property.type === 'status';
	const group = property.groups?.[option] ?? 'todo';
	return (
		<Badge
			variant="ghost"
			size="sm"
			style={optionStyle(optionColor(property, option))}
			// From the left, so a long value ends in an ellipsis rather than being cut at both ends. At the value's size,
			// a table's 14px, on Notion's 3px corners
			className={cn(
				OPTION_PILL,
				'text-value justify-start rounded-(--radius-inline)',
				isStatus && 'gap-1.5',
				className
			)}
		>
			{isStatus ? (
				<span
					data-group={group}
					className={cn(
						'size-2 shrink-0 rounded-full border-[1.25px] border-current',
						group === 'doing' && 'bg-[linear-gradient(90deg,currentColor_50%,transparent_50%)]',
						group === 'done' && 'bg-current'
					)}
				/>
			) : null}
			<span className="min-w-0 truncate">{option}</span>
		</Badge>
	);
};

/** A related page; opens it when `onOpen` is given and the link names a row */
const RowChip: React.FC<{
	link: TLinkedRow;
	onOpen?: (path: string) => void;
	onRemove?: () => void;
}> = (props) => {
	const { link, onOpen, onRemove } = props;
	const workspace = useWorkspace();
	const { path } = link;
	// A day's page reads as the day, also through a link to none
	const title = workspace.tree.pageTitle(path ?? link.title);
	const content = (
		<>
			{path == null ? (
				<FileTextIcon className="text-faint size-(--icon-link) shrink-0" />
			) : (
				<PageIcon path={path} size="link" />
			)}
			<ChipTitle title={title} />
		</>
	);
	// A small page chip like Notion's relations: the page's icon and title on a quiet fill
	const chip = cn(
		'bg-base-content/5 text-value inline-flex h-5 max-w-full shrink-0 items-center gap-1 rounded px-1.5',
		path == null ? 'text-subtle' : 'text-base-content'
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
					title={title}
					className={cn(
						chip,
						'hover:bg-base-content/8 decoration-base-content/17 underline-offset-2 transition-colors duration-100 hover:underline'
					)}
				>
					{content}
				</button>
			) : (
				<span title={title} className={chip}>
					{content}
				</span>
			)}
			{onRemove != null ? (
				<button
					type="button"
					aria-label={`Remove ${link.title}`}
					onClick={(e) => {
						e.stopPropagation();
						onRemove();
					}}
					className="text-faint hover:text-base-content hover:bg-base-content/5 flex size-4 items-center justify-center rounded-(--radius-inline)"
				>
					<XIcon className="size-(--icon-xs)" />
				</button>
			) : null}
		</span>
	);
};

/**
 * A chip's title, cut at its end like every chip's, except that a last part in brackets stays whole, so Keep both's
 * "2026-11-30 (other device)" reads apart from the day it copies. The whole title shows on hover.
 */
const ChipTitle: React.FC<{ title: string }> = (props) => {
	const { title } = props;
	const parts = /^(.+?) (\([^()]+\))$/.exec(title);
	if (parts == null) {
		return <span className="truncate">{title}</span>;
	}
	return (
		<span className="flex min-w-0">
			<span className="truncate">{parts[1]}</span>
			{/* A space's width that stays after the ellipsis, which a trailing space wouldn't */}
			<span className="ml-[0.25em] shrink-0">{parts[2]}</span>
		</span>
	);
};

const PROPERTY_ICONS: Record<TPropertyType, React.FC<{ className?: string }>> = {
	text: TypeIcon,
	number: HashIcon,
	select: CircleDotIcon,
	multi_select: TagsIcon,
	status: ClockIcon,
	date: CalendarIcon,
	checkbox: CheckSquareIcon,
	url: LinkIcon,
	email: MailIcon,
	phone: PhoneIcon,
	files: PaperclipIcon,
	created: CalendarClockIcon,
	edited: CalendarClockIcon,
	relation: ArrowUpRightIcon,
	rollup: SigmaIcon,
	formula: SquareFunctionIcon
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
	{ type: 'files', label: 'Files & media' },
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
	const Icon = property == null ? ListIcon : PROPERTY_ICONS[property.type];
	return <Icon className={cn('text-faint size-(--icon-sm) shrink-0', className)} />;
};
