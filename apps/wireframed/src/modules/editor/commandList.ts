import { firstUseHint } from './hints';
import {
	bundleRefusal,
	detachNode,
	JOINT_WORDS,
	jointFamily,
	jointNeighbours,
	acLoomLegs,
	addParallelWire,
	addWireBend,
	clearWireBends,
	connectAcLoom,
	MAX_PARALLEL,
	parallelCountOf,
	removeFromBundle,
	duplicateNodes,
	expandGroups,
	flipNodes,
	groupMembers,
	groupNodes,
	NUDGE_COALESCE_MS,
	NUDGE_LARGE_STEP,
	NUDGE_STEP,
	partsOf,
	readPartsFromClipboard,
	removeSelection,
	reorderNode,
	resetLabels,
	rotateNodes,
	scaleNodes,
	setLocked,
	shiftNodes,
	ungroupNodes,
	unbundle,
	writePartsToClipboard,
	type DiagramDoc,
	type ReorderMove,
	getDiagram
} from '@/modules/diagram';
import { saveDiagramJson } from '@/modules/exports/save';
import { getDiagramDefaults } from '@/modules/settings';
import {
	autoLayout,
	bundleWires,
	countCustomFuses,
	countCustomWires,
	recalculateFuses,
	recalculateWires,
	rerouteAll,
	rerouteAround,
	tidyLayoutReport
} from '@/modules/engine';
import { makeBoardFromZone } from '@/modules/board-layout';
import { boardUnits } from '@/modules/board-layout/units';
import type { CommandContext, EditorCommand } from './commands';
import { EMPTY_SELECTION, selectNodes } from './selection';
import { getViewSettings, updateViewSettings, type ViewSettings } from './viewSettings';

const ANNOTATION_TYPES = new Set(['text', 'rect', 'circle', 'triangle', 'line', 'image', 'area']);
const SCALE_STEP = 0.1;
const SCALE_LARGE_STEP = 0.25;
const ZOOM_STEP = 1.2;
const UNDO_HINT = 'Undo with Cmd+Z if you preferred it before.';

const plural = (count: number, one: string, many = `${one}s`): string => `${count} ${count === 1 ? one : many}`;

function nodesOf(context: CommandContext, ids = context.nodeIds) {
	const chosen = new Set(ids);
	return context.editor.doc.nodes.filter((node) => chosen.has(node.id));
}

const hasNodes = (context: CommandContext): boolean => context.nodeIds.length > 0;
const hasOneNode = (context: CommandContext): boolean => context.nodeIds.length === 1;

/** Right-clicking a member of a group acts on the whole group, as it does when copying. */
function copyIds(context: CommandContext): string[] {
	return context.fromMenu ? expandGroups(context.editor.doc.nodes, context.nodeIds) : context.nodeIds;
}

function copy(context: CommandContext): void {
	const parts = partsOf(context.editor.doc, copyIds(context));
	if (parts.nodes.length > 0) writePartsToClipboard(parts);
}

function removeNodes(context: CommandContext, ids: string[]): void {
	context.editor.apply((doc) => removeSelection(doc, ids, []));
	context.editor.setSelection(EMPTY_SELECTION);
}

function deleteTargets(context: CommandContext): void {
	const { nodeIds, wireIds, ui, editor } = context;
	if (context.fromMenu) {
		const wireId = wireIds[wireIds.length - 1];
		editor.apply((doc) => removeSelection(doc, nodeIds, wireId ? [wireId] : []));
		editor.setSelection(EMPTY_SELECTION);
		return;
	}
	if (nodeIds.length > 1) {
		const count = nodeIds.length;
		ui.openDialog({
			kind: 'confirm',
			title: `Delete ${count} components?`,
			body: `This will delete the ${count} selected components and any connected wires.`,
			actions: [
				{
					label: 'Delete',
					variant: 'danger',
					run: () => {
						editor.apply((doc) => removeSelection(doc, nodeIds, wireIds));
						editor.setSelection(EMPTY_SELECTION);
						ui.notify(`Deleted ${plural(count, 'component')}`);
					}
				}
			]
		});
		return;
	}
	editor.apply((doc) => removeSelection(doc, nodeIds, wireIds));
	editor.setSelection(EMPTY_SELECTION);
}

function nudge(context: CommandContext, stepX: number, stepY: number): void {
	const step = context.event?.shiftKey ? NUDGE_LARGE_STEP : NUDGE_STEP;
	const ids = context.nodeIds;
	context.editor.coalesce(
		'nudge',
		(doc) => shiftNodes(doc, ids, stepX * step, stepY * step),
		NUDGE_COALESCE_MS,
		(doc) => rerouteAround(doc, ids)
	);
}

function scaleSelection(context: CommandContext, direction: 1 | -1): void {
	const step = context.event?.altKey ? SCALE_LARGE_STEP : SCALE_STEP;
	context.editor.apply((doc) => scaleNodes(doc, context.nodeIds, 1 + direction * step));
}

const reorder = (move: ReorderMove) => (context: CommandContext) => {
	const [id] = context.nodeIds;
	if (id) context.editor.apply((doc) => reorderNode(doc, id, move));
};

function toggleView(key: 'showWireLabels' | 'snapToComponents' | 'showWireNumbers'): void {
	updateViewSettings({ [key]: !getViewSettings()[key] });
}

function flipLabelMode(key: 'componentNameMode' | 'componentSpecsMode'): void {
	updateViewSettings({ [key]: getViewSettings()[key] === 'always' ? 'hover' : 'always' } as Partial<ViewSettings>);
}

function focusSection(direction: number | null, index?: number): void {
	const sections = [...document.querySelectorAll<HTMLElement>('[data-inspector-section]')];
	if (sections.length === 0) return;
	const panel = sections[0]?.closest('aside');
	const top = panel?.getBoundingClientRect().top ?? 0;
	const current = sections.findIndex((section) => section.getBoundingClientRect().bottom > top + 8);
	const next = direction === null ? (index ?? 0) : Math.max(0, Math.min(sections.length - 1, current + direction));
	sections[next]?.scrollIntoView({ block: 'start' });
}

// Arranging ----------------------------------------------------------------------

const movedCount = (before: DiagramDoc, after: DiagramDoc): number => {
	const start = new Map(before.nodes.map((node) => [node.id, node]));
	return after.nodes.filter((node) => {
		const was = start.get(node.id);
		return was && (was.x !== node.x || was.y !== node.y || was.data.rotation !== node.data.rotation);
	}).length;
};

function runAutoLayout(context: CommandContext, template: boolean): void {
	const { editor, ui } = context;
	const doc = editor.getDoc();
	try {
		const next = autoLayout(doc, { template });
		if (next === doc) {
			ui.notify('Nothing to lay out yet. Add a few connected components first.');
			return;
		}
		const locked = doc.nodes.filter((node) => node.data.locked).length;
		const zoneCount = next.nodes.filter((node) => node.data['autoZone']).length;
		editor.apply(() => next);
		ui.fitToView(next);
		ui.notify(
			[`Organised ${plural(movedCount(doc, next), 'component')}${zoneCount > 0 ? ` into ${plural(zoneCount, 'zone')}` : ''}.`, UNDO_HINT, locked ? `${plural(locked, 'locked component')} stayed put.` : '']
				.filter(Boolean)
				.join(' ')
		);
	} catch {
		ui.notify("Couldn't lay the diagram out. Nothing was moved.");
	}
}

function askBeforeAutoLayout(context: CommandContext, template: boolean): void {
	const manual = context.editor.getDoc().wires.filter((wire) => wire.routingMode === 'manual').length;
	if (manual === 0) {
		runAutoLayout(context, template);
		return;
	}
	context.ui.openDialog({
		kind: 'confirm',
		title: 'Auto layout the whole diagram?',
		body: `${plural(manual, 'wire has', 'wires have')} a route you set by hand. Auto layout moves every component, so those routes can't be kept; they'll be re-routed automatically. One undo restores everything.`,
		actions: [{ label: 'Auto layout', variant: 'primary', run: () => runAutoLayout(context, template) }]
	});
}

function tidy(context: CommandContext): void {
	const { editor, ui } = context;
	const doc = editor.getDoc();
	const only = context.nodeIds.length > 1 ? context.nodeIds : [];
	const scope = only.length > 0 ? ' in the selection' : '';
	try {
		const { doc: next, rowsAligned, columnsAligned, reroutedCount, skippedCount } = tidyLayoutReport(doc, only);
		const moved = movedCount(doc, next);
		if (next === doc) {
			ui.notify(only.length > 0 ? 'The selection is already tidy' : 'Already tidy');
			return;
		}
		editor.apply(() => next);
		const locked = only.length > 0 ? nodesOf(context, only).filter((node) => node.data.locked).length : doc.nodes.filter((node) => node.data.locked).length;
		const rows = plural(rowsAligned, 'row');
		const columns = plural(columnsAligned, 'column');
		const aligned = rowsAligned && columnsAligned ? `Aligned ${rows} and ${columns}.` : rowsAligned ? `Aligned ${rows}.` : columnsAligned ? `Aligned ${columns}.` : '';
		const rerouted = reroutedCount ? `Re-routed ${plural(reroutedCount, 'wire')}.` : '';
		const skipped = skippedCount ? `${plural(skippedCount, 'component')} left out.` : '';
		ui.notify(
			[moved ? `Tidied ${plural(moved, 'component')}${scope}.` : 'Tidied the wiring.', aligned, rerouted, skipped, locked ? `${plural(locked, 'locked component')} stayed put.` : '', UNDO_HINT]
				.filter(Boolean)
				.join(' ')
		);
	} catch {
		ui.notify("Couldn't tidy the diagram. Nothing was moved.");
	}
}

const routeOf = (doc: DiagramDoc): string => JSON.stringify(doc.wires.map((wire) => [wire.midpoints, wire.routingMode]));

function runAutoRoute(context: CommandContext, rerouteManual: boolean): void {
	const { editor, ui } = context;
	const doc = editor.getDoc();
	const next = rerouteAll(doc, { rerouteManual });
	if (routeOf(next) === routeOf(doc)) {
		ui.notify('Wires have already been auto routed');
		return;
	}
	const before = new Map(doc.wires.map((wire) => [wire.id, JSON.stringify([wire.midpoints, wire.routingMode])]));
	const changed = next.wires.filter((wire) => before.get(wire.id) !== JSON.stringify([wire.midpoints, wire.routingMode])).length;
	editor.apply(() => next);
	ui.notify(`Re-routed ${plural(changed, 'wire')}. ${UNDO_HINT}`);
}

function autoRoute(context: CommandContext): void {
	const manual = context.editor.getDoc().wires.filter((wire) => wire.routingMode === 'manual').length;
	if (manual === 0) {
		runAutoRoute(context, false);
		return;
	}
	context.ui.openDialog({
		kind: 'confirm',
		title: 'Reroute hand-routed wires too?',
		body: `${plural(manual, 'wire has', 'wires have')} a route you set by hand. Should auto-routing redo those too, or keep them as they are?`,
		actions: [
			{ label: 'Keep hand-routed', variant: 'secondary', run: () => runAutoRoute(context, false) },
			{ label: 'Reroute all', variant: 'primary', run: () => runAutoRoute(context, true) }
		]
	});
}

function runRecalculateWires(context: CommandContext, includeCustom: boolean, customCount: number): void {
	const { editor, ui } = context;
	try {
		const next = recalculateWires(editor.getDoc(), includeCustom);
		editor.apply(() => next);
		ui.notify(includeCustom && customCount > 0 ? `Recalculated all wire sizes (including ${customCount} custom)` : 'Recalculated all wire sizes');
	} catch (cause) {
		ui.notify((cause as Error).message);
	}
}

function recalculateAllWires(context: CommandContext): void {
	const doc = context.editor.getDoc();
	if (doc.wires.length === 0) {
		context.ui.notify('No wires to recalculate');
		return;
	}
	if (!getDiagramDefaults().autoSizingEnabled) {
		context.ui.notify('Auto wire sizing is off. Turn it on in Settings to recalculate.');
		return;
	}
	const custom = countCustomWires(doc);
	if (custom === 0) {
		runRecalculateWires(context, false, 0);
		return;
	}
	context.ui.openDialog({
		kind: 'confirm',
		title: 'Recalculate custom wire sizes too?',
		body: `${plural(custom, 'wire has', 'wires have')} a size you set manually. Should the recalc overwrite those too, or keep them as they are?`,
		actions: [
			{ label: 'Keep custom', variant: 'secondary', run: () => runRecalculateWires(context, false, custom) },
			{ label: 'Recalculate all', variant: 'primary', run: () => runRecalculateWires(context, true, custom) }
		]
	});
}

function runRecalculateFuses(context: CommandContext, force: boolean, customCount: number): void {
	const { editor, ui } = context;
	try {
		const result = recalculateFuses(editor.getDoc(), force);
		if (result.changed === 0) {
			ui.notify('No fuse ratings changed. Everything is already up to date.');
			return;
		}
		editor.apply(() => result.doc);
		ui.notify(
			force && customCount > 0
				? `Recalculated ${plural(result.changed, 'fuse')} (including ${customCount} custom)`
				: `Recalculated ${plural(result.changed, 'fuse')}`
		);
	} catch (cause) {
		ui.notify((cause as Error).message);
	}
}

function recalculateAllFuses(context: CommandContext): void {
	const doc = context.editor.getDoc();
	let custom = 0;
	try {
		custom = countCustomFuses(doc);
	} catch (cause) {
		context.ui.notify((cause as Error).message);
		return;
	}
	if (custom === 0) {
		runRecalculateFuses(context, false, 0);
		return;
	}
	context.ui.openDialog({
		kind: 'confirm',
		title: 'Recalculate custom fuse ratings too?',
		body: `${plural(custom, 'fuse has', 'fuses have')} a rating you set manually. Should the recalc overwrite those too, or keep them as they are?`,
		actions: [
			{ label: 'Keep custom', variant: 'secondary', run: () => runRecalculateFuses(context, false, custom) },
			{ label: 'Recalculate all', variant: 'primary', run: () => runRecalculateFuses(context, true, custom) }
		]
	});
}

function bundleTargets(context: CommandContext): void {
	const next = bundleWires(context.editor.getDoc(), context.wireIds);
	if (!next) {
		context.ui.notify(bundleRefusal(context.editor.getDoc(), context.wireIds));
		return;
	}
	context.editor.apply(() => next);
	context.ui.notify(`Bundled ${plural(context.wireIds.length, 'wire')}`);
}

const hasGroup = (context: CommandContext): boolean => {
	const { nodes } = context.editor.doc;
	return nodesOf(context).some((node) => groupMembers(nodes, node.data.groupId).length >= 2);
};

/**
 * Every editor action, in the order keys are matched. To add one, put an entry here; give it a
 * `shortcut` and `section` for the keyboard and cheatsheet, and list its id in `menus.ts`.
 */
export const COMMANDS: EditorCommand[] = [
	// Build
	{ id: 'build.system', label: 'Entire system', run: (context) => context.ui.openDialog({ kind: 'buildSystem' }) },
	{ id: 'build.questions', label: 'Design questions', run: (context) => context.ui.openDialog({ kind: 'questions' }) },
	{ id: 'build.bank', label: 'Battery bank', run: (context) => context.ui.openDialog({ kind: 'buildBank' }) },
	{ id: 'build.array', label: 'Solar array', run: (context) => context.ui.openDialog({ kind: 'buildArray' }) },
	{ id: 'build.board', label: 'Distribution board', run: (context) => context.ui.openDialog({ kind: 'buildBoard' }) },
	{
		id: 'build.bank-from',
		label: 'Build bank from this battery…',
		visible: (context) => context.editor.doc.nodes.find((node) => node.id === context.nodeIds[0])?.type === 'battery',
		run: (context) => {
			const [seedNodeId] = context.nodeIds;
			if (seedNodeId) context.ui.openDialog({ kind: 'buildBank', seedNodeId });
		}
	},
	{
		id: 'build.array-from',
		label: 'Build array from this panel…',
		visible: (context) => context.editor.doc.nodes.find((node) => node.id === context.nodeIds[0])?.type === 'solarPanel',
		run: (context) => {
			const [seedNodeId] = context.nodeIds;
			if (seedNodeId) context.ui.openDialog({ kind: 'buildArray', seedNodeId });
		}
	},
	{
		id: 'tools.checks',
		label: 'System checks',
		whileSimulating: false,
		run: (context) => {
			context.ui.openDialog({ kind: 'checks' });
			const hint = firstUseHint('first-validation-run');
			if (hint) context.ui.notify(hint);
		}
	},
	// Edit
	{
		id: 'edit.copy',
		label: 'Copy',
		shortcut: 'mod+c',
		section: 'Edit',
		enabled: hasNodes,
		run: copy
	},
	{
		id: 'edit.cut',
		label: 'Cut',
		shortcut: 'mod+x',
		section: 'Edit',
		enabled: hasNodes,
		run: (context) => {
			const parts = partsOf(context.editor.doc, context.nodeIds);
			if (parts.nodes.length === 0) return;
			writePartsToClipboard(context.fromMenu ? { nodes: parts.nodes, wires: [] } : parts);
			removeNodes(context, context.nodeIds);
		}
	},
	{
		id: 'edit.paste',
		label: 'Paste',
		shortcut: 'mod+v',
		shortcutIsDisplayOnly: true,
		section: 'Edit',
		run: (context) => {
			readPartsFromClipboard()
				.then((parts) => {
					if (parts) context.ui.pasteParts(parts);
				})
				.catch(() => undefined);
		}
	},
	{
		id: 'edit.duplicate',
		label: 'Duplicate',
		shortcut: 'mod+d',
		section: 'Edit',
		enabled: hasNodes,
		run: (context) => {
			const result = duplicateNodes(context.editor.getDoc(), context.nodeIds);
			context.editor.apply(() => result.doc);
			context.editor.setSelection(selectNodes(result.newNodeIds));
		}
	},
	{
		id: 'edit.group',
		label: 'Group selection',
		shortcut: 'mod+g',
		section: 'Edit',
		visible: (context) => context.editor.selection.nodeIds.length >= 2 && context.editor.selection.nodeIds.includes(context.nodeIds[0] ?? ''),
		enabled: (context) => context.editor.selection.nodeIds.length >= 2,
		run: (context) => context.editor.apply((doc) => groupNodes(doc, context.editor.selection.nodeIds))
	},
	{
		id: 'edit.ungroup',
		label: 'Ungroup',
		shortcut: 'mod+shift+g',
		section: 'Edit',
		visible: hasGroup,
		enabled: hasGroup,
		run: (context) => context.editor.apply((doc) => ungroupNodes(doc, context.nodeIds))
	},
	{
		id: 'edit.select-all',
		label: 'Select all',
		shortcut: 'mod+a',
		section: 'Edit',
		run: (context) => {
			const ids = context.editor.doc.nodes.map((node) => node.id);
			if (ids.length > 0) context.editor.setSelection(selectNodes(ids));
		}
	},
	{
		id: 'edit.deselect',
		label: 'Deselect',
		shortcut: 'escape',
		section: 'Edit',
		whileSimulating: true,
		run: (context) => {
			if (context.ui.isSimulating) context.ui.stopSimulating();
			else if (!context.ui.cancelPlacing()) context.editor.setSelection(EMPTY_SELECTION);
		}
	},
	{
		id: 'edit.rename',
		label: 'Rename label',
		shortcut: 'enter',
		section: 'Edit',
		enabled: hasOneNode,
		run: (context) => context.ui.focusInspector()
	},
	{
		id: 'edit.lock',
		label: (context) => (nodesOf(context)[0]?.data.locked ? 'Unlock' : 'Lock'),
		cheatsheetLabel: 'Lock / unlock',
		shortcut: 'k',
		section: 'Edit',
		enabled: hasNodes,
		run: (context) => context.editor.apply((doc) => setLocked(doc, context.nodeIds, 'toggle'))
	},
	{
		id: 'edit.reset-label',
		label: 'Reset label to auto',
		shortcut: 'p',
		section: 'Edit',
		enabled: hasNodes,
		run: (context) => context.editor.apply((doc) => resetLabels(doc, context.nodeIds))
	},
	{
		id: 'edit.delete',
		label: 'Delete',
		shortcut: 'delete',
		section: 'Edit',
		danger: true,
		enabled: (context) => context.nodeIds.length > 0 || context.wireIds.length > 0,
		run: deleteTargets
	},
	{
		id: 'edit.undo',
		whileBoardLayout: true,
		label: 'Undo',
		shortcut: 'mod+z',
		section: 'Edit',
		enabled: (context) => context.editor.canUndo,
		run: (context) => context.editor.undo()
	},
	{
		id: 'edit.redo',
		whileBoardLayout: true,
		label: 'Redo',
		shortcut: ['mod+shift+z', 'mod+y'],
		section: 'Edit',
		enabled: (context) => context.editor.canRedo,
		run: (context) => context.editor.redo()
	},
	// File
	{
		id: 'file.new',
		whileBoardLayout: true,
		label: 'New',
		shortcut: 'mod+alt+n',
		section: 'File',
		whileSimulating: true,
		run: (context) => context.ui.newDiagram()
	},
	{
		id: 'file.open',
		whileBoardLayout: true,
		label: 'Open',
		cheatsheetLabel: 'Open',
		shortcut: 'mod+o',
		section: 'File',
		whileSimulating: true,
		run: (context) => context.ui.openDialog({ kind: 'open' })
	},
	{
		id: 'file.save',
		whileBoardLayout: true,
		label: 'Save',
		shortcut: 'mod+s',
		section: 'File',
		whileSimulating: true,
		run: (context) => {
			context.editor.flushSave();
			context.ui.notify(firstUseHint('first-save') ?? 'Saved in this browser');
			window.dispatchEvent(new CustomEvent('wireframe:saved'));
		}
	},
	{
		id: 'file.save-as',
		whileBoardLayout: true,
		label: 'Save as',
		shortcut: 'mod+shift+s',
		section: 'File',
		whileSimulating: true,
		run: (context) => context.ui.openDialog({ kind: 'saveAs' })
	},
	{
		id: 'file.clear',
		label: 'Clear canvas',
		danger: true,
		run: (context) => {
			const { editor, ui } = context;
			const doc = editor.getDoc();
			if (doc.nodes.length === 0 && doc.wires.length === 0) {
				ui.notify('Canvas is already empty');
				return;
			}
			ui.openDialog({
				kind: 'confirm',
				title: 'Clear canvas?',
				body:
					doc.nodes.length > 0
						? `This will delete ${doc.nodes.length === 1 ? 'the 1 component and its connections' : `all ${doc.nodes.length} components and their connections`} from the canvas. You can undo this.`
						: 'This will delete everything from the canvas. You can undo this.',
				actions: [
					{
						label: 'Clear canvas',
						variant: 'danger',
						run: () => {
							editor.apply((current) => ({ ...current, nodes: [], wires: [] }));
							editor.setSelection(EMPTY_SELECTION);
							ui.notify('Canvas cleared');
						}
					}
				]
			});
		}
	},
	{
		id: 'file.export',
		whileBoardLayout: true,
		label: 'Export PDF, PNG, SVG, DXF',
		whileSimulating: true,
		run: (context) => context.ui.openDialog({ kind: 'export' })
	},
	{
		id: 'file.export-supplies',
		label: 'Export Supplies List (CSV)',
		whileSimulating: true,
		run: (context) => context.ui.openDialog({ kind: 'supplies' })
	},
	{
		id: 'file.export-json',
		label: 'Export JSON',
		whileSimulating: true,
		run: (context) => {
			void saveDiagramJson({ name: context.editor.name, doc: context.editor.getDoc() }, getDiagram(context.editor.diagramId)).then((result) => context.ui.notify(result === 'cancelled' ? 'Export cancelled' : 'Diagram exported as JSON'));
		}
	},
	{
		id: 'file.versions',
		label: 'Version history',
		whileSimulating: true,
		run: (context) => context.ui.openDialog({ kind: 'versions' })
	},
	{
		id: 'file.templates',
		label: 'Browse templates',
		whileSimulating: true,
		run: (context) => context.ui.openDialog({ kind: 'templates' })
	},
	{
		id: 'docs.schedules',
		label: 'Schedules',
		whileSimulating: true,
		run: (context) => context.ui.openSchedules('cables')
	},
	{
		id: 'docs.materials',
		label: 'Bill of materials',
		whileSimulating: true,
		run: (context) => {
			context.ui.openSchedules('materials');
			const hint = firstUseHint('first-bom-open');
			if (hint) context.ui.notify(hint);
		}
	},
	{
		id: 'help.tour',
		label: 'Restart the tour',
		whileSimulating: true,
		run: (context) => context.ui.restartTour()
	},
	{
		id: 'docs.costs',
		label: 'Parts and costs',
		whileSimulating: true,
		run: (context) => context.ui.openDialog({ kind: 'costs' })
	},
	// Tools
	{
		id: 'tool.select',
		label: 'Multi-select tool',
		shortcut: 'v',
		section: 'Tools',
		checked: (context) => context.ui.isSelectMode,
		run: (context) => context.ui.setSelectMode(!context.ui.isSelectMode)
	},
	{
		id: 'tool.shortcuts',
		whileBoardLayout: true,
		label: 'Keyboard shortcuts',
		cheatsheetLabel: 'This cheatsheet',
		shortcut: '?',
		section: 'Tools',
		whileSimulating: true,
		run: (context) => context.ui.openDialog({ kind: 'shortcuts' })
	},
	// Arrange
	{
		id: 'arrange.front',
		label: 'Bring to Front',
		shortcut: 'mod+shift+]',
		section: 'Arrange',
		enabled: hasOneNode,
		run: reorder('front')
	},
	{
		id: 'arrange.back',
		label: 'Send to Back',
		shortcut: 'mod+shift+[',
		section: 'Arrange',
		enabled: hasOneNode,
		run: reorder('back')
	},
	{
		id: 'arrange.forward',
		label: 'Bring Forward',
		shortcut: 'mod+]',
		section: 'Arrange',
		enabled: hasOneNode,
		run: reorder('forward')
	},
	{
		id: 'arrange.backward',
		label: 'Send Backward',
		shortcut: 'mod+[',
		section: 'Arrange',
		enabled: hasOneNode,
		run: reorder('backward')
	},
	// Boards
	{
		id: 'view.schematic',
		label: 'Schematic',
		whileBoardLayout: true,
		checked: (context) => !context.ui.isBoardLayout,
		run: (context) => context.ui.setBoardLayout(false)
	},
	{
		id: 'view.board-layout',
		label: 'Board layout',
		whileBoardLayout: true,
		checked: (context) => context.ui.isBoardLayout,
		run: (context) => context.ui.setBoardLayout(true)
	},
	{
		id: 'board.from-zone',
		label: 'Make a board from this zone',
		visible: (context) => context.nodeIds.length === 1 && nodesOf(context)[0]?.type === 'area',
		run: (context) => {
			const [zoneId] = context.nodeIds;
			const result = zoneId ? makeBoardFromZone(context.editor.getDoc(), zoneId, boardUnits()) : null;
			if (!result) return;
			context.editor.apply(() => result.doc);
			context.ui.notify(result.message);
			context.ui.setBoardLayout(true, { boardId: result.boardId });
		}
	},
	{
		id: 'board.show',
		label: 'Show on the board',
		run: (context) => {
			const [nodeId] = context.nodeIds;
			context.ui.setBoardLayout(true, nodeId ? { nodeId } : {});
		}
	},
	// Panels
	{
		id: 'panels.prev-section',
		label: 'Previous properties section',
		shortcut: 'alt+[',
		section: 'Panels',
		run: () => focusSection(-1)
	},
	{
		id: 'panels.next-section',
		label: 'Next properties section',
		shortcut: 'alt+]',
		section: 'Panels',
		run: () => focusSection(1)
	},
	{
		id: 'panels.jump-section',
		label: 'Jump to section 1-9',
		shortcut: ['alt+1', 'alt+2', 'alt+3', 'alt+4', 'alt+5', 'alt+6', 'alt+7', 'alt+8', 'alt+9'],
		section: 'Panels',
		run: (context) => focusSection(null, Number(context.event?.code.replace('Digit', '') ?? 1) - 1)
	},
	{
		id: 'panels.left',
		label: 'Components panel',
		cheatsheetLabel: 'Toggle left panel',
		shortcut: '[',
		section: 'Panels',
		whileSimulating: true,
		checked: () => !getViewSettings().leftPanelHidden,
		run: () => updateViewSettings({ leftPanelHidden: !getViewSettings().leftPanelHidden })
	},
	{
		id: 'panels.right',
		label: 'Properties panel',
		cheatsheetLabel: 'Toggle right panel',
		shortcut: ']',
		section: 'Panels',
		whileSimulating: true,
		checked: () => !getViewSettings().rightPanelHidden,
		run: () => updateViewSettings({ rightPanelHidden: !getViewSettings().rightPanelHidden })
	},
	// Transform
	{
		id: 'transform.rotate',
		label: 'Rotate 90°',
		shortcut: 'r',
		section: 'Transform',
		enabled: hasNodes,
		run: (context) => context.editor.apply((doc) => rotateNodes(doc, context.nodeIds))
	},
	{
		id: 'component.replace',
		label: 'Replace component…',
		enabled: hasOneNode,
		visible: (context) => nodesOf(context).every((node) => !ANNOTATION_TYPES.has(node.type)),
		run: (context) => {
			const [nodeId] = context.nodeIds;
			if (nodeId) context.ui.openDialog({ kind: 'replaceComponent', nodeId });
		}
	},
	{
		id: 'component.save',
		label: 'Save to my components…',
		enabled: hasOneNode,
		visible: (context) => nodesOf(context).every((node) => !ANNOTATION_TYPES.has(node.type)),
		run: (context) => {
			const [nodeId] = context.nodeIds;
			if (nodeId) context.ui.openDialog({ kind: 'saveComponent', nodeId });
		}
	},
	{
		id: 'component.detach',
		label: (context) => {
			const [node] = nodesOf(context);
			return JOINT_WORDS[jointFamily(node) ?? 'bus'].detach;
		},
		enabled: hasOneNode,
		visible: (context) => nodesOf(context).some((node) => jointNeighbours(context.editor.doc, node.id).length > 0),
		run: (context) => {
			const [nodeId] = context.nodeIds;
			const result = nodeId ? detachNode(context.editor.getDoc(), nodeId) : null;
			if (!result) return;
			context.editor.apply(() => result.doc);
			context.ui.notify(result.message);
		}
	},
	{
		id: 'transform.flip-h',
		label: 'Flip Horizontal',
		cheatsheetLabel: 'Flip horizontal',
		shortcut: 'f',
		section: 'Transform',
		enabled: hasNodes,
		run: (context) => context.editor.apply((doc) => flipNodes(doc, context.nodeIds, 'horizontal'))
	},
	{
		id: 'transform.flip-v',
		label: 'Flip Vertical',
		cheatsheetLabel: 'Flip vertical',
		shortcut: 'shift+f',
		section: 'Transform',
		enabled: hasNodes,
		run: (context) => context.editor.apply((doc) => flipNodes(doc, context.nodeIds, 'vertical'))
	},
	{
		id: 'transform.shrink',
		label: 'Shrink selection',
		shortcut: ['<', 'alt+<'],
		section: 'Transform',
		enabled: hasNodes,
		run: (context) => scaleSelection(context, -1)
	},
	{
		id: 'transform.grow',
		label: 'Grow selection',
		shortcut: ['>', 'alt+>'],
		section: 'Transform',
		enabled: hasNodes,
		run: (context) => scaleSelection(context, 1)
	},
	{ id: 'transform.nudge-left', label: 'Nudge left', shortcut: 'arrowleft', enabled: hasNodes, run: (context) => nudge(context, -1, 0) },
	{ id: 'transform.nudge-right', label: 'Nudge right', shortcut: 'arrowright', enabled: hasNodes, run: (context) => nudge(context, 1, 0) },
	{ id: 'transform.nudge-up', label: 'Nudge up', shortcut: 'arrowup', enabled: hasNodes, run: (context) => nudge(context, 0, -1) },
	{ id: 'transform.nudge-down', label: 'Nudge down', shortcut: 'arrowdown', enabled: hasNodes, run: (context) => nudge(context, 0, 1) },
	// View
	{
		id: 'view.name-labels',
		label: 'Component name label: always / on hover',
		shortcut: 'c',
		section: 'View',
		run: () => flipLabelMode('componentNameMode')
	},
	{
		id: 'view.wire-labels',
		label: 'Toggle wire labels',
		shortcut: 'l',
		section: 'View',
		run: () => toggleView('showWireLabels')
	},
	{
		id: 'view.specs-labels',
		label: 'Component specs label: always / on hover',
		shortcut: 'm',
		section: 'View',
		run: () => flipLabelMode('componentSpecsMode')
	},
	{
		id: 'view.snap',
		label: 'Snapping',
		cheatsheetLabel: 'Toggle snap to components',
		shortcut: 's',
		section: 'View',
		checked: () => getViewSettings().snapToComponents,
		run: () => toggleView('snapToComponents')
	},
	{
		id: 'view.sheet',
		label: 'Show sheet outline',
		cheatsheetLabel: 'Toggle sheet guides',
		shortcut: 'g',
		section: 'View',
		whileSimulating: true,
		checked: () => getViewSettings().sheetGuide.visible,
		run: () => {
			const { sheetGuide } = getViewSettings();
			updateViewSettings({ sheetGuide: { ...sheetGuide, visible: !sheetGuide.visible } });
		}
	},
	// Layout and sizing
	{
		id: 'layout.auto',
		label: 'Auto layout',
		cheatsheetLabel: 'Auto layout diagram',
		shortcut: 't',
		section: 'Layout',
		run: (context) => askBeforeAutoLayout(context, false)
	},
	{
		id: 'layout.template',
		label: 'Auto layout (template style)',
		run: (context) => askBeforeAutoLayout(context, true)
	},
	{
		id: 'layout.tidy',
		label: (context) => (context.nodeIds.length > 1 ? 'Tidy up selection' : 'Tidy up'),
		cheatsheetLabel: 'Tidy up diagram',
		shortcut: 'y',
		section: 'Layout',
		run: tidy
	},
	{
		id: 'layout.route',
		label: 'Auto route wires',
		shortcut: 'a',
		section: 'Layout',
		run: autoRoute
	},
	{
		id: 'sizing.wires',
		label: 'All wire sizes',
		cheatsheetLabel: 'Recalculate all wire sizes',
		shortcut: 'w',
		section: 'Layout',
		run: recalculateAllWires
	},
	{
		id: 'sizing.fuses',
		label: 'All fuse ratings',
		cheatsheetLabel: 'Recalculate all fuse ratings',
		shortcut: 'b',
		section: 'Layout',
		run: recalculateAllFuses
	},
	// Zoom
	{
		id: 'zoom.in',
		label: 'Zoom in',
		shortcut: 'plus',
		section: 'Zoom',
		whileSimulating: true,
		run: (context) => context.ui.zoomBy(ZOOM_STEP)
	},
	{
		id: 'zoom.out',
		label: 'Zoom out',
		shortcut: 'minus',
		section: 'Zoom',
		whileSimulating: true,
		run: (context) => context.ui.zoomBy(1 / ZOOM_STEP)
	},
	{
		id: 'zoom.reset',
		label: 'Reset to 100%',
		cheatsheetLabel: 'Zoom to 100%',
		shortcut: '1',
		section: 'Zoom',
		whileSimulating: true,
		run: (context) => context.ui.resetView()
	},
	{
		id: 'zoom.fit',
		label: 'Fit to screen',
		cheatsheetLabel: 'Zoom to fit',
		shortcut: '0',
		section: 'Zoom',
		whileSimulating: true,
		run: (context) => context.ui.fitToView()
	},
	// Wires
	{
		id: 'wire.bundle',
		label: (context) => `Bundle ${context.wireIds.length} wires`,
		visible: (context) => {
			const { wires } = context.editor.doc;
			return context.wireIds.length >= 2 && context.wireIds.every((id) => !wires.find((wire) => wire.id === id)?.bundleId);
		},
		run: bundleTargets
	},
	{
		id: 'wire.unbundle',
		label: 'Unbundle',
		visible: (context) => {
			const wire = context.editor.doc.wires.find((candidate) => candidate.id === context.wireIds[context.wireIds.length - 1]);
			return !!wire?.bundleId;
		},
		run: (context) => {
			const bundleId = context.editor.doc.wires.find((wire) => wire.id === context.wireIds[context.wireIds.length - 1])?.bundleId;
			if (bundleId) context.editor.apply((doc) => unbundle(doc, bundleId));
		}
	},
	{
		id: 'wire.add-bend',
		label: 'Create Bend Here',
		enabled: (context) => context.point !== null,
		run: (context) => {
			const { point, wireIds } = context;
			const wireId = wireIds[wireIds.length - 1];
			if (!point || !wireId) return;
			const next = addWireBend(context.editor.getDoc(), wireId, point);
			if (next) context.editor.apply(() => next);
			else context.ui.notify('Could not create bend (wire not found)');
		}
	},
	{
		id: 'wire.clear-bends',
		label: 'Clear All Bends',
		run: (context) => {
			const wireId = context.wireIds[context.wireIds.length - 1];
			if (wireId) context.editor.apply((doc) => clearWireBends(doc, wireId));
		}
	},
	{
		id: 'wire.splice',
		label: 'Add component…',
		enabled: (context) => context.point !== null,
		run: (context) => {
			const wireId = context.wireIds[context.wireIds.length - 1];
			if (wireId && context.point) context.ui.openDialog({ kind: 'splice', wireId, point: context.point });
		}
	},
	{
		id: 'wire.add-parallel',
		label: 'Add parallel wire',
		enabled: (context) => {
			const { doc } = context.editor;
			const wire = doc.wires.find((candidate) => candidate.id === context.wireIds[context.wireIds.length - 1]);
			return !!wire && parallelCountOf(doc, wire) < MAX_PARALLEL;
		},
		run: (context) => {
			const { doc } = context.editor;
			const wire = doc.wires.find((candidate) => candidate.id === context.wireIds[context.wireIds.length - 1]);
			if (!wire) return;
			const count = parallelCountOf(doc, wire);
			context.editor.apply((current) => addParallelWire(current, wire.id));
			context.ui.notify(`Added parallel wire (${count + 1}×)`);
		}
	},
	{
		id: 'wire.connect-ac',
		label: (context) => {
			const { doc } = context.editor;
			const wire = doc.wires.find((candidate) => candidate.id === context.wireIds[context.wireIds.length - 1]);
			const legs = wire ? acLoomLegs(doc, wire) : null;
			return `Connect all ${(legs?.length ?? 2) + 1} AC wires`;
		},
		visible: (context) => {
			const { doc } = context.editor;
			const wire = doc.wires.find((candidate) => candidate.id === context.wireIds[context.wireIds.length - 1]);
			return !!wire && !!acLoomLegs(doc, wire);
		},
		run: (context) => {
			const wireId = context.wireIds[context.wireIds.length - 1];
			const loom = wireId ? connectAcLoom(context.editor.getDoc(), wireId) : null;
			if (!loom) return;
			context.editor.apply(() => loom.doc);
			context.ui.notify(loom.bundled ? 'Connected L, N and E as a loom' : 'Connected L, N and E');
		}
	},
	{
		id: 'wire.remove-from-bundle',
		label: 'Remove from bundle',
		visible: (context) => {
			const { doc } = context.editor;
			const wire = doc.wires.find((candidate) => candidate.id === context.wireIds[context.wireIds.length - 1]);
			return !!wire?.bundleId && context.wireIds.length === 1;
		},
		run: (context) => {
			const wireId = context.wireIds[context.wireIds.length - 1];
			if (wireId) context.editor.apply((doc) => removeFromBundle(doc, wireId));
		}
	},
	{
		id: 'tools.run-lengths',
		label: 'Set cable run lengths…',
		run: (context) => context.ui.openDialog({ kind: 'runLengths' })
	}
];

export const COMMANDS_BY_ID = new Map(COMMANDS.map((command) => [command.id, command]));

/** Commands that work on selections or the diagram stay off while simulating. */
export function commandsWhileSimulating(): EditorCommand[] {
	return COMMANDS.filter((command) => command.whileSimulating);
}
