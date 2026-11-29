import {
	ArrowDown,
	ArrowLeft,
	ArrowRight,
	ArrowUp,
	GripHorizontal,
	GripVertical,
	Plus,
	TextAlignCenter,
	TextAlignEnd,
	TextAlignStart,
	Trash2
} from 'lucide-react';
import React from 'react';
import {
	Menu,
	MenuContent,
	MenuItem,
	MenuRadioGroup,
	MenuRadioItem,
	MenuSeparator,
	MenuTrigger
} from '@/components';
import type { TPortalContext } from '../../../blocks';

/**
 * A table's hover handles, as Notion's simple table and the Milkdown editor's have them: a grip above the hovered
 * column and left of the hovered row, each opening its menu, and `+` bars below the table and right of it that add
 * a row and a column. The table view owns the operations; these only point at a row or column.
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
						onOpenChange={(isOpen) => setOpenMenu(isOpen ? 'column' : null)}
					>
						<MenuTrigger
							className="kk-table-grip"
							data-axis="column"
							aria-label="Column actions"
							style={{ left: shown.x, top: shown.top }}
						>
							<GripHorizontal size={14} />
						</MenuTrigger>
						<MenuContent aria-label="Column actions">
							<MenuItem onClick={() => run({ type: 'addColumn', at: shown.column })}>
								<ArrowLeft size={14} />
								Insert left
							</MenuItem>
							<MenuItem onClick={() => run({ type: 'addColumn', at: shown.column + 1 })}>
								<ArrowRight size={14} />
								Insert right
							</MenuItem>
							<MenuSeparator />
							<MenuRadioGroup
								value={align[shown.column] ?? 'none'}
								onValueChange={(value: string) =>
									run({ type: 'align', column: shown.column, value })
								}
							>
								<MenuRadioItem value="left">
									<TextAlignStart size={14} />
									Align left
								</MenuRadioItem>
								<MenuRadioItem value="center">
									<TextAlignCenter size={14} />
									Align center
								</MenuRadioItem>
								<MenuRadioItem value="right">
									<TextAlignEnd size={14} />
									Align right
								</MenuRadioItem>
							</MenuRadioGroup>
							<MenuSeparator />
							<MenuItem
								intent="danger"
								onClick={() => run({ type: 'removeColumn', at: shown.column })}
							>
								<Trash2 size={14} />
								Delete column
							</MenuItem>
						</MenuContent>
					</Menu>
					<Menu
						open={openMenu === 'row'}
						onOpenChange={(isOpen) => setOpenMenu(isOpen ? 'row' : null)}
					>
						<MenuTrigger
							className="kk-table-grip"
							data-axis="row"
							aria-label="Row actions"
							style={{ top: shown.y }}
						>
							<GripVertical size={14} />
						</MenuTrigger>
						<MenuContent aria-label="Row actions">
							<MenuItem onClick={() => run({ type: 'addRow', at: shown.row })}>
								<ArrowUp size={14} />
								Insert above
							</MenuItem>
							<MenuItem onClick={() => run({ type: 'addRow', at: shown.row + 1 })}>
								<ArrowDown size={14} />
								Insert below
							</MenuItem>
							<MenuSeparator />
							<MenuItem intent="danger" onClick={() => run({ type: 'removeRow', at: shown.row })}>
								<Trash2 size={14} />
								Delete row
							</MenuItem>
						</MenuContent>
					</Menu>
				</>
			) : null}
			<button
				type="button"
				className="kk-table-add"
				data-axis="row"
				aria-label="Add a row"
				onMouseDown={(event) => event.preventDefault()}
				onClick={() => run({ type: 'addRow', at: Number.POSITIVE_INFINITY })}
			>
				<Plus size={14} />
			</button>
			<button
				type="button"
				className="kk-table-add"
				data-axis="column"
				aria-label="Add a column"
				onMouseDown={(event) => event.preventDefault()}
				onClick={() => run({ type: 'addColumn', at: Number.POSITIVE_INFINITY })}
			>
				<Plus size={14} />
			</button>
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
	| { type: 'addRow' | 'removeRow' | 'addColumn' | 'removeColumn'; at: number }
	| { type: 'align'; column: number; value: string };

interface THover {
	row: number;
	column: number;
	/** The hovered column's centre and row's middle, and the table's top, relative to the frame */
	x: number;
	y: number;
	top: number;
}
