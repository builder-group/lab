import React from 'react';
import type { PaletteEntry } from '@/modules/catalog';
import { assignCableTags, placeOpenBoard, type DiagramDoc, type Point } from '@/modules/diagram';
import { getSystemVoltage, standardOf } from '@/modules/engine';
import { BatteryBankDialog, BoardDialog, coveredBoard, generateSystem, GenerateSystemDialog, SolarArrayDialog, type BoardListDevice, type BoardMode, type SystemSpec } from '@/modules/generator';
import type { EditorDialog } from './commands';
import type { DiagramEditor } from './useDiagramEditor';

/** A diagram still called what it was given, by default or by an earlier build, takes the new system's name. */
const AUTO_NAMED = /^(untitled diagram|\d+ V (lithium|AGM),)/i;

type BuilderDialog = Extract<EditorDialog, { kind: 'buildSystem' | 'buildBank' | 'buildArray' | 'buildBoard' }>;

/** The builders the Tools menu, the palette and a part's own pills open. */
export function BuildersFor(props: {
	dialog: BuilderDialog;
	editor: DiagramEditor;
	parts: PaletteEntry[];
	viewCenter: () => Point;
	fitToView: (target?: DiagramDoc) => void;
	openDialog: (dialog: EditorDialog) => void;
	/** Selects what was just added, and leaves the view alone. */
	reveal: (nodeIds: string[]) => void;
	/** A new system's parts can share ids with the old one's, so what was set in a simulation goes. */
	onSystemBuilt: () => void;
	onNotice: (message: string) => void;
	onClose: () => void;
}) {
	const { dialog, editor, parts, viewCenter, fitToView, openDialog, reveal, onSystemBuilt, onNotice, onClose } = props;
	const { doc, apply, getDoc, setSelection } = editor;

	const landed = (next: DiagramDoc, insertedNodeIds: string[], message: string) => {
		apply(() => next);
		reveal(insertedNodeIds);
		onNotice(message);
	};

	const placeBoard = (devices: BoardListDevice[], mode: BoardMode) => {
		const center = dialog.kind === 'buildBoard' && dialog.center ? dialog.center : viewCenter();
		if (mode === 'expanded') {
			const placed = placeOpenBoard(getDoc(), devices, center, parts);
			if (!placed) {
				onNotice("The catalogue doesn't have that board.");
				return;
			}
			apply(() => placed.doc);
			reveal([placed.boardId]);
			return;
		}
		const entry = parts.find((part) => part.id === (mode === 'empty' ? 'distribution-panel' : 'consumer-unit'));
		if (!entry) {
			onNotice("The catalogue doesn't have that board.");
			return;
		}
		const node = coveredBoard(entry, mode === 'empty' ? [] : devices, center);
		const board = mode === 'empty' ? { ...node, ports: entry.ports.map((port) => ({ ...port })), width: entry.width, height: entry.height, data: { ...entry.data } } : node;
		apply((current) => ({ ...current, nodes: [...current.nodes, board] }));
		reveal([board.id]);
	};

	const buildSystem = async (spec: SystemSpec): Promise<void> => {
		const { doc: built, headline, advisories } = await generateSystem(spec);
		const replaced: DiagramDoc = {
			...getDoc(),
			nodes: built.nodes,
			wires: assignCableTags(built.wires),
			settings: { ...getDoc().settings, ...built.settings },
			dismissedIssueKeys: []
		};
		const { notes: _notes, ...rest } = replaced;
		const next = advisories.length > 0 ? { ...rest, notes: advisories } : rest;
		apply(() => next);
		if (AUTO_NAMED.test(editor.name)) editor.setName(headline);
		setSelection({ nodeIds: [], wireIds: [] });
		fitToView(next);
		onSystemBuilt();
		onNotice(`Built ${headline}`);
	};

	switch (dialog.kind) {
		case 'buildBank':
			return <BatteryBankDialog doc={doc} palette={parts} seedNodeId={dialog.seedNodeId} viewCenter={viewCenter} onDone={landed} onClose={onClose} />;
		case 'buildArray':
			return <SolarArrayDialog doc={doc} palette={parts} seedNodeId={dialog.seedNodeId} viewCenter={viewCenter} onDone={landed} onClose={onClose} />;
		case 'buildBoard':
			return <BoardDialog palette={parts} onPlace={placeBoard} onClose={onClose} />;
		case 'buildSystem':
			return (
				<GenerateSystemDialog
					canvasHasContent={doc.nodes.length > 0}
					defaultStandard={standardOf(doc)}
					defaultVoltage={doc.nodes.length > 0 ? getSystemVoltage(doc) : 12}
					onClose={onClose}
					onGenerate={async (spec) => {
						if (getDoc().nodes.length === 0) {
							await buildSystem(spec);
							onClose();
							return;
						}
						// Asking replaces this dialog, so a failure afterwards goes to a notice rather than its error line.
						openDialog({
							kind: 'confirm',
							title: 'Build a new system?',
							body: 'Building a system replaces everything on the canvas. You can undo this.',
							actions: [
								{
									label: 'Build',
									variant: 'primary',
									run: () => {
										buildSystem(spec).catch((cause: Error) => onNotice(cause.message));
									}
								}
							]
						});
					}}
				/>
			);
	}
}
