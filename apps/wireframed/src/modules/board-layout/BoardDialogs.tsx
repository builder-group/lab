import React from 'react';
import { Button } from '@/components/ui';
import { fileBaseName } from '@/modules/diagram/export';
import { isMac } from '@/modules/editor/commands';
import { chooseSaveTarget, FILE_KINDS } from '@/modules/exports/save';
import type { BoardSheet } from './types';
import { renderBoardsPng } from './drawing';
import { PAPERS, planBoardTemplate } from './template-plan';

function useModal() {
	const ref = React.useRef<HTMLDialogElement>(null);
	React.useEffect(() => {
		const dialog = ref.current;
		if (dialog && !dialog.open) dialog.showModal();
	}, []);
	return ref;
}

export function BoardExportDialog(props: { sheet: BoardSheet; diagramName: string; onNotice: (message: string) => void; onClose: () => void }) {
	const { sheet, diagramName, onNotice, onClose } = props;
	const ref = useModal();
	const [choice, setChoice] = React.useState(sheet.activeBoardId);
	const [isBusy, setIsBusy] = React.useState(false);
	const units = sheet.unitSystem;
	const paper = PAPERS[units];
	const allBoards = sheet.boards.length > 1 && choice === 'all';
	const board = sheet.boards.find((candidate) => candidate.id === choice) ?? sheet.boards[0];
	const pages = board && !allBoards ? planBoardTemplate(board, units).tiles.length : 0;

	const exportPicture = async () => {
		const boards = allBoards ? sheet.boards : board ? [board] : [];
		if (boards.length === 0) {
			onNotice('Export failed — there is no board to export');
			return;
		}
		setIsBusy(true);
		const title = allBoards ? 'boards' : fileBaseName((boards[0] as { name: string }).name);
		const save = chooseSaveTarget(`${fileBaseName(diagramName)}-${title}.png`, FILE_KINDS.png);
		try {
			const { blob, width, height, reduced } = await renderBoardsPng(boards, units, sheet.showLabels);
			if ((await save(blob)) === 'cancelled') onNotice('Export cancelled');
			else if (reduced) onNotice(`Exported at ${width}×${height} — reduced to fit this browser’s canvas limit`);
			else onNotice(allBoards ? `${boards.length} boards exported` : `${(boards[0] as { name: string }).name} exported`);
			onClose();
		} catch (cause) {
			onNotice(`Export failed — ${(cause as Error).message}`);
		} finally {
			setIsBusy(false);
		}
	};

	const exportTemplate = async () => {
		if (!board || allBoards) return;
		setIsBusy(true);
		const save = chooseSaveTarget(`${fileBaseName(diagramName)}-${fileBaseName(board.name)}-template.pdf`, FILE_KINDS.pdf);
		try {
			const { buildTemplate } = await import('./template');
			const { doc, plan } = buildTemplate(board, units);
			if ((await save(doc.output('blob'))) === 'cancelled') onNotice('Export cancelled');
			else onNotice(`Print template saved — ${plan.tiles.length} ${plan.paper.label} ${plan.tiles.length === 1 ? 'page' : 'pages'}. Print at 100 % ("Actual size") and check the ruler on each page before you drill.`);
			onClose();
		} catch (cause) {
			onNotice(`Print template failed — ${(cause as Error).message}`);
		} finally {
			setIsBusy(false);
		}
	};

	return (
		<dialog ref={ref} onClose={onClose} aria-labelledby="board-export-title" className="bg-card text-foreground m-auto w-full max-w-md rounded-lg p-5 shadow-xl backdrop:bg-black/40">
			<h2 id="board-export-title" className="font-display mb-3 text-base font-semibold">
				{sheet.boards.length > 1 ? 'Choose a board, then what to make of it' : 'Choose what to make'}
			</h2>
			{sheet.boards.length > 1 ? (
				<fieldset className="mb-4 space-y-1">
					<legend className="sr-only">Board</legend>
					{sheet.boards.map((candidate) => (
						<label key={candidate.id} className="flex items-center gap-2 text-sm">
							<input type="radio" name="board-export" value={candidate.id} checked={choice === candidate.id} onChange={() => setChoice(candidate.id)} />
							{candidate.name}
						</label>
					))}
					<label className="flex items-center gap-2 text-sm">
						<input type="radio" name="board-export" value="all" checked={choice === 'all'} onChange={() => setChoice('all')} />
						All {sheet.boards.length} boards
					</label>
				</fieldset>
			) : null}
			<div className="space-y-2">
				<button type="button" disabled={isBusy} className="border-border hover:bg-muted w-full rounded-md border p-3 text-left disabled:opacity-50" onClick={() => void exportPicture()}>
					<span className="block text-sm font-medium">Picture (PNG)</span>
					<span className="text-muted-foreground block text-xs">{allBoards ? `All ${sheet.boards.length} boards side by side, to share or keep.` : 'The board as you see it, to share or keep.'}</span>
				</button>
				<button type="button" disabled={isBusy || allBoards} className="border-border hover:bg-muted w-full rounded-md border p-3 text-left disabled:opacity-50" onClick={exportTemplate}>
					<span className="block text-sm font-medium">Real-size template (PDF)</span>
					<span className="text-muted-foreground block text-xs">
						{allBoards ? 'One board at a time — choose a board above.' : `Printed 1:1 across ${pages} ${paper.label} ${pages === 1 ? 'page' : 'pages'} with a check ruler. Tape it to the board and mark out where each part goes.`}
					</span>
				</button>
			</div>
			<div className="mt-4 flex items-center justify-end gap-3">
				{isBusy ? (
					<p role="status" className="text-muted-foreground text-xs">
						Making it…
					</p>
				) : null}
				<Button onClick={onClose}>Close</Button>
			</div>
		</dialog>
	);
}

const mod = () => (isMac() ? 'Cmd' : 'Ctrl');

const shortcuts = (): { heading: string; rows: [string, string][] }[] => [
	{
		heading: 'Boards',
		rows: [
			['New board', 'B'],
			['Next board', 'N'],
			['Previous board', 'Shift N'],
			['Rename the selected board', 'Enter'],
			['Move a board (or drag its name tab)', 'Alt + drag'],
			['Edit its shape (or double-click it)', 'E']
		]
	},
	{
		heading: 'Drawing a board',
		rows: [
			['Pen — click each corner', 'P'],
			["Type the next edge's length", 'digits, Enter'],
			['Hold to 45°', 'Hold Shift'],
			['No snapping', 'Hold Alt'],
			['Finish the shape', 'Enter or Esc'],
			['Take back a corner', 'Backspace']
		]
	},
	{
		heading: 'Editing a shape',
		rows: [
			['Next / previous corner', 'Tab'],
			['Nudge the corner', '← ↑ → ↓'],
			['Remove the corner', 'Delete'],
			['Drag along a straight line', 'Hold Shift'],
			['Done', 'Enter or Esc']
		]
	},
	{
		heading: 'Parts',
		rows: [
			['Rotate', 'R'],
			['Rotate the other way', 'Shift R'],
			['Lock / unlock', 'K'],
			['Duplicate (next unplaced copy)', `${mod()} D`],
			['Select everything on the board', `${mod()} A`],
			['Back to the tray', 'Delete'],
			['Nudge 1 mm or 1/16″', '← ↑ → ↓'],
			['Nudge 10 mm or 1″', 'Shift arrows'],
			['Align', `${mod()} Shift arrows`]
		]
	},
	{
		heading: 'Tools',
		rows: [
			['Pan', 'H'],
			['Select area', 'V'],
			['Ruler', 'M'],
			['Snapping on / off', 'S'],
			['Measure to another part', 'Hold Alt'],
			['This cheatsheet', '?']
		]
	},
	{
		heading: 'View',
		rows: [
			['Fit every board', 'Shift 1'],
			['Fit the selection', 'Shift 2'],
			['Real size (100 %)', 'Shift 0'],
			['Zoom in / out', '+ / −'],
			['Undo', `${mod()} Z`],
			['Redo', `${mod()} Shift Z`]
		]
	}
];

export function BoardShortcutsDialog(props: { onClose: () => void }) {
	const ref = useModal();
	return (
		<dialog ref={ref} onClose={props.onClose} aria-labelledby="board-shortcuts-title" className="bg-card text-foreground m-auto max-h-[85vh] w-full max-w-3xl overflow-y-auto rounded-lg p-6 shadow-xl backdrop:bg-black/40">
			<div className="mb-4 flex items-start justify-between gap-4">
				<h2 id="board-shortcuts-title" className="font-display text-lg font-semibold">
					Keyboard shortcuts
				</h2>
				<Button variant="ghost" onClick={props.onClose}>
					Close
				</Button>
			</div>
			<div className="columns-1 gap-x-8 md:columns-2">
				{shortcuts().map(({ heading, rows }) => (
					<section key={heading} className="mb-4 break-inside-avoid">
						<h3 className="text-muted-foreground mb-1 text-xs font-medium uppercase">{heading}</h3>
						{rows.map(([label, keys]) => (
							<div key={label} className="flex justify-between gap-4 py-0.5 text-sm">
								<span>{label}</span>
								<kbd className="text-muted-foreground text-xs">{keys}</kbd>
							</div>
						))}
					</section>
				))}
			</div>
			<p className="text-muted-foreground text-xs">Drag a part onto another board to move it there, or onto the tray to take it off. Hold Shift and drag to select several.</p>
		</dialog>
	);
}
