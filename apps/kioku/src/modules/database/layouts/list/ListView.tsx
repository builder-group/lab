import { useEventCallback } from 'feature-react/state';
import React from 'react';
import { ContentRow, IconButton } from '@/components';
import type { Row, RowGroup, RowPage } from '@/environment';
import { cn } from '@/lib';
import {
	opensPage,
	PageIcon,
	useWorkspace,
	type TOpenMode,
	type TOpenPress,
	type TTypedTitle
} from '../../../workspace';
import { isManyValued, type TProperty } from '../../database';
import { NewRow } from '../../rows/FootRow';
import { GroupHeader } from '../../rows/GroupHeader';
import { SELECTED_CARD, useCardPick } from '../../rows/row-selection';
import { groupKeyAt, rowAt, type TRowItem } from '../../rows/row-window';
import { groupLabel } from '../../rows/rows';
import { useShownRows, useVirtualRows } from '../../rows/use-virtual-rows';
import { CardTools } from '../parts/CardTools';
import { NameEditor } from '../parts/NameEditor';
import { ROW_TEXT } from '../parts/row-text';
import { RowName } from '../parts/RowName';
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
		onRename,
		openAs,
		newRow,
		onAddRow,
		onFocusRow
	} = props;
	const { paths } = useWorkspace();
	// A row in several groups shows on a line in each
	const isRepeated = isManyValued(groupProperty?.type) || isManyValued(subGroupProperty?.type);
	const lineKey = (row: Row, index: number): string => {
		const key = paths.pageKey(row.path);
		return isRepeated ? `${key}/${groupKeyAt(page.groups, index) ?? ''}` : key;
	};
	const boxRef = React.useRef<HTMLDivElement>(null);
	const virtual = useVirtualRows(boxRef, items.length, (i) =>
		items[i]?.kind === 'group' ? GROUP_HEIGHT : ROW_HEIGHT
	);
	useShownRows(virtual.items, items, onShowRows);
	const { measureElement } = virtual.virtualizer;
	// The new row whose name is typed already, see `newRow`
	const [named, setNamed] = React.useState<string | null>(null);
	const onNamed = useEventCallback(() => setNamed(newRow));
	const naming = newRow != null && newRow !== named ? paths.latestPath(newRow) : null;
	const rowFocus = useRowFocus(onFocusRow);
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
									onAdd={() => onAddRow(item.group, item.sub)}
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
							key={lineKey(row, item.index)}
							line={line.index}
							measureRef={measureElement}
							folder={folder}
							row={row}
							columns={shown}
							isNew={naming != null && naming === paths.latestPath(row.path)}
							openAs={openAs}
							onNamed={onNamed}
							onRename={onRename}
							onFocus={rowFocus.onFocus}
							onBlur={rowFocus.onBlur}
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
	/** Adds a row in `group`, and in its sub-group `sub`, from its "New page", see `TLayoutProps.onAddRow` */
	onAddRow: (group: RowGroup, sub?: RowGroup) => void;
	/** The row just added, whose name is typed in its place, see `TLayoutProps.newRow` */
	newRow: string | null;
	/** Tells which row has the focus, see `TLayoutProps.onFocusRow` */
	onFocusRow: (path: string | null) => void;
	columns: TProperty[];
	groupProperty: TProperty | undefined;
	groupName: string;
	subGroupProperty: TProperty | undefined;
	subGroupName: string;
	onShowRows: (start: number, end: number) => void;
	onToggleGroup: (key: string) => void;
	/** Opens a row as its view says, see `useOpenRow` */
	onOpenRow: (path: string, press?: TOpenPress) => void;
	/** Where the view opens its rows, whose icon a new row's Open shows */
	openAs: TOpenMode;
	onRename: (row: Row, title: TTypedTitle) => void;
	onSetValue: (row: Row, name: string, value: unknown) => void;
}

/**
 * Tells which row has the focus, as `onFocusRow` takes it. A value's popup takes it from its row, which React passes
 * up to the row again, so only a row still without it a frame later is left.
 */
function useRowFocus(onFocusRow: (path: string | null) => void): {
	onFocus: (path: string) => void;
	onBlur: () => void;
} {
	const leavingRef = React.useRef(0);
	return React.useMemo(
		() => ({
			onFocus: (path) => {
				cancelAnimationFrame(leavingRef.current);
				onFocusRow(path);
			},
			onBlur: () => {
				cancelAnimationFrame(leavingRef.current);
				leavingRef.current = requestAnimationFrame(() => onFocusRow(null));
			}
		}),
		[onFocusRow]
	);
}

// Heights before a line is measured
const ROW_HEIGHT = 32;
const GROUP_HEIGHT = 40;

/**
 * A row, which a click or Enter opens. One just added takes its name in its place first, as Notion's list does, with
 * a button beside it that opens it, and so does one whose pencil is pressed.
 */
const ListRow: React.FC<TListRowProps> = React.memo((props) => {
	const {
		line,
		measureRef,
		folder,
		row,
		columns,
		isNew,
		openAs,
		onNamed,
		onRename,
		onFocus,
		onBlur,
		onOpen,
		onSetValue
	} = props;
	const workspace = useWorkspace();
	const [isRenaming, setIsRenaming] = React.useState(false);
	const isNaming = isNew || isRenaming;
	const pick = useCardPick(row.path);
	const rowRef = React.useRef<HTMLDivElement>(null);
	const ref = React.useCallback(
		(element: HTMLDivElement | null) => {
			rowRef.current = element;
			measureRef(element);
		},
		[measureRef]
	);
	return (
		<ContentRow
			ref={ref}
			data-index={line}
			data-row-path={row.path}
			// Not a button: url properties inside have their own open button
			role={isNaming ? 'listitem' : 'link'}
			tabIndex={0}
			aria-label={workspace.tree.pageTitle(row.path)}
			data-selected={pick.isSelected ? '' : undefined}
			onClick={(e) => isNaming || pick.onPick(e) || onOpen(row.path, e)}
			onAuxClick={(e) => isNaming || e.button !== 1 || onOpen(row.path, e)}
			onKeyDown={(e) => {
				if (e.key === 'Enter' && e.target === e.currentTarget) {
					onOpen(row.path);
				}
			}}
			onFocus={() => onFocus(row.path)}
			onBlur={onBlur}
			className={cn('group/card', pick.isSelected && SELECTED_CARD)}
		>
			{/* The row's own icon, or the page glyph without one, as in Notion's lists */}
			<PageIcon path={row.path} className="shrink-0" />
			{isNaming ? (
				<>
					<NameEditor
						row={row}
						placeholder="Type a name…"
						onLeave={(by) => {
							if (by === 'key') {
								rowRef.current?.focus({ preventScroll: true });
							}
							setIsRenaming(false);
							if (isNew) {
								onNamed();
							}
						}}
						onRename={(title) => onRename(row, title)}
						className="flex-1"
					/>
					<IconButton
						label={`Open in ${openAs.label.toLowerCase()}`}
						// The name keeps the caret until it opens, which takes it
						onMouseDown={(e) => e.preventDefault()}
						{...opensPage(
							(_target, e) => onOpen(row.path, e),
							() => workspace.readAhead(row.path)
						)}
					>
						<openAs.icon />
					</IconButton>
				</>
			) : (
				<span className="flex min-w-0 flex-1 items-center">
					<span className="text-base-content label-fade font-medium">
						<RowName path={row.path} />
					</span>
					<CardTools place="line" onRename={() => setIsRenaming(true)} />
				</span>
			)}
			<RowProperties
				folder={folder}
				row={row}
				columns={columns}
				onSetValue={onSetValue}
				className="max-w-[60%] justify-end"
			/>
		</ContentRow>
	);
});

interface TListRowProps {
	/** The row's place among the list's lines, which the virtualizer measures it by */
	line: number;
	measureRef: (element: HTMLDivElement | null) => void;
	folder: string;
	row: Row;
	columns: TProperty[];
	/** Whether it was just added, so it takes its name in its place */
	isNew: boolean;
	/** Where Open opens the row, whose icon it shows */
	openAs: TOpenMode;
	/** Its name is typed, or left as it is */
	onNamed: () => void;
	onRename: (row: Row, title: TTypedTitle) => void;
	/** The row, or something in it, has the focus, and it left it */
	onFocus: (path: string) => void;
	onBlur: () => void;
	onOpen: (path: string, press?: TOpenPress) => void;
	onSetValue: (row: Row, name: string, value: unknown) => void;
}
