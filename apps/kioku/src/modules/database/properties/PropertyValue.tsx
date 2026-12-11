import React from 'react';
import {
	ArrowUpRightIcon,
	Badge,
	CalendarClockIcon,
	CalendarIcon,
	CaseSensitiveIcon,
	Checkbox,
	CheckSquareIcon,
	Chip,
	CircleAlertIcon,
	CircleDotIcon,
	ClockIcon,
	FileTextIcon,
	HashIcon,
	IconButton,
	LinkIcon,
	MailIcon,
	PaperclipIcon,
	PhoneIcon,
	SigmaIcon,
	SquareFunctionIcon,
	TagsIcon,
	Tooltip,
	TypeIcon
} from '@/components';
import { openLink } from '@/environment';
import { cn, dateText } from '@/lib';
import type { TLine } from '../../editor';
import { LineText } from '../../links';
import { PageIcon, useTextLine, useWorkspace } from '../../workspace';
import type { TProperty, TPropertyType } from '../database';
import { FilesValue } from './FilesField';
import {
	formatNumber,
	formatValue,
	readDate,
	readError,
	readLinks,
	readList,
	urlAddress,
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
		isChipOpenedByModifier = false,
		onToggle,
		rowPath,
		typed = null,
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
					<CircleAlertIcon className="size-icon-sm shrink-0" />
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
					isReadOnly={onToggle == null}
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
						<RowChip
							// Links have no identity beyond their place; two can name the same page
							// eslint-disable-next-line @eslint-react/no-array-index-key
							key={`${link.title}:${i}`}
							link={link}
							onOpen={onOpenRow}
							isOpenedByModifier={isChipOpenedByModifier}
						/>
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
			const shown = type !== 'url' ? text : isFullLink ? urlAddress(text) : urlHost(text);
			const label = (
				<span className="text-base-content decoration-base-content/17 text-value truncate underline underline-offset-2">
					{shown}
				</span>
			);
			return (
				<span className={cn('flex min-w-0 items-center gap-1', className)}>
					{shown === text || isFullLink ? (
						label
					) : (
						<Tooltip content={text} className="max-w-96 break-all">
							{label}
						</Tooltip>
					)}
					<IconButton
						label={`Open ${text}`}
						// size: an action inside a value, as in a row
						size="small"
						onClick={(e) => {
							e.stopPropagation();
							openLink(type, text);
						}}
						// Shown while its cell is hovered or it has the keys
						className="text-faint opacity-0 transition-opacity group-hover/cell:opacity-100 focus-visible:opacity-100"
					>
						<ArrowUpRightIcon />
					</IconButton>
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
					<Checkbox checked={value} isReadOnly aria-label={property.name} className={className} />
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
						isChipOpenedByModifier={isChipOpenedByModifier}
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
			return value == null && typed == null ? null : (
				<TextValue
					text={formatValue(value)}
					typed={typed}
					path={rowPath ?? ''}
					linkOpens={isChipOpenedByModifier ? 'modifier' : 'click'}
					className={cn(
						'text-base-content text-value',
						clip,
						// Its line breaks show
						isWrapped && 'whitespace-pre-wrap',
						className
					)}
				/>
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
	/** Shows a link's whole address, without its `https://`; otherwise its site, with the address on hover */
	isFullLink?: boolean;
	/** Makes related pages open on click, or with `isChipOpenedByModifier` on ⌘-click */
	onOpenRow?: (path: string, event?: Pick<MouseEvent, 'metaKey' | 'shiftKey'>) => void;
	/** A table cell's chips, which leave a click to the cell and open only on ⌘-click or a middle click */
	isChipOpenedByModifier?: boolean;
	/** What was typed in a text, shown until it is the value */
	typed?: TLine | null;
	/** Makes a checkbox toggle in place */
	onToggle?: (checked: boolean) => void;
	className?: string;
}

/** A text property's value with its date mentions and page links, nothing until Rust has read one that may hold some */
const TextValue: React.FC<TTextValueProps> = (props) => {
	const { text, typed, ...rest } = props;
	const read = useTextLine(text);
	const line = typed ?? read;
	return line == null ? null : <LineText line={line} {...rest} />;
};

interface TTextValueProps extends Omit<React.ComponentProps<typeof LineText>, 'line'> {
	text: string;
	typed: TLine | null;
}

/** A rollup of checkboxes as a share is a percentage, like in Notion */
function numberFormat(property: TProperty): TProperty {
	return property.format == null && property.function === 'percent_checked'
		? { ...property, format: 'percent' }
		: property;
}

/**
 * An option as a badge in its color, see `optionColor`: a tag with small corners, and a status Notion's round pill
 * with a dot, so the two read apart everywhere. A status's groups read apart by the headings its picker lists them
 * under. With `onRemove`, a picker's chosen option, its × sits inside it.
 */
export const OptionBadge: React.FC<{
	property: TProperty;
	option: string;
	onRemove?: () => void;
	className?: string;
}> = (props) => {
	const { property, option, onRemove, className } = props;
	const isStatus = property.type === 'status';
	return (
		<Badge
			variant="ghost"
			size="small"
			style={optionStyle(optionColor(property, option))}
			onRemove={onRemove}
			removeLabel={`Remove ${option}`}
			// From the left, so a long value ends in an ellipsis rather than being cut at both ends. At the value's size,
			// a table's 14px
			className={cn(
				OPTION_PILL,
				'text-value justify-start',
				isStatus
					? cn('gap-1.25 pl-1.75', onRemove == null && 'pr-2.25')
					: 'rounded-(--radius-inline)',
				className
			)}
		>
			{isStatus ? (
				<span data-status-dot="" className="size-2 shrink-0 rounded-full bg-(--option-dot)" />
			) : null}
			<span className="min-w-0 truncate">{option}</span>
		</Badge>
	);
};

/**
 * A related page as a chip: its icon and title, which opens it when the value allows. In a table's cell a click is
 * the cell's, which opens the relation's picker as Notion's does, and only ⌘-click or a middle click opens the page,
 * in a tab behind, so a click meant for the cell never leaves the table.
 */
const RowChip: React.FC<{
	link: TLinkedRow;
	onOpen?: (path: string, event?: Pick<MouseEvent, 'metaKey' | 'shiftKey'>) => void;
	isOpenedByModifier: boolean;
}> = (props) => {
	const { link, onOpen, isOpenedByModifier } = props;
	const workspace = useWorkspace();
	const { path } = link;
	// A day's page reads as the day, also through a link to none
	const title = workspace.tree.pageTitle(path ?? link.title);
	const icon =
		path == null ? (
			<FileTextIcon className="text-faint size-(--icon-link) shrink-0" />
		) : (
			<PageIcon path={path} size="link" />
		);
	if (isOpenedByModifier && onOpen != null && path != null) {
		const openFrom = (event: React.MouseEvent): void => {
			event.stopPropagation();
			event.preventDefault();
			onOpen(path, { metaKey: true, shiftKey: event.shiftKey });
		};
		return (
			<span
				className="inline-flex min-w-0 shrink-0"
				onClick={(event) => {
					if (event.metaKey || event.ctrlKey) {
						openFrom(event);
					}
				}}
				onAuxClick={(event) => {
					if (event.button === 1) {
						openFrom(event);
					}
				}}
			>
				<Chip title={title} icon={icon} />
			</span>
		);
	}
	return (
		<Chip
			title={title}
			isMuted={path == null}
			icon={icon}
			onOpen={onOpen != null && path != null ? () => onOpen(path) : undefined}
		/>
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

/** The icon of a property, or of the title, Notion's "Aa" */
export const PropertyIcon: React.FC<{ property: TProperty | null; className?: string }> = (
	props
) => {
	const { property, className } = props;
	const Icon = property == null ? CaseSensitiveIcon : PROPERTY_ICONS[property.type];
	return <Icon className={cn('text-faint size-icon-sm shrink-0', className)} />;
};
