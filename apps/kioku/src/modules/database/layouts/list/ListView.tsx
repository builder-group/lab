import React from 'react';
import type { Row, RowGroup, RowPage } from '@/environment';
import { cn } from '@/lib';
import { PageIcon, ShownTitle, useWorkspace } from '../../../workspace';
import type { TProperty } from '../../database';
import { GroupHeader } from '../../rows/GroupHeader';
import { NewRow } from '../../rows/NewRow';
import { rowAt, type TRowItem } from '../../rows/row-window';
import { groupLabel } from '../../rows/rows';
import { useShownRows, useVirtualRows } from '../../rows/use-virtual-rows';
import { ROW_TEXT } from '../parts/row-text';
import { RowProperties } from '../parts/RowProperties';

/**
 * Rows as one line each, the title on the left and the shown properties on the right, like Notion's list. Only
 * the lines near the visible part render.
 */
export const ListView: React.FC<TListViewProps> = (props) => {
	const {
		folder,
		page,
		items,
		columns,
		groupProperty,
		groupName,
		subGroupProperty,
		subGroupName,
		onShowRows,
		onToggleGroup,
		onOpenRow,
		onSetValue,
		onCreateIn
	} = props;
	const boxRef = React.useRef<HTMLDivElement>(null);
	const virtual = useVirtualRows(boxRef, items.length, (i) =>
		items[i]?.kind === 'group' ? GROUP_HEIGHT : ROW_HEIGHT
	);
	useShownRows(virtual.items, items, onShowRows);
	const { measureElement } = virtual.virtualizer;
	// The group already says it
	const shown = React.useMemo(
		() => columns.filter((p) => p !== groupProperty),
		[columns, groupProperty]
	);
	return (
		<div className={cn('py-1', ROW_TEXT)}>
			<div
				ref={boxRef}
				role="list"
				aria-label="Pages"
				className="flex flex-col"
				style={{ paddingTop: virtual.before, paddingBottom: virtual.after }}
			>
				{virtual.items.map((line) => {
					const item = items[line.index];
					if (item == null) {
						return null;
					}
					if (item.kind === 'group') {
						// A sub-group's header sits one step in, under its group's
						const isSub = item.parent != null;
						return (
							<div
								key={item.key}
								ref={measureElement}
								data-index={line.index}
								className={cn('pt-2', isSub && 'pl-5')}
							>
								<GroupHeader
									group={item.group}
									property={isSub ? subGroupProperty : groupProperty}
									name={isSub ? subGroupName : groupName}
									isCollapsed={item.isCollapsed}
									onToggle={() => onToggleGroup(item.key)}
								/>
							</div>
						);
					}
					if (item.kind === 'new') {
						const label =
							item.sub == null
								? groupLabel(item.group.value, groupName)
								: groupLabel(item.sub.value, subGroupName);
						return (
							<div
								key={item.key}
								ref={measureElement}
								data-index={line.index}
								className={cn(item.sub != null && 'pl-5')}
							>
								<NewRow
									label={`New page in ${label}`}
									onCreate={(title) => onCreateIn(item.group, title, item.sub ?? null)}
								/>
							</div>
						);
					}
					const row = rowAt(page, item.index);
					return row == null ? (
						<div
							key={`row:${item.index}`}
							ref={measureElement}
							data-index={line.index}
							className="h-(--row-h)"
						/>
					) : (
						<ListRow
							key={row.path}
							line={line.index}
							measureRef={measureElement}
							folder={folder}
							row={row}
							columns={shown}
							onOpen={onOpenRow}
							onSetValue={onSetValue}
						/>
					);
				})}
			</div>
		</div>
	);
};

interface TListViewProps {
	folder: string;
	/** The fetched rows, those around the part in view */
	page: RowPage;
	/** Every line the list shows, see `rowItems` */
	items: TRowItem[];
	/** Adds a row named `title` in `group`, and in its sub-group `sub`, from its "New page" */
	onCreateIn: (group: RowGroup, title: string, sub: RowGroup | null) => Promise<void>;
	columns: TProperty[];
	groupProperty: TProperty | undefined;
	groupName: string;
	subGroupProperty: TProperty | undefined;
	subGroupName: string;
	onShowRows: (start: number, end: number) => void;
	onToggleGroup: (key: string) => void;
	/** Opens a row as its view says, see `useOpenRow` */
	onOpenRow: (path: string, event?: Pick<MouseEvent, 'metaKey' | 'shiftKey'>) => void;
	onSetValue: (row: Row, name: string, value: unknown) => void;
}

// Heights before a line is measured
const ROW_HEIGHT = 32;
const GROUP_HEIGHT = 40;

const ListRow: React.FC<TListRowProps> = React.memo((props) => {
	const { line, measureRef, folder, row, columns, onOpen, onSetValue } = props;
	const workspace = useWorkspace();
	return (
		<div
			ref={measureRef}
			data-index={line}
			data-row-path={row.path}
			// Not a button: url properties inside have their own open button
			role="link"
			tabIndex={0}
			aria-label={workspace.tree.pageTitle(row.path)}
			onClick={(e) => onOpen(row.path, e)}
			onKeyDown={(e) => {
				if (e.key === 'Enter') {
					onOpen(row.path);
				}
			}}
			// size: a list layout's row at the page's 32, `--row-h`, drawn by hand rather than as the library's `Row`, whose inset and radius are a menu's
			className="hover:bg-fill-hover flex h-(--h-row-lg) shrink-0 items-center gap-2 rounded px-2 text-left transition-colors duration-100"
		>
			{/* The row's own icon, or the page glyph without one, as in Notion's lists */}
			<PageIcon path={row.path} className="shrink-0" />
			<span className="text-base-content label-fade flex-1 font-medium">
				<ShownTitle path={row.path} />
			</span>
			<RowProperties
				folder={folder}
				row={row}
				columns={columns}
				onSetValue={onSetValue}
				className="max-w-[60%] justify-end"
			/>
		</div>
	);
});

interface TListRowProps {
	/** The row's place among the list's lines, which the virtualizer measures it by */
	line: number;
	measureRef: (element: HTMLDivElement | null) => void;
	folder: string;
	row: Row;
	columns: TProperty[];
	onOpen: (path: string, event?: Pick<MouseEvent, 'metaKey' | 'shiftKey'>) => void;
	onSetValue: (row: Row, name: string, value: unknown) => void;
}
