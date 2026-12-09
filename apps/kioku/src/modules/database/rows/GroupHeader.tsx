import React from 'react';
import { Button, ChevronRightIcon } from '@/components';
import type { RowGroup } from '@/environment';
import { cn } from '@/lib';
import type { TProperty } from '../database';
import { formatValue } from '../properties/format';
import { OptionBadge } from '../properties/PropertyValue';

/** A group's value and count; clicking folds the group's rows away, like Notion */
export const GroupHeader: React.FC<TGroupHeaderProps> = (props) => {
	const { group, property, name, isCollapsed, onToggle, className } = props;
	return (
		<Button
			variant="bare"
			size="auto"
			aria-expanded={!isCollapsed}
			onClick={onToggle}
			className={cn(
				// size: a group's heading, a button at the page's row, 32, `--row-h`, that fits its label rather than a row's width
				'hover:bg-fill-hover flex h-(--h-row-lg) w-auto max-w-full shrink justify-start gap-1.5 rounded pr-2 pl-1 text-sm',
				className
			)}
		>
			<ChevronRightIcon
				className={cn(
					'text-faint ease-out-quint size-(--icon-sm) shrink-0 transition-transform duration-150 motion-reduce:transition-none',
					!isCollapsed && 'rotate-90'
				)}
			/>
			<GroupLabel group={group} property={property} name={name} />
			<span className="text-subtle text-xs tabular-nums">{group.count}</span>
		</Button>
	);
};

interface TGroupHeaderProps {
	group: RowGroup;
	property: TProperty | undefined;
	/** The grouping property's name, for "No Status" */
	name: string;
	isCollapsed: boolean;
	onToggle: () => void;
	className?: string;
}

/** A group's value as its header shows it: an option's badge, Checked, a title, or "No Status" */
export const GroupLabel: React.FC<{
	group: RowGroup;
	property: TProperty | undefined;
	name: string;
}> = (props) => {
	const { group, property, name } = props;
	const { value, title } = group;
	if (value == null || value === '') {
		return <span className="text-subtle truncate">No {name}</span>;
	}
	const type = property?.type;
	if (type === 'checkbox') {
		return (
			<span className="text-base-content">
				{value === true || value === 1 ? 'Checked' : 'Unchecked'}
			</span>
		);
	}
	if (property != null && (type === 'select' || type === 'status' || type === 'multi_select')) {
		return <OptionBadge property={property} option={String(value)} />;
	}
	const text = title ?? (typeof value === 'string' ? value : formatValue(value, property));
	return <span className="text-base-content truncate font-medium">{text}</span>;
};

/** A stable key for a group's value, for remembering which groups are folded */
export function groupKey(value: unknown): string {
	return JSON.stringify(value ?? null);
}
