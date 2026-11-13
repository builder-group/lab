import React from 'react';
import { Button } from '@/components/ui';
import { loadPalette, type PaletteEntry } from '@/modules/catalog';
import { BOARD_COMPONENT_ID, PANEL_ID, putCoverOn, takeCoverOff, type DiagramDoc, type DiagramNode } from '@/modules/diagram';
import type { DiagramEditor } from '../useDiagramEditor';
import type { NodeSectionProps } from '../InspectorPanel';

const plural = (count: number, one: string, other: string): string => (count === 1 ? one : other).replace('{count}', String(count));

const fittedMainLine = (rating: string): string => (rating ? `The list has no main switch, so a ${rating} one is added to feed the board — check its rating.` : 'The list has no main switch, so one is added to feed the board — check its rating.');
const unratedLine = (count: number): string =>
	plural(count, '{count} breaker on the list has no rating, so it is fitted at the module’s default — check its rating.', '{count} breakers on the list have no rating, so they are fitted at the module’s default — check their ratings.');

/** What the change will do, worked out before asking. */
interface Pending {
	isRemoving: boolean;
	next: DiagramDoc;
	refused?: string;
	lines: { text: string; isWarning?: boolean }[];
	notice: string;
}

function planRemoval(current: DiagramDoc, node: DiagramNode, palette: PaletteEntry[]): Pending | null {
	const result = takeCoverOff(current, node.id, palette);
	if (!result) return null;
	const { addedBreakers, unratedBreakers, fittedMainSwitch } = result;
	const notes = [
		...(fittedMainSwitch === undefined ? [] : [fittedMainLine(fittedMainSwitch)]),
		...(addedBreakers > 0 ? [plural(addedBreakers, 'Added {count} breaker so every wired way has one — check their ratings.', 'Added {count} breakers so every wired way has one — check their ratings.')] : []),
		...(unratedBreakers > 0 ? [unratedLine(unratedBreakers)] : [])
	];
	return {
		isRemoving: true,
		next: result.doc,
		lines: [
			{ text: 'The wiring inside the board is generated from the device list and may not be correct. Always check the wiring before installation. Responsibility lies with the installer.', isWarning: true },
			...(fittedMainSwitch === undefined ? [] : [{ text: fittedMainLine(fittedMainSwitch) }]),
			...(addedBreakers > 0 ? [{ text: plural(addedBreakers, '{count} breaker is added so every circuit has one — check their ratings.', '{count} breakers are added so every circuit has one — check their ratings.') }] : []),
			...(unratedBreakers > 0 ? [{ text: unratedLine(unratedBreakers) }] : [])
		],
		notice: `Cover removed. ${notes.length > 0 ? notes.join(' ') : 'Each fuse on the list is a real module now, wired inside the board.'}`
	};
}

function planFitting(current: DiagramDoc, node: DiagramNode, palette: PaletteEntry[]): Pending | null {
	const result = putCoverOn(current, node.id, palette);
	if (!result) return null;
	const kept = new Set(result.doc.wires.map((wire) => wire.id));
	const innerCables = current.wires.filter((wire) => wire.connectionType !== 'direct' && !kept.has(wire.id)).length;
	return {
		isRemoving: false,
		next: result.doc,
		...(result.refused ? { refused: result.refused } : {}),
		lines: [
			{
				text:
					innerCables > 0
						? plural(innerCables, 'The wiring inside the board is replaced: {count} cable between its modules and bars, and any changes you made to them, will be lost.', 'The wiring inside the board is replaced: {count} cables between its modules and bars, and any changes you made to them, will be lost.')
						: 'The wiring inside the board is replaced, and any changes you made to it will be lost.',
				isWarning: true
			},
			...(result.dropped > 0 ? [{ text: plural(result.dropped, '{count} module has no place on the list and will be left beside the block.', '{count} modules have no place on the list and will be left beside the block.') }] : [])
		],
		notice: `Cover on. ${result.dropped > 0 ? plural(result.dropped, '{count} module has no place on the list and was left beside it.', '{count} modules have no place on the list and were left beside it.') : 'Its modules are a list on the block now. Undo to expand it again.'}`
	};
}

function CoverDialog(props: { pending: Pending; editor: DiagramEditor; onNotice: (message: string) => void; onClose: () => void }) {
	const { pending, editor, onNotice, onClose } = props;
	const dialogRef = React.useRef<HTMLDialogElement>(null);
	React.useEffect(() => {
		dialogRef.current?.showModal();
	}, []);
	const title = pending.refused ? (pending.isRemoving ? 'The cover can’t come off' : 'The cover can’t go on') : pending.isRemoving ? 'Remove the cover?' : 'Put the cover on?';
	const body = pending.refused ?? (pending.isRemoving ? 'Each fuse on the list becomes a real module on the rail, and the wiring inside the board is drawn for you from the list.' : 'The board becomes one block, its modules a list of fuses. Cables to the rest of the diagram stay connected.');
	return (
		<dialog ref={dialogRef} onClose={onClose} className="border-border bg-background text-foreground m-auto w-full max-w-md rounded-lg border p-5 shadow-lg backdrop:bg-black/40">
			<h2 className="text-base font-semibold">{title}</h2>
			<p className="text-muted-foreground mt-1 text-sm">{body}</p>
			{pending.refused ? null : (
				<div className="mt-3 space-y-2">
					{pending.lines.map((line) => (
						<p key={line.text} className={line.isWarning ? 'text-warning text-xs' : 'text-muted-foreground text-xs'}>
							{line.text}
						</p>
					))}
					<p className="text-muted-foreground text-xs">You can undo this.</p>
				</div>
			)}
			<div className="mt-4 flex justify-end gap-2">
				<Button onClick={() => dialogRef.current?.close()}>{pending.refused ? 'Close' : 'Cancel'}</Button>
				{pending.refused ? null : (
					<Button
						variant="primary"
						onClick={() => {
							editor.apply(() => pending.next);
							onNotice(pending.notice);
							dialogRef.current?.close();
						}}
					>
						{pending.isRemoving ? 'Remove the cover' : 'Put the cover on'}
					</Button>
				)}
			</div>
		</dialog>
	);
}

/** Swaps a board between a list of devices and real modules on a rail. */
export function CoverSection(props: NodeSectionProps) {
	const { editor, node, onNotice } = props;
	const [pending, setPending] = React.useState<Pending | null>(null);
	const isCovered = node.componentId === BOARD_COMPONENT_ID;
	return (
		<>
			<Button
				onClick={() => {
					loadPalette()
						.then((palette) => setPending((isCovered ? planRemoval : planFitting)(editor.getDoc(), node, palette)))
						.catch((cause: Error) => onNotice(cause.message));
				}}
			>
				{isCovered ? 'Remove the cover' : 'Put the cover on'}
			</Button>
			{pending ? <CoverDialog pending={pending} editor={editor} onNotice={onNotice} onClose={() => setPending(null)} /> : null}
		</>
	);
}

export const hasCover = (componentId: string): boolean => componentId === BOARD_COMPONENT_ID || componentId === PANEL_ID;
