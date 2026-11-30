import React from 'react';
import { pageTitle, ShownTitle } from '../workspace';
import type { TProperty } from './database';
import { GroupHeader, groupKey } from './GroupHeader';
import { RowProperties } from './ListView';
import type { TRowSection } from './use-database';

/** Rows as cards with the title and the shown properties, like Notion's gallery without covers */
export const GalleryView: React.FC<TGalleryViewProps> = (props) => {
	const { sections, columns, groupProperty, groupName, collapsed, onToggleGroup, onOpenRow } =
		props;
	return (
		<div className="flex flex-col gap-2 py-3">
			{sections.map((section) => {
				const key = section.group == null ? 'all' : groupKey(section.group.value);
				const isCollapsed = section.group != null && collapsed.has(key);
				return (
					<section key={key} className="flex flex-col gap-2">
						{section.group != null ? (
							<GroupHeader
								group={section.group}
								property={groupProperty}
								name={groupName}
								isCollapsed={isCollapsed}
								onToggle={() => onToggleGroup(key)}
								className="self-start"
							/>
						) : null}
						{isCollapsed || !section.rows.length ? null : (
							<div
								role="list"
								aria-label="Pages"
								className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-3"
							>
								{section.rows.map((row) => (
									<div
										key={row.path}
										data-row-path={row.path}
										// Not a button: url properties inside have their own open button
										role="link"
										tabIndex={0}
										aria-label={pageTitle(row.path)}
										onClick={(e) => onOpenRow(row.path, e)}
										onKeyDown={(e) => {
											if (e.key === 'Enter') {
												onOpenRow(row.path);
											}
										}}
										className="bg-card hover:bg-card-hover shadow-card flex min-h-20 flex-col items-start gap-2 rounded-(--radius-card) border-[0.5px] border-(--card-hairline) p-3 text-left transition-colors duration-100"
									>
										<span className="text-foreground line-clamp-2 text-sm font-medium">
											<ShownTitle path={row.path} />
										</span>
										<RowProperties
											row={row}
											// The group already says it
											columns={columns.filter((p) => p !== groupProperty)}
											isStacked
										/>
									</div>
								))}
							</div>
						)}
					</section>
				);
			})}
		</div>
	);
};

interface TGalleryViewProps {
	/** Rows fetched from the first on, in their groups */
	sections: TRowSection[];
	columns: TProperty[];
	groupProperty: TProperty | undefined;
	groupName: string;
	collapsed: ReadonlySet<string>;
	onToggleGroup: (key: string) => void;
	onOpenRow: (path: string, event?: Pick<MouseEvent, 'metaKey' | 'shiftKey'>) => void;
}
