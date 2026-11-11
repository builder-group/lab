import React from 'react';
import { inputClass } from '@/components/ui';
import { SavedCombobox, type ComboboxGroup } from '@/components/SavedCombobox';
import { cn } from '@/lib';

export interface ScheduleColumn<Row> {
	key: string;
	header: string;
	width: number;
	render: (row: Row) => string;
	align?: 'right';
	sticky?: boolean;
	sortValue?: (row: Row) => string | number;
	/** A cell someone can type in. It commits once, on Enter or leaving it, so one edit is one undo step. */
	edit?: (row: Row) => { value: string; set: (text: string) => void; choices?: readonly string[]; suggestions?: readonly string[]; combo?: ScheduleCombo } | null;
	warn?: (row: Row) => string | null;
	hint?: (row: Row) => string | null;
	overridden?: (row: Row) => boolean;
	muted?: (row: Row) => boolean;
	link?: (row: Row) => (() => void) | null;
	/** A cell that opens its own small panel instead of a text box. */
	customEdit?: (row: Row, close: () => void) => React.ReactNode;
	canCustomEdit?: (row: Row) => boolean;
}

/** Floats over the table, which scrolls and would otherwise clip it. */
function CellPanel(props: { label: string; anchor: DOMRect; onClose: () => void; children: React.ReactNode }) {
	const { label, anchor, onClose, children } = props;
	const ref = React.useRef<HTMLDivElement>(null);
	const [top, setTop] = React.useState(anchor.bottom + 2);
	React.useLayoutEffect(() => {
		const height = ref.current?.offsetHeight ?? 0;
		if (anchor.bottom + height + 8 > window.innerHeight) setTop(Math.max(8, anchor.top - height - 2));
		ref.current?.querySelector('select')?.focus();
	}, [anchor]);
	React.useEffect(() => {
		const outside = (event: PointerEvent) => {
			if (!ref.current?.contains(event.target as Node)) onClose();
		};
		window.addEventListener('pointerdown', outside, true);
		return () => window.removeEventListener('pointerdown', outside, true);
	}, [onClose]);
	return (
		<div
			ref={ref}
			role="dialog"
			aria-label={label}
			style={{ top, left: Math.min(anchor.left, window.innerWidth - 300) }}
			className="bg-card border-border fixed z-50 w-72 space-y-3 rounded-md border p-3 text-xs shadow-lg"
			onClick={(event) => event.stopPropagation()}
			onKeyDown={(event) => {
				event.stopPropagation();
				if (event.key === 'Escape') onClose();
			}}
		>
			{children}
		</div>
	);
}

export interface ScheduleSelection {
	selected: Set<string>;
	onToggle: (key: string) => void;
	onToggleAll: (on: boolean) => void;
}

/** A cell edited from a list with your own saved values in it. */
export interface ScheduleCombo {
	groups: ComboboxGroup[];
	onSave?: (value: string) => void;
	onForget?: (value: string) => void;
}

function EditCell(props: {
	value: string;
	choices?: readonly string[] | undefined;
	suggestions?: readonly string[] | undefined;
	label: string;
	onCommit: (text: string) => void;
	onClose: (move?: 1 | -1) => void;
}) {
	const { value, choices, suggestions, label, onCommit, onClose } = props;
	const [draft, setDraft] = React.useState(value);
	const doneRef = React.useRef(false);
	const listId = React.useId();

	const finish = (commit: boolean, move?: 1 | -1) => {
		if (doneRef.current) return;
		doneRef.current = true;
		if (commit && draft !== value) onCommit(draft);
		onClose(move);
	};

	const onKeyDown = (event: React.KeyboardEvent) => {
		event.stopPropagation();
		if (event.key === 'Enter') {
			event.preventDefault();
			finish(true);
		} else if (event.key === 'Escape') {
			event.preventDefault();
			finish(false);
		} else if (event.key === 'Tab') {
			event.preventDefault();
			finish(true, event.shiftKey ? -1 : 1);
		}
	};

	if (choices) {
		return (
			<select
				autoFocus
				aria-label={label}
				className={cn(inputClass, 'h-7 px-1 text-xs')}
				value={draft}
				onChange={(event) => setDraft(event.target.value)}
				onBlur={() => finish(true)}
				onKeyDown={onKeyDown}
			>
				<option value="">Not set</option>
				{draft && !choices.includes(draft) ? <option value={draft}>{draft}</option> : null}
				{choices.map((choice) => (
					<option key={choice} value={choice}>
						{choice}
					</option>
				))}
			</select>
		);
	}
	return (
		<>
			<input
				autoFocus
				aria-label={label}
				className={cn(inputClass, 'h-7 px-1 text-xs')}
				value={draft}
				list={suggestions ? listId : undefined}
				onFocus={(event) => event.target.select()}
				onChange={(event) => setDraft(event.target.value)}
				onBlur={() => finish(true)}
				onKeyDown={onKeyDown}
			/>
			{suggestions ? (
				<datalist id={listId}>
					{suggestions.map((suggestion) => (
						<option key={suggestion} value={suggestion} />
					))}
				</datalist>
			) : null}
		</>
	);
}

/** A spreadsheet-like table: click a cell to change it, click a heading to sort. */
export function ScheduleTable<Row extends { key: string }>(props: {
	label: string;
	rows: Row[];
	columns: ScheduleColumn<Row>[];
	selectedKey: string | null;
	onRowClick?: (row: Row) => void;
	selection?: ScheduleSelection;
	isDimmed?: (row: Row) => boolean;
	emptyTitle: string;
	emptyHint: string;
}) {
	const { label, rows, columns, selectedKey, onRowClick, selection, isDimmed, emptyTitle, emptyHint } = props;
	const [sort, setSort] = React.useState<{ key: string; descending: boolean } | null>(null);
	const [editing, setEditing] = React.useState<{ rowKey: string; columnKey: string } | null>(null);
	const [panel, setPanel] = React.useState<{ rowKey: string; columnKey: string; anchor: DOMRect } | null>(null);
	const closePanel = React.useCallback(() => setPanel(null), []);
	const selectedRef = React.useRef<HTMLTableRowElement>(null);

	const sorted = React.useMemo(() => {
		const column = sort && columns.find((candidate) => candidate.key === sort.key);
		if (!column?.sortValue) return rows;
		const read = column.sortValue;
		return [...rows].sort((a, b) => {
			const first = read(a);
			const second = read(b);
			const order = typeof first === 'number' && typeof second === 'number' ? first - second : String(first).localeCompare(String(second), undefined, { numeric: true });
			return sort?.descending ? -order : order;
		});
	}, [rows, columns, sort]);

	React.useEffect(() => {
		selectedRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
	}, [selectedKey]);

	const moveEdit = (rowKey: string, columnKey: string, direction: 1 | -1) => {
		const editable = columns.filter((column) => column.edit);
		const rowIndex = sorted.findIndex((row) => row.key === rowKey);
		let row = rowIndex;
		let at = editable.findIndex((column) => column.key === columnKey) + direction;
		while (row >= 0 && row < sorted.length) {
			while (at >= 0 && at < editable.length) {
				const column = editable[at] as ScheduleColumn<Row>;
				if (column.edit?.(sorted[row] as Row)) {
					setEditing({ rowKey: (sorted[row] as Row).key, columnKey: column.key });
					return;
				}
				at += direction;
			}
			row += direction;
			at = direction > 0 ? 0 : editable.length - 1;
		}
		setEditing(null);
	};

	if (rows.length === 0) {
		return (
			<div className="text-muted-foreground flex flex-1 flex-col items-center justify-center p-8 text-center text-sm">
				<p className="text-foreground font-medium">{emptyTitle}</p>
				<p>{emptyHint}</p>
			</div>
		);
	}

	const isAllSelected = !!selection && rows.every((row) => selection.selected.has(row.key));
	return (
		<div className="min-h-0 flex-1 overflow-auto">
			<table aria-label={label} className="w-max min-w-full border-separate border-spacing-0 text-xs">
				<thead className="bg-card sticky top-0 z-20">
					<tr>
						{selection ? (
							<th className="bg-card border-border sticky left-0 z-30 w-8 border-b px-2 py-1.5 text-left">
								<input type="checkbox" aria-label="Select every line shown" checked={isAllSelected} onChange={(event) => selection.onToggleAll(event.target.checked)} />
							</th>
						) : null}
						{columns.map((column) => {
							const isSorted = sort?.key === column.key;
							return (
								<th
									key={column.key}
									aria-sort={isSorted ? (sort?.descending ? 'descending' : 'ascending') : undefined}
									style={{ minWidth: column.width, width: column.width }}
									className={cn('bg-card border-border text-muted-foreground border-b px-2 py-1.5 text-left font-medium', column.sticky && 'sticky left-0 z-30', column.align === 'right' && 'text-right')}
								>
									{column.sortValue ? (
										<button
											type="button"
											className="hover:text-foreground"
											onClick={() => setSort((current) => (current?.key === column.key ? { key: column.key, descending: !current.descending } : { key: column.key, descending: false }))}
										>
											{column.header}
											{isSorted ? (sort?.descending ? ' ↓' : ' ↑') : ''}
										</button>
									) : (
										column.header
									)}
								</th>
							);
						})}
					</tr>
				</thead>
				<tbody>
					{sorted.map((row) => {
						const isSelected = row.key === selectedKey;
						return (
							<tr
								key={row.key}
								ref={isSelected ? selectedRef : undefined}
								aria-selected={isSelected}
								onClick={() => onRowClick?.(row)}
								className={cn('group', isDimmed?.(row) && 'opacity-50')}
							>
								{selection ? (
									<td className={cn('border-border bg-card sticky left-0 z-10 border-b px-2 py-1', isSelected && 'bg-secondary')} onClick={(event) => event.stopPropagation()}>
										<input type="checkbox" aria-label={`Select ${row.key}`} checked={selection.selected.has(row.key)} onChange={() => selection.onToggle(row.key)} />
									</td>
								) : null}
								{columns.map((column) => {
									const isEditing = editing?.rowKey === row.key && editing.columnKey === column.key;
									const edit = column.edit?.(row) ?? null;
									const opensPanel = !!column.customEdit && (column.canCustomEdit?.(row) ?? true);
									const isPanelOpen = panel?.rowKey === row.key && panel.columnKey === column.key;
									const warning = column.warn?.(row) ?? null;
									const link = column.link?.(row) ?? null;
									const text = column.render(row);
									const hint = warning ?? column.hint?.(row) ?? undefined;
									return (
										<td
											key={column.key}
											title={hint}
											data-column={column.key}
											className={cn(
												'border-border group-hover:bg-muted bg-card border-b px-2 py-1 align-middle',
												isSelected && 'bg-secondary group-hover:bg-secondary',
												column.sticky && 'sticky left-0 z-10',
												column.align === 'right' && 'text-right',
												(edit || opensPanel) && !isEditing && 'hover:ring-primary cursor-text hover:ring-1 hover:ring-inset',
												warning && 'text-destructive',
												column.muted?.(row) && 'text-muted-foreground italic',
												column.overridden?.(row) && 'text-primary font-medium'
											)}
											onClick={(event) => {
												if (opensPanel) {
													event.stopPropagation();
													onRowClick?.(row);
													setPanel({ rowKey: row.key, columnKey: column.key, anchor: event.currentTarget.getBoundingClientRect() });
													return;
												}
												if (!edit) return;
												event.stopPropagation();
												onRowClick?.(row);
												setEditing({ rowKey: row.key, columnKey: column.key });
											}}
										>
											{isEditing && edit?.combo ? (
												<SavedCombobox startOpen value={edit.value} label={column.header} groups={edit.combo.groups} clearLabel="Not set" onPick={(text) => { if (text !== edit.value) edit.set(text); }} {...(edit.combo.onSave ? { onSave: edit.combo.onSave } : {})} {...(edit.combo.onForget ? { onForget: edit.combo.onForget } : {})} onClose={() => setEditing(null)} />
											) : isEditing && edit ? (
												<EditCell
													value={edit.value}
													choices={edit.choices}
													suggestions={edit.suggestions}
													label={`${column.header} for ${row.key}`}
													onCommit={edit.set}
													onClose={(move) => {
														if (move) moveEdit(row.key, column.key, move);
														else setEditing(null);
													}}
												/>
											) : link ? (
												<button
													type="button"
													className="text-primary text-left hover:underline"
													onClick={(event) => {
														event.stopPropagation();
														link();
													}}
												>
													{text}
												</button>
											) : (
												text
											)}
											{isPanelOpen && panel && column.customEdit ? (
												<CellPanel label={column.header} anchor={panel.anchor} onClose={closePanel}>
													{column.customEdit(row, closePanel)}
												</CellPanel>
											) : null}
										</td>
									);
								})}
							</tr>
						);
					})}
				</tbody>
			</table>
		</div>
	);
}
