import React from 'react';
import { loadComponentLibrary, loadedComponentLibrary } from '@/modules/catalog';
import type { DiagramDoc } from '@/modules/diagram';
import { autoSizeWires, breakerCatalogueFor, electricalSignature, settleFusesAround, sizingSettingsSignature } from '@/modules/engine';
import { useDiagramDefaults } from '@/modules/settings';
import type { DiagramEditor } from './useDiagramEditor';

const AFTER_LOAD_MS = 150;
const AFTER_EDIT_MS = 50;

interface Seen {
	signature: string;
	settings: string;
	loadedRanges: number;
	wireIds: Set<string>;
	models: Map<string, string | undefined>;
}

const modelsOf = (doc: DiagramDoc): Map<string, string | undefined> => new Map(doc.nodes.map((node) => [node.id, node.modelId]));

/** Which wires an edit asks fuses to be re-sized around, if any. */
function fuseWork(doc: DiagramDoc, seen: Seen): string[] | null {
	const wireIds = new Set<string>();
	let lostWire = false;
	for (const wire of doc.wires) if (!seen.wireIds.has(wire.id)) wireIds.add(wire.id);
	const current = new Set(doc.wires.map((wire) => wire.id));
	for (const id of seen.wireIds) if (!current.has(id)) lostWire = true;
	for (const node of doc.nodes) {
		if (seen.models.has(node.id) && seen.models.get(node.id) !== node.modelId) {
			for (const wire of doc.wires) if (wire.sourceNodeId === node.id || wire.targetNodeId === node.id) wireIds.add(wire.id);
		}
	}
	return wireIds.size > 0 || lostWire ? [...wireIds] : null;
}

/**
 * Keeps sizes current after an edit: cables a moment after anything electrical changes
 * or the sizing settings change, fuses after a connection or a model changes. The result amends the
 * edit in the undo history, so undo takes both back together. Undo itself only re-checks cables.
 */
export function useAutoSizing(editor: DiagramEditor): void {
	const { doc, amend, historyEpoch, loadState } = editor;
	const { autoSizingEnabled } = useDiagramDefaults();
	const settings = sizingSettingsSignature();
	const seenRef = React.useRef<Seen | null>(null);
	const epochRef = React.useRef(historyEpoch);
	const [loadedRanges, setLoadedRanges] = React.useState(0);
	const timerRef = React.useRef<number | undefined>(undefined);
	const pendingFusesRef = React.useRef<string[] | null>(null);

	React.useEffect(() => () => window.clearTimeout(timerRef.current), []);

	// Settling a fuse can move it to another model, which takes that part's library to hand.
	const rangesInUse = Object.keys(breakerCatalogueFor(doc)).join();
	React.useEffect(() => {
		for (const componentId of rangesInUse ? rangesInUse.split(',') : []) {
			if (!loadedComponentLibrary(componentId)) {
				// A fuse settled before its range arrived only took the rating. Settle again to fit the model.
				void loadComponentLibrary(componentId)
					.then(() => setLoadedRanges((count) => count + 1))
					.catch(() => undefined);
			}
		}
	}, [rangesInUse]);

	React.useEffect(() => {
		if (loadState !== 'ready') return;
		const signature = electricalSignature(doc);
		const seen = seenRef.current;
		const isFirstLook = seen === null;
		const isHistoryMove = epochRef.current !== historyEpoch;
		const rangeArrived = !!seen && seen.loadedRanges !== loadedRanges;
		const settingsChanged = !!seen && (seen.settings !== settings || rangeArrived);
		const hasNews = isFirstLook || seen.signature !== signature || settingsChanged;
		if (!hasNews && !isHistoryMove) return;
		const fuseWireIds = !isFirstLook && !isHistoryMove && !settingsChanged ? fuseWork(doc, seen) : null;
		epochRef.current = historyEpoch;
		seenRef.current = { signature, settings, loadedRanges, wireIds: new Set(doc.wires.map((wire) => wire.id)), models: modelsOf(doc) };
		if (!autoSizingEnabled) return;
		if (fuseWireIds) pendingFusesRef.current = [...(pendingFusesRef.current ?? []), ...fuseWireIds];
		if (rangeArrived) pendingFusesRef.current = doc.wires.map((wire) => wire.id);
		const pass = (): void => {
			const fuses = pendingFusesRef.current;
			pendingFusesRef.current = null;
			amend((current) => {
				try {
					const known = new Set(current.wires.map((wire) => wire.id));
					const fused = fuses ? settleFusesAround(current, fuses.filter((id) => known.has(id))) : current;
					return autoSizeWires(fused);
				} catch (cause) {
					console.error('Automatic sizing failed', cause);
					return current;
				}
			});
		};
		window.clearTimeout(timerRef.current);
		if (settingsChanged) pass();
		else timerRef.current = window.setTimeout(pass, isFirstLook ? AFTER_LOAD_MS : AFTER_EDIT_MS);
	}, [amend, autoSizingEnabled, doc, historyEpoch, loadState, settings, loadedRanges]);
}
