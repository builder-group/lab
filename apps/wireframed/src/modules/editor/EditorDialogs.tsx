import React from 'react';
import { getSystemVoltage, standardOf } from '@/modules/engine';
import type { PaletteEntry } from '@/modules/catalog';
import { createDiagram, type DiagramDoc, type Point } from '@/modules/diagram';
import { CostsDialog } from '@/modules/costs/CostsDialog';
import { SuppliesDialog } from '@/modules/exports/SuppliesDialog';
import { VersionsDialog } from '@/modules/versions/VersionsDialog';
import { BuildersFor } from './BuilderDialogs';
import type { EditorDialog } from './commands';
import { ChecksDialog, type IssueActions } from './ValidationPanel';
import { ConfirmDialog, OpenDiagramDialog, SaveAsDialog, ShortcutsDialog } from './dialogs';
import { ConnectorDialog, RunLengthsDialog, SpliceDialog } from './WireDialogs';
import { ReplaceDialog } from './sections/ReplaceDialog';
import { SaveComponentDialog } from './sections/SaveComponentDialog';
import type { DiagramEditor } from './useDiagramEditor';

const GenerateDialog = React.lazy(() => import('@/modules/templates/GenerateDialog').then((module) => ({ default: module.GenerateDialog })));
const CalculatorPanel = React.lazy(() => import('@/modules/calculators/CalculatorPanel').then((module) => ({ default: module.CalculatorPanel })));
const TemplatesDialog = React.lazy(() => import('@/modules/templates/TemplatesDialog').then((module) => ({ default: module.TemplatesDialog })));
const ExportDialog = React.lazy(() => import('@/modules/exports/ExportDialog').then((module) => ({ default: module.ExportDialog })));

/** Whichever dialog a command asked for. A new dialog is a kind in `EditorDialog` and a case here. */
export function EditorDialogs(props: {
	dialog: EditorDialog | null;
	onClose: () => void;
	editor: DiagramEditor;
	diagramId: string;
	onNotice: (message: string) => void;
	onOpenDiagram: (id: string) => void;
	onNewDiagram: () => void;
	palette: PaletteEntry[];
	allParts: PaletteEntry[];
	viewCenter: () => Point;
	fitToView: (target?: DiagramDoc) => void;
	openDialog: (dialog: EditorDialog) => void;
	issueActions: IssueActions;
	onSystemBuilt: () => void;
	onSavedPart?: () => void;
}) {
	const { dialog, onClose, editor, diagramId, onNotice, onOpenDiagram, onNewDiagram, palette, allParts, viewCenter, fitToView, openDialog, issueActions, onSystemBuilt, onSavedPart } = props;
	const { doc, name, apply, getDoc } = editor;
	switch (dialog?.kind) {
		case 'replaceComponent': {
			const node = doc.nodes.find((candidate) => candidate.id === dialog.nodeId);
			return node ? <ReplaceDialog node={node} getDoc={getDoc} apply={(next) => apply(() => next)} onNotice={onNotice} onClose={onClose} /> : null;
		}
		case 'saveComponent': {
			const node = doc.nodes.find((candidate) => candidate.id === dialog.nodeId);
			return node ? <SaveComponentDialog node={node} onSaved={() => onSavedPart?.()} onNotice={onNotice} onClose={onClose} /> : null;
		}
		case 'costs':
			return <CostsDialog doc={doc} name={name} onNotice={onNotice} onClose={onClose} />;
		case 'supplies':
			return <SuppliesDialog doc={doc} name={name} onNotice={onNotice} onClose={onClose} />;
		case 'versions':
			return <VersionsDialog diagramId={diagramId} name={name} doc={doc} onRestore={(restored) => apply(() => restored)} onClose={onClose} />;
		case 'export':
			return (
				<React.Suspense fallback={null}>
					<ExportDialog
						{...(dialog.step ? { initialStep: dialog.step } : {})}
						{...(dialog.offered ? { offered: dialog.offered } : {})}
						doc={doc}
						name={name}
						diagramId={diagramId}
						onSaveTitleBlock={(titleBlock) => apply((current) => ({ ...current, titleBlock }))}
						onNotice={onNotice}
						onClose={onClose}
					/>
				</React.Suspense>
			);
		case 'templates':
			return (
				<React.Suspense fallback={null}>
					<TemplatesDialog onClose={onClose} onOpenDiagram={onOpenDiagram} startWithWizard={dialog.wizard ?? false} />
				</React.Suspense>
			);
		case 'buildSystem':
		case 'buildBank':
		case 'buildArray':
		case 'buildBoard':
			return <BuildersFor dialog={dialog} editor={editor} parts={allParts} viewCenter={viewCenter} fitToView={fitToView} openDialog={openDialog} reveal={(nodeIds) => window.setTimeout(() => editor.setSelection({ nodeIds, wireIds: [] }), 0)} onSystemBuilt={onSystemBuilt} onNotice={onNotice} onClose={onClose} />;
		case 'checks':
			return <ChecksDialog doc={doc} actions={issueActions} onClose={onClose} />;
		case 'generate':
			return (
				<React.Suspense fallback={null}>
					<GenerateDialog onClose={onClose} onOpenDiagram={onOpenDiagram} />
				</React.Suspense>
			);
		case 'calculator':
			return (
				<React.Suspense fallback={null}>
					<CalculatorPanel slug={dialog.slug} standard={standardOf(doc)} voltage={getSystemVoltage(doc)} onClose={onClose} />
				</React.Suspense>
			);
		case 'runLengths':
			return <RunLengthsDialog editor={editor} onClose={onClose} />;
		case 'setConnector':
			return <ConnectorDialog editor={editor} palette={palette} nodeId={dialog.nodeId} onNotice={onNotice} onClose={onClose} />;
		case 'splice':
			return <SpliceDialog editor={editor} palette={palette} wireId={dialog.wireId} point={dialog.point} onNotice={onNotice} onClose={onClose} />;
		case 'shortcuts':
			return <ShortcutsDialog onClose={onClose} />;
		case 'confirm':
			return <ConfirmDialog title={dialog.title} body={dialog.body} actions={dialog.actions} onClose={onClose} />;
		case 'open':
			return (
				<OpenDiagramDialog
					currentId={diagramId}
					onOpen={(id) => {
						onClose();
						onOpenDiagram(id);
					}}
					onNew={() => {
						onClose();
						onNewDiagram();
					}}
					onClose={onClose}
				/>
			);
		case 'saveAs':
			return (
				<SaveAsDialog
					name={name}
					onClose={onClose}
					onSave={(newName) => {
						onClose();
						createDiagram(newName, getDoc())
							.then((record) => onOpenDiagram(record.id))
							.catch((cause: Error) => onNotice(cause.message));
					}}
				/>
			);
		default:
			return null;
	}
}
