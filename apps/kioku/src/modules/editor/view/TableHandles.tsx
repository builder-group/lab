import React from 'react';
import {
	ArrowDownIcon,
	ArrowLeftIcon,
	ArrowRightIcon,
	ArrowUpIcon,
	Button,
	CircleXIcon,
	CopyIcon,
	GripHorizontalIcon,
	GripVerticalIcon,
	Menu,
	MenuContent,
	MenuItem,
	MenuRadioGroup,
	MenuRadioItem,
	MenuSeparator,
	MenuTrigger,
	PlusIcon,
	TextAlignCenterIcon,
	TextAlignEndIcon,
	TextAlignStartIcon,
	Trash2Icon
} from '@/components';
import type { TPortalContext } from './BlockPortals';

/**
 * A table's hover handles, as Notion's simple table has them: a grip on the table's top line over the hovered column
 * and on its left line beside the hovered row, a dash until the pointer is on it, each opening its menu, Notion's
 * Insert, Duplicate, Clear contents and Delete, with Align for a column, and `+` bars right against the table's right
 * edge and under it that add a column and a row. Notion's Color is left out, as a Markdown table has no place for a
 * row's or a column's color. The table view owns the operations; these only point at a row or column.
 */
export const TableHandles: React.FC<TTableHandlesProps> = (props) => {
	const { frame, align, act, readOnly } = props;
	const [hover, setHover] = React.useState<THover | null>(null);
	const [openMenu, setOpenMenu] = React.useState<'row' | 'column' | null>(null);

	React.useEffect(() => {
		const onMove = (event: PointerEvent): void => {
			const cell = (event.target as HTMLElement | null)?.closest('td');
			if (cell == null || !frame.contains(cell)) {
				return;
			}
			const row = cell.parentElement as HTMLTableRowElement | null;
			if (row == null) {
				return;
			}
			const box = frame.getBoundingClientRect();
			const cellBox = cell.getBoundingClientRect();
			const rowBox = row.getBoundingClientRect();
			const next: THover = {
				row: row.sectionRowIndex,
				column: cell.cellIndex,
				x: cellBox.left - box.left + cellBox.width / 2,
				y: rowBox.top - box.top + rowBox.height / 2,
				top: (row.parentElement?.getBoundingClientRect().top ?? box.top) - box.top
			};
			setHover((last) =>
				last?.row === next.row &&
				last.column === next.column &&
				last.x === next.x &&
				last.y === next.y
					? last
					: next
			);
		};
		frame.addEventListener('pointermove', onMove);
		return () => frame.removeEventListener('pointermove', onMove);
	}, [frame]);

	if (readOnly) {
		return null;
	}
	const run = (command: TTableCommand): void => {
		setOpenMenu(null);
		act(command);
	};
	const shown = hover;
	return (
		<>
			{shown != null ? (
				<>
					<Menu
						open={openMenu === 'column'}
						opener="trigger"
						onOpenChange={(isOpen) => setOpenMenu(isOpen ? 'column' : null)}
					>
						<MenuTrigger
							className="kk-table-grip"
							data-axis="column"
							aria-label="Column actions"
							style={{ left: shown.x, top: shown.top }}
						>
							<GripHorizontalIcon size={14} />
						</MenuTrigger>
						<MenuContent aria-label="Column actions">
							<MenuItem onClick={() => run({ type: 'addColumn', at: shown.column })}>
								<ArrowLeftIcon size={14} />
								Insert left
							</MenuItem>
							<MenuItem onClick={() => run({ type: 'addColumn', at: shown.column + 1 })}>
								<ArrowRightIcon size={14} />
								Insert right
							</MenuItem>
							<MenuItem onClick={() => run({ type: 'duplicateColumn', at: shown.column })}>
								<CopyIcon size={14} />
								Duplicate
							</MenuItem>
							<MenuItem onClick={() => run({ type: 'clearColumn', at: shown.column })}>
								<CircleXIcon size={14} />
								Clear contents
							</MenuItem>
							<MenuSeparator />
							<MenuRadioGroup
								value={align[shown.column] ?? 'none'}
								onValueChange={(value: string) =>
									run({ type: 'align', column: shown.column, value })
								}
							>
								<MenuRadioItem value="left">
									<TextAlignStartIcon size={14} />
									Align left
								</MenuRadioItem>
								<MenuRadioItem value="center">
									<TextAlignCenterIcon size={14} />
									Align center
								</MenuRadioItem>
								<MenuRadioItem value="right">
									<TextAlignEndIcon size={14} />
									Align right
								</MenuRadioItem>
							</MenuRadioGroup>
							<MenuSeparator />
							<MenuItem
								intent="error"
								onClick={() => run({ type: 'removeColumn', at: shown.column })}
							>
								<Trash2Icon size={14} />
								Delete
							</MenuItem>
						</MenuContent>
					</Menu>
					<Menu
						open={openMenu === 'row'}
						opener="trigger"
						onOpenChange={(isOpen) => setOpenMenu(isOpen ? 'row' : null)}
					>
						<MenuTrigger
							className="kk-table-grip"
							data-axis="row"
							aria-label="Row actions"
							style={{ top: shown.y }}
						>
							<GripVerticalIcon size={14} />
						</MenuTrigger>
						<MenuContent aria-label="Row actions">
							<MenuItem onClick={() => run({ type: 'addRow', at: shown.row })}>
								<ArrowUpIcon size={14} />
								Insert above
							</MenuItem>
							<MenuItem onClick={() => run({ type: 'addRow', at: shown.row + 1 })}>
								<ArrowDownIcon size={14} />
								Insert below
							</MenuItem>
							<MenuItem onClick={() => run({ type: 'duplicateRow', at: shown.row })}>
								<CopyIcon size={14} />
								Duplicate
							</MenuItem>
							<MenuItem onClick={() => run({ type: 'clearRow', at: shown.row })}>
								<CircleXIcon size={14} />
								Clear contents
							</MenuItem>
							<MenuSeparator />
							<MenuItem intent="error" onClick={() => run({ type: 'removeRow', at: shown.row })}>
								<Trash2Icon size={14} />
								Delete
							</MenuItem>
						</MenuContent>
					</Menu>
				</>
			) : null}
			{/* table.css places and draws the two bars, the row's as wide as the table */}
			<Button
				variant="bare"
				size="auto"
				className="kk-table-add w-auto border-0"
				data-axis="row"
				aria-label="Add a row"
				onMouseDown={(event) => event.preventDefault()}
				onClick={() => run({ type: 'addRow', at: Number.POSITIVE_INFINITY })}
			>
				<PlusIcon size={14} />
			</Button>
			<Button
				variant="bare"
				size="auto"
				className="kk-table-add w-auto border-0"
				data-axis="column"
				aria-label="Add a column"
				onMouseDown={(event) => event.preventDefault()}
				onClick={() => run({ type: 'addColumn', at: Number.POSITIVE_INFINITY })}
			>
				<PlusIcon size={14} />
			</Button>
		</>
	);
};

export interface TTableHandlesProps extends TPortalContext {
	/** The element around the table, which hover is tracked on and the handles are placed in */
	frame: HTMLElement;
	align: readonly string[];
	act: (command: TTableCommand) => void;
}

/** What a handle asks of its table; `at` past the end adds after the last row or column */
export type TTableCommand =
	| {
			type:
				| 'addRow'
				| 'duplicateRow'
				| 'clearRow'
				| 'removeRow'
				| 'addColumn'
				| 'duplicateColumn'
				| 'clearColumn'
				| 'removeColumn';
			at: number;
	  }
	| { type: 'align'; column: number; value: string };

interface THover {
	row: number;
	column: number;
	/** The hovered column's center and row's middle, and the table's top, relative to the frame */
	x: number;
	y: number;
	top: number;
}
