import { FileText } from 'lucide-react';
import React from 'react';
import type { TRow } from '@/environment';
import { cn } from '@/lib';
import { useWorkspace } from '../workspace';
import type { TProperty, TPropertyType } from './database';
import { readList } from './format';
import { GroupHeader, groupKey } from './GroupHeader';
import { PropertyValue } from './PropertyValue';
import type { TRowSection } from './use-database';

/** Rows as one line each, the title on the left and the shown properties on the right, like Notion's list */
export const ListView: React.FC<TRowViewProps> = (props) => {
	const { sections, columns, groupProperty, groupName, collapsed, onToggleGroup } = props;
	const workspace = useWorkspace();
	return (
		<div role="list" aria-label="Pages" className="flex flex-col py-1">
			{sections.map((section) => {
				const key = section.group == null ? 'all' : groupKey(section.group.value);
				const isCollapsed = section.group != null && collapsed.has(key);
				return (
					<React.Fragment key={key}>
						{section.group != null ? (
							<GroupHeader
								group={section.group}
								property={groupProperty}
								name={groupName}
								isCollapsed={isCollapsed}
								onToggle={() => onToggleGroup(key)}
								className="mt-2"
							/>
						) : null}
						{isCollapsed
							? null
							: section.rows.map((row) => (
									<div
										key={row.path}
										// Not a button: url properties inside have their own open button
										role="link"
										tabIndex={0}
										aria-label={row.title}
										onClick={() => workspace.open(row.path)}
										onKeyDown={(e) => {
											if (e.key === 'Enter') {
												workspace.open(row.path);
											}
										}}
										className="hover:bg-secondary flex h-9 items-center gap-2 rounded-md px-2 text-left transition-colors duration-100"
									>
										<FileText className="text-icon-muted size-4 shrink-0" />
										<span className="text-foreground min-w-0 flex-1 truncate text-sm font-medium">
											{row.title}
										</span>
										<RowProperties
											row={row}
											columns={columns.filter((p) => p !== groupProperty)}
											className="max-w-[60%] justify-end"
										/>
									</div>
								))}
					</React.Fragment>
				);
			})}
		</div>
	);
};

export interface TRowViewProps {
	sections: TRowSection[];
	columns: TProperty[];
	groupProperty: TProperty | undefined;
	groupName: string;
	collapsed: ReadonlySet<string>;
	onToggleGroup: (key: string) => void;
}

const LABELLED = new Set<TPropertyType>(['number', 'checkbox', 'rollup', 'formula']);

/** A row's non-empty shown properties side by side; empty ones leave no gap */
export const RowProperties: React.FC<{
	row: TRow;
	columns: TProperty[];
	isStacked?: boolean;
	className?: string;
}> = (props) => {
	const { row, columns, isStacked = false, className } = props;
	const workspace = useWorkspace();
	const shown = columns.filter((p) => {
		const value = row.properties[p.name];
		return p.type === 'checkbox' ? value === true : readList(value).length > 0;
	});
	if (!shown.length) {
		return null;
	}
	return (
		<span
			className={cn(
				'flex min-w-0 gap-x-3 gap-y-1.5',
				isStacked ? 'flex-col items-start' : 'items-center overflow-hidden',
				className
			)}
		>
			{shown.map((property) => (
				<span
					key={property.name}
					// A card's related pages can wrap, with the name staying on their first line
					className={cn(
						'flex max-w-full min-w-0 gap-1.5',
						isStacked ? 'items-start' : 'items-center'
					)}
				>
					{/* A bare number or checkbox says nothing without its name */}
					{LABELLED.has(property.type) ? (
						<span className="text-muted-foreground-2 shrink-0 text-xs leading-5">
							{property.name}
						</span>
					) : null}
					<PropertyValue
						property={property}
						value={row.properties[property.name]}
						// Cards have room for a second line of related pages
						isWrapped={isStacked}
						onOpenRow={(path) => workspace.open(path)}
						className={cn('min-w-0', !isStacked && 'text-muted-foreground-1 shrink')}
					/>
				</span>
			))}
		</span>
	);
};
