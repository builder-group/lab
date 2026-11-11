import React from 'react';
import { Button, CommitInput, inputClass } from '@/components/ui';
import { type AlignEdge } from './actions';
import { archCutout, fitProblem, outlineOf, shapeCorners } from './geometry';
import { boardBox, BOARD_PRESETS, itemBox, MIN_BOARD_MM } from './sheet';
import { partSize, STAND_IN_SIZE } from './parts';
import type { Board, BoardItem, BoardShape, BoardSheet, OutlinePoint, TrunkingRun, UnitSystem } from './types';
import { formatSize, lengthValue, parseLength, unitLabel } from './units';

/** Plywood is sold by the sheet, so its usual cuts are presets alongside the four named sizes. */
export const ALL_PRESETS: { id: string; label: string; widthMm: number; heightMm: number }[] = [
	...Object.entries(BOARD_PRESETS).map(([id, preset]) => ({ id, label: preset.label, widthMm: preset.widthMm, heightMm: preset.heightMm })),
	{ id: 'eighth', label: 'Eighth sheet (610×610mm)', widthMm: 610, heightMm: 610 },
	{ id: 'quarter', label: 'Quarter sheet (1220×610mm)', widthMm: 1220, heightMm: 610 },
	{ id: 'half', label: 'Half sheet (1220×1220mm)', widthMm: 1220, heightMm: 1220 },
	{ id: 'sheet', label: 'Full plywood sheet (2440×1220mm)', widthMm: 2440, heightMm: 1220 }
];

/** Standard widths, at common trunking sizes. */
export const TRUNKING_WIDTHS = [25, 40, 60, 80];

const SHAPE_OPTIONS: { value: BoardShape; label: string }[] = [
	{ value: 'rectangle', label: 'Plain rectangle' },
	{ value: 'wheel-arch-left', label: 'Wheel arch on the left' },
	{ value: 'wheel-arch-center', label: 'Wheel arch in the middle' },
	{ value: 'wheel-arch-right', label: 'Wheel arch on the right' },
	{ value: 'custom', label: 'Your own outline — drag its corners' }
];

const ALIGN_LABELS: { edge: AlignEdge; mark: string; label: string }[] = [
	{ edge: 'left', mark: '⇤', label: 'left' },
	{ edge: 'centre', mark: '↔', label: 'centre' },
	{ edge: 'right', mark: '⇥', label: 'right' },
	{ edge: 'top', mark: '⤒', label: 'top' },
	{ edge: 'middle', mark: '↕', label: 'middle' },
	{ edge: 'bottom', mark: '⤓', label: 'bottom' }
];

function Row(props: { label: string; children: React.ReactNode }) {
	return (
		<div className="flex items-center gap-2">
			<span className="text-muted-foreground w-16 shrink-0 text-xs">{props.label}</span>
			<div className="flex min-w-0 flex-1 items-center gap-1">{props.children}</div>
		</div>
	);
}

function Length(props: { label: string; prefix: string; mm: number; units: UnitSystem; onChange: (mm: number) => void; min?: number }) {
	const { label, prefix, mm, units, onChange, min } = props;
	return (
		<label className="flex min-w-0 flex-1 items-center gap-1" title={label}>
			<span className="text-muted-foreground text-xs">{prefix}</span>
			<CommitInput
				aria-label={label}
				value={lengthValue(mm, units)}
				onCommit={(text) => {
					const parsed = parseLength(text, units);
					if (parsed !== null && parsed >= (min ?? Number.NEGATIVE_INFINITY)) onChange(Math.round(parsed * 10) / 10);
				}}
			/>
		</label>
	);
}

function Warn(props: { children: React.ReactNode }) {
	return <p className="text-warning border-warning rounded border-l-2 pl-2 text-xs">{props.children}</p>;
}

export interface InspectorActions {
	updateItems: (ids: string[], patch: (item: BoardItem) => BoardItem) => void;
	turn: (ids: string[], clockwise: boolean) => void;
	align: (ids: string[], edge: AlignEdge, to: 'board' | 'each') => void;
	distribute: (ids: string[], axis: 'x' | 'y') => void;
	toTray: (ids: string[]) => void;
	lock: (ids: string[]) => void;
	moveToBoard: (ids: string[], boardId: string) => void;
	showInSchematic: (nodeId: string) => void;
	updateRun: (id: string, patch: Partial<TrunkingRun>) => void;
	deleteRun: (id: string) => void;
	updateBoard: (id: string, update: (board: Board) => Board) => void;
	rename: (id: string, name: string) => void;
	setShape: (id: string, shape: BoardShape) => void;
	setSize: (id: string, width: number, height: number) => void;
	fit: (id: string) => void;
	duplicate: (id: string) => void;
	remove: (id: string) => void;
	editCorners: (id: string | null) => void;
	updateCorner: (id: string, index: number, patch: Partial<OutlinePoint>) => void;
	removeCorner: (id: string, index: number) => void;
	roundAll: (id: string, radius: number) => void;
}

function PartInspector(props: { item: BoardItem; board: Board; boards: Board[]; units: UnitSystem; isOrphan: boolean; actions: InspectorActions; nodeModel?: string | undefined }) {
	const { item, board, boards, units, isOrphan, actions, nodeModel } = props;
	const problem = fitProblem(itemBox(item), board.shape, board.dimensions);
	const overlaps = board.items.some((other) => other.id !== item.id && other.xMm < item.xMm + item.widthMm && other.xMm + other.widthMm > item.xMm && other.yMm < item.yMm + item.heightMm && other.yMm + other.heightMm > item.yMm);
	const catalogue = partSize(item.componentId, nodeModel);
	const isTurned = item.rotation === 90 || item.rotation === 270;
	const resetWidth = catalogue ? (isTurned ? catalogue.heightMm : catalogue.widthMm) : null;
	const resetHeight = catalogue ? (isTurned ? catalogue.widthMm : catalogue.heightMm) : null;
	return (
		<>
			<h2 className="font-medium">{item.label}</h2>
			{isOrphan ? <Warn>No longer in your schematic. Return it to the tray, or undo the delete in the schematic.</Warn> : null}
			{problem === 'off-board' ? <Warn>Hangs off the edge of {board.name}.</Warn> : null}
			{problem === 'over-cutout' ? <Warn>Sits over the wheel-arch cut-out.</Warn> : null}
			{overlaps ? <Warn>Overlaps another part.</Warn> : null}
			{!catalogue && !item.customSize ? <Warn>No catalogue size for this part — {formatSize(STAND_IN_SIZE.widthMm, STAND_IN_SIZE.heightMm, units)} is a stand-in. Type its real size below.</Warn> : null}
			<Row label="Position">
				<Length label="Distance from the left edge" prefix="X" mm={item.xMm} units={units} onChange={(xMm) => actions.updateItems([item.id], (current) => ({ ...current, xMm }))} />
				<Length label="Distance from the top edge" prefix="Y" mm={item.yMm} units={units} onChange={(yMm) => actions.updateItems([item.id], (current) => ({ ...current, yMm }))} />
			</Row>
			<Row label="Size">
				<Length label="Width" prefix="W" mm={item.widthMm} min={1} units={units} onChange={(widthMm) => actions.updateItems([item.id], (current) => ({ ...current, widthMm, customSize: true }))} />
				<Length label="Height" prefix="H" mm={item.heightMm} min={1} units={units} onChange={(heightMm) => actions.updateItems([item.id], (current) => ({ ...current, heightMm, customSize: true }))} />
			</Row>
			{item.customSize && resetWidth !== null && resetHeight !== null ? (
				<Button
					variant="ghost"
					className="h-7 w-full text-xs"
					onClick={() =>
						actions.updateItems([item.id], ({ customSize: _customSize, ...current }) => ({ ...current, widthMm: resetWidth, heightMm: resetHeight }))
					}
				>
					Reset to {formatSize(resetWidth, resetHeight, units)}
				</Button>
			) : null}
			<Row label="Turn">
				<Button className="flex-1" title="Turn anticlockwise (Shift R)" aria-label="Turn anticlockwise" onClick={() => actions.turn([item.id], false)}>
					↺
				</Button>
				<Button className="flex-1" title="Turn clockwise (R)" aria-label="Turn clockwise" onClick={() => actions.turn([item.id], true)}>
					↻
				</Button>
				<span className="text-muted-foreground w-10 shrink-0 text-center text-xs">{item.rotation ?? 0}°</span>
			</Row>
			<AlignButtons ids={[item.id]} to="board" actions={actions} />
			<Row label="Board">
				<select aria-label="Move to board" className={inputClass} value={board.id} onChange={(event) => actions.moveToBoard([item.id], event.target.value)}>
					{boards.map((candidate) => (
						<option key={candidate.id} value={candidate.id}>
							{candidate.name}
						</option>
					))}
					<option value="new">New board…</option>
				</select>
			</Row>
			<div className="flex flex-wrap gap-2">
				<Button onClick={() => actions.toTray([item.id])}>Return to tray</Button>
				<Button title={item.locked ? 'Unlock (K)' : 'Lock in place (K)'} aria-pressed={!!item.locked} onClick={() => actions.lock([item.id])}>
					{item.locked ? 'Unlock' : 'Lock in place'}
				</Button>
			</div>
			{item.diagramNodeId && !isOrphan ? (
				<Button variant="ghost" className="w-full" onClick={() => actions.showInSchematic(item.diagramNodeId as string)}>
					Show in the schematic
				</Button>
			) : null}
			{isOrphan ? <p className="text-muted-foreground text-xs">Not in the schematic.</p> : null}
		</>
	);
}

function AlignButtons(props: { ids: string[]; to: 'board' | 'each'; actions: InspectorActions }) {
	const { ids, to, actions } = props;
	return (
		<Row label="Align">
			{ALIGN_LABELS.map(({ edge, mark, label }) => {
				const title = to === 'board' ? (edge === 'centre' || edge === 'middle' ? `${edge === 'centre' ? 'Centre' : 'Middle'} to the board` : `Align ${label} to the board`) : edge === 'centre' || edge === 'middle' ? `${edge === 'centre' ? 'Centre' : 'Middle'} to each other` : `Align ${label} to each other`;
				return (
					<Button key={edge} className="h-7 flex-1 px-0" title={title} aria-label={title} onClick={() => actions.align(ids, edge, to)}>
						{mark}
					</Button>
				);
			})}
		</Row>
	);
}

function MultiInspector(props: { items: BoardItem[]; boards: Board[]; actions: InspectorActions }) {
	const { items, boards, actions } = props;
	const ids = items.map((item) => item.id);
	const onBoards = boards.filter((board) => board.items.some((item) => ids.includes(item.id)));
	const canSpace = items.length >= 3;
	return (
		<>
			<h2 className="font-medium">{items.length} parts</h2>
			<p className="text-muted-foreground text-xs">{onBoards.length === 1 ? `On ${(onBoards[0] as Board).name}` : `On ${onBoards.length} boards`}</p>
			<AlignButtons ids={ids} to="each" actions={actions} />
			<Row label="Space out">
				<Button className="flex-1" disabled={!canSpace} title={canSpace ? 'Space evenly across' : 'Space evenly across — select three or more'} onClick={() => actions.distribute(ids, 'x')}>
					Across
				</Button>
				<Button className="flex-1" disabled={!canSpace} title={canSpace ? 'Space evenly down' : 'Space evenly down — select three or more'} onClick={() => actions.distribute(ids, 'y')}>
					Down
				</Button>
			</Row>
			<Row label="Turn">
				<Button className="flex-1" aria-label="Turn anticlockwise" onClick={() => actions.turn(ids, false)}>
					↺
				</Button>
				<Button className="flex-1" aria-label="Turn clockwise" onClick={() => actions.turn(ids, true)}>
					↻
				</Button>
			</Row>
			<div className="flex flex-wrap gap-2">
				<Button onClick={() => actions.toTray(ids)}>Return to tray</Button>
				<Button onClick={() => actions.lock(ids)}>Lock in place</Button>
			</div>
		</>
	);
}

function RunInspector(props: { run: TrunkingRun; units: UnitSystem; actions: InspectorActions }) {
	const { run, units, actions } = props;
	const isAcross = run.orientation === 'horizontal';
	const length = isAcross ? run.widthMm : run.heightMm;
	const width = isAcross ? run.heightMm : run.widthMm;
	const setLength = (next: number) => actions.updateRun(run.id, isAcross ? { widthMm: next } : { heightMm: next });
	const setWidth = (next: number) => actions.updateRun(run.id, isAcross ? { heightMm: next } : { widthMm: next });
	const isStandard = TRUNKING_WIDTHS.includes(width);
	return (
		<>
			<h2 className="font-medium">Trunking</h2>
			<Row label="Type">
				<select aria-label="Trunking type" className={inputClass} value={run.style} onChange={(event) => actions.updateRun(run.id, { style: event.target.value as TrunkingRun['style'] })}>
					<option value="slotted">Slotted trunking</option>
					<option value="cable-slot">Cable slot</option>
				</select>
			</Row>
			<Row label="Runs">
				<select
					aria-label="Direction"
					className={inputClass}
					value={run.orientation}
					onChange={(event) => {
						if (event.target.value !== run.orientation) {
							actions.updateRun(run.id, { orientation: event.target.value as TrunkingRun['orientation'], widthMm: run.heightMm, heightMm: run.widthMm });
						}
					}}
				>
					<option value="horizontal">Across the board</option>
					<option value="vertical">Down the board</option>
				</select>
			</Row>
			<Row label="Position">
				<Length label="Distance from the left edge" prefix="X" mm={run.xMm} units={units} onChange={(xMm) => actions.updateRun(run.id, { xMm })} />
				<Length label="Distance from the top edge" prefix="Y" mm={run.yMm} units={units} onChange={(yMm) => actions.updateRun(run.id, { yMm })} />
			</Row>
			<Row label="Length">
				<Length label="Length" prefix="" mm={length} min={1} units={units} onChange={setLength} />
				<span className="text-muted-foreground text-xs">{unitLabel(units)}</span>
			</Row>
			<Row label="Width">
				<select aria-label="Standard widths" className={inputClass} value={isStandard ? String(width) : 'other'} onChange={(event) => event.target.value !== 'other' && setWidth(Number(event.target.value))}>
					{TRUNKING_WIDTHS.map((standard) => (
						<option key={standard} value={standard}>
							{formatSize(standard, standard, units).split(' × ')[0]} {units === 'metric' ? 'mm' : ''}
						</option>
					))}
					<option value="other">Other</option>
				</select>
				{!isStandard ? <Length label="Width" prefix="" mm={width} min={1} units={units} onChange={setWidth} /> : null}
			</Row>
			<Button variant="danger" onClick={() => actions.deleteRun(run.id)}>
				Delete trunking
			</Button>
		</>
	);
}

function BoardInspectorBody(props: { board: Board; sheet: BoardSheet; units: UnitSystem; isEditingCorners: boolean; activeCorner: number | null; onActiveCorner: (index: number | null) => void; actions: InspectorActions }) {
	const { board, sheet, units, isEditingCorners, activeCorner, onActiveCorner, actions } = props;
	const { dimensions, shape } = board;
	const preset = ALL_PRESETS.find((candidate) => candidate.widthMm === dimensions.widthMm && candidate.heightMm === dimensions.heightMm);
	const arch = archCutout(shape, dimensions);
	const outline = outlineOf(shape, dimensions);
	const isOnly = sheet.boards.length <= 1;
	const isEmpty = board.items.length === 0 && board.trunkingRuns.length === 0;
	const fitTitle = outline ? 'A drawn board keeps its shape' : isEmpty ? 'Nothing on it yet' : 'Shrink or grow the board to wrap what is on it';
	const corners = isEditingCorners || outline ? shapeCorners(shape, dimensions) : [];
	const setArch = (patch: Partial<Board['dimensions']>) => actions.updateBoard(board.id, (current) => ({ ...current, dimensions: { ...current.dimensions, ...patch } }));
	return (
		<>
			<h2 className="font-medium">Board</h2>
			<Row label="Name">
				<CommitInput key={board.id} aria-label="Board name" value={board.name} onCommit={(name) => actions.rename(board.id, name)} className="board-name-input" />
			</Row>
			<Row label="Preset">
				<select
					aria-label="Preset size"
					className={inputClass}
					value={preset?.id ?? ''}
					onChange={(event) => {
						const chosen = ALL_PRESETS.find((candidate) => candidate.id === event.target.value);
						if (chosen) actions.setSize(board.id, chosen.widthMm, chosen.heightMm);
					}}
				>
					<option value="">None — your own size</option>
					{ALL_PRESETS.map((candidate) => (
						<option key={candidate.id} value={candidate.id}>
							{candidate.label}
						</option>
					))}
				</select>
			</Row>
			<Row label="Size">
				<Length label="Board width" prefix="W" mm={dimensions.widthMm} min={MIN_BOARD_MM} units={units} onChange={(width) => actions.setSize(board.id, width, dimensions.heightMm)} />
				<Length label="Board height" prefix="H" mm={dimensions.heightMm} min={MIN_BOARD_MM} units={units} onChange={(height) => actions.setSize(board.id, dimensions.widthMm, height)} />
			</Row>
			<Row label="Shape">
				<select aria-label="Shape" className={inputClass} value={shape} onChange={(event) => actions.setShape(board.id, event.target.value as BoardShape)}>
					{SHAPE_OPTIONS.map((option) => (
						<option key={option.value} value={option.value}>
							{option.label}
						</option>
					))}
				</select>
			</Row>
			{arch ? (
				<>
					<Row label="Cut-out">
						<Length label="Cut-out width" prefix="W" mm={arch.x1 - arch.x0} min={10} units={units} onChange={(archWidthMm) => setArch({ archWidthMm })} />
						<Length label="Cut-out height" prefix="H" mm={dimensions.heightMm - arch.top} min={10} units={units} onChange={(archHeightMm) => setArch({ archHeightMm })} />
					</Row>
					<Row label="Rounding">
						<Length label="Corner radius of the cut-out" prefix="R" mm={arch.radius} min={0} units={units} onChange={(archCornerRadiusMm) => setArch({ archCornerRadiusMm })} />
					</Row>
					{shape !== 'wheel-arch-center' ? (
						<Row label="From edge">
							<Length label="Distance from the board's edge to the cut-out" prefix="" mm={dimensions.archInsetXMm ?? 0} min={0} units={units} onChange={(archInsetXMm) => setArch({ archInsetXMm })} />
						</Row>
					) : null}
				</>
			) : null}
			<Button
				aria-pressed={isEditingCorners}
				title={isEditingCorners ? 'Drag one, or press an edge to add one' : undefined}
				onClick={() => actions.editCorners(isEditingCorners ? null : board.id)}
			>
				{isEditingCorners ? 'Editing corners' : 'Edit corners'}
			</Button>
			{corners.length > 0 && isEditingCorners ? (
				<div className="space-y-1">
					<Row label="Corners">
						<Length label="Round every corner" prefix="R" mm={0} min={0} units={units} onChange={(radius) => actions.roundAll(board.id, radius)} />
					</Row>
					{corners.map((corner, index) => (
						<div key={index} className={index === activeCorner ? 'bg-muted rounded p-1' : 'p-1'} onFocus={() => onActiveCorner(index)}>
							<p className="text-muted-foreground flex items-center justify-between text-xs">
								<span>Corner {index + 1}</span>
								<button type="button" className="hover:text-foreground disabled:opacity-40" aria-label={`Remove corner ${index + 1}`} title={corners.length <= 3 ? 'A board needs three corners' : 'Remove this corner'} disabled={corners.length <= 3} onClick={() => actions.removeCorner(board.id, index)}>
									✕
								</button>
							</p>
							<div className="flex gap-1">
								<Length label="Corner across" prefix="X" mm={corner.x} units={units} onChange={(x) => actions.updateCorner(board.id, index, { x })} />
								<Length label="Corner down" prefix="Y" mm={corner.y} units={units} onChange={(y) => actions.updateCorner(board.id, index, { y })} />
								<Length label="Corner rounding" prefix="R" mm={corner.r ?? 0} min={0} units={units} onChange={(r) => actions.updateCorner(board.id, index, { r })} />
							</div>
						</div>
					))}
				</div>
			) : null}
			<div className="flex flex-wrap gap-2">
				<Button disabled={!!outline || isEmpty} title={fitTitle} onClick={() => actions.fit(board.id)}>
					Fit to its parts
				</Button>
				<Button onClick={() => actions.duplicate(board.id)}>Duplicate board</Button>
				<Button variant="danger" disabled={isOnly} title={isOnly ? 'The only board cannot be deleted' : undefined} onClick={() => actions.remove(board.id)}>
					Delete board
				</Button>
			</div>
			<p className="text-muted-foreground text-xs">
				{board.items.length} {board.items.length === 1 ? 'part' : 'parts'}, {formatSize(boardBox(board).w, boardBox(board).h, units)}.
			</p>
		</>
	);
}

export function BoardInspector(props: {
	sheet: BoardSheet;
	selectedItems: { item: BoardItem; board: Board }[];
	selectedRun: TrunkingRun | null;
	units: UnitSystem;
	nodeIds: Set<string>;
	modelOf: (nodeId: string | undefined) => string | undefined;
	editingCornersOf: string | null;
	activeCorner: number | null;
	onActiveCorner: (index: number | null) => void;
	actions: InspectorActions;
	onHide: () => void;
}) {
	const { sheet, selectedItems, selectedRun, units, nodeIds, modelOf, editingCornersOf, activeCorner, onActiveCorner, actions, onHide } = props;
	const active = sheet.boards.find((board) => board.id === sheet.activeBoardId) ?? (sheet.boards[0] as Board);
	const first = selectedItems[0];
	return (
		<aside aria-label="Board inspector" className="border-border bg-card relative w-72 shrink-0 overflow-y-auto border-l p-3">
			<button type="button" aria-label="Hide the inspector" title="Hide the inspector" className="text-muted-foreground hover:text-foreground absolute top-2 right-2 px-1" onClick={onHide}>
				›
			</button>
			<div className="space-y-3">
				{selectedItems.length === 1 && first ? (
					<PartInspector key={first.item.id} item={first.item} board={first.board} boards={sheet.boards} units={units} isOrphan={!!first.item.diagramNodeId && !nodeIds.has(first.item.diagramNodeId)} nodeModel={modelOf(first.item.diagramNodeId)} actions={actions} />
				) : selectedItems.length > 1 ? (
					<MultiInspector items={selectedItems.map(({ item }) => item)} boards={sheet.boards} actions={actions} />
				) : selectedRun ? (
					<RunInspector key={selectedRun.id} run={selectedRun} units={units} actions={actions} />
				) : (
					<BoardInspectorBody board={active} sheet={sheet} units={units} isEditingCorners={editingCornersOf === active.id} activeCorner={activeCorner} onActiveCorner={onActiveCorner} actions={actions} />
				)}
			</div>
		</aside>
	);
}
