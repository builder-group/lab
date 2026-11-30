import React from 'react';
import { ChevronRightIcon } from '@/components';
import type { RowGroup } from '@/environment';
import { cn } from '@/lib';
import type { TProperty } from './database';
import { formatValue, linkTitle } from './format';
import { OptionBadge } from './PropertyValue';

/** A group's value and count; clicking folds the group's rows away, like Notion */
export const GroupHeader: React.FC<TGroupHeaderProps> = (props) => {
	const { group, property, name, isCollapsed, onToggle, className } = props;
	return (
		<button
			type="button"
			aria-expanded={!isCollapsed}
			onClick={onToggle}
			className={cn(
				'hover:bg-secondary flex h-8 max-w-full items-center gap-1.5 rounded-md pr-2 pl-1 text-sm transition-colors duration-100',
				className
			)}
		>
			<ChevronRightIcon
				className={cn(
					'text-muted-foreground-3 ease-out-quint size-(--icon-sm) shrink-0 transition-transform duration-150',
					!isCollapsed && 'rotate-90'
				)}
			/>
			<GroupLabel value={group.value} property={property} name={name} />
			<span className="text-muted-foreground-2 text-xs tabular-nums">{group.count}</span>
		</button>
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
	value: unknown;
	property: TProperty | undefined;
	name: string;
}> = (props) => {
	const { value, property, name } = props;
	if (value == null || value === '') {
		return <span className="text-muted-foreground-2 truncate">No {name}</span>;
	}
	const type = property?.type;
	if (type === 'checkbox') {
		return (
			<span className="text-foreground">
				{value === true || value === 1 ? 'Checked' : 'Unchecked'}
			</span>
		);
	}
	if (property != null && (type === 'select' || type === 'status' || type === 'multi_select')) {
		return <OptionBadge property={property} option={String(value)} />;
	}
	const text = typeof value === 'string' ? linkTitle(value) : formatValue(value, property);
	return <span className="text-foreground truncate font-medium">{text}</span>;
};

/** A stable key for a group's value, for remembering which groups are folded */
export function groupKey(value: unknown): string {
	return JSON.stringify(value ?? null);
}
