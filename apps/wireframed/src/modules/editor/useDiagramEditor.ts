import React from 'react';
import {
	commit,
	commitGesture,
	createHistory,
	EMPTY_DOC,
	getDiagram,
	onDiagramSavedElsewhere,
	savedElsewhereAction,
	preview,
	redo,
	saveDiagram,
	undo,
	type DiagramDoc,
	type DiagramRecord,
	type History
} from '@/modules/diagram';
import { EMPTY_SELECTION, withinDoc, type Selection } from './selection';

const AUTOSAVE_DELAY_MS = 400;

export type SaveState = 'saved' | 'saving' | 'error';
export type LoadState = 'loading' | 'ready' | 'missing' | 'error';

interface CoalescedEdit {
	key: string;
	start: DiagramDoc;
	timer: number;
	finish?: ((doc: DiagramDoc) => DiagramDoc) | undefined;
}

export function useDiagramEditor(diagramId: string) {
	const [loadState, setLoadState] = React.useState<LoadState>('loading');
	const [saveState, setSaveState] = React.useState<SaveState>('saved');
	const [history, setHistory] = React.useState<History<DiagramDoc>>(() => createHistory<DiagramDoc>(EMPTY_DOC));
	const [name, setName] = React.useState('');
	const [storedSelection, setSelection] = React.useState<Selection>(EMPTY_SELECTION);

	const recordRef = React.useRef<DiagramRecord | null>(null);
	const pendingRef = React.useRef<DiagramRecord | null>(null);
	const coalescedRef = React.useRef<CoalescedEdit | null>(null);
	const doc = history.present;
	const docRef = React.useRef(doc);
	React.useLayoutEffect(() => {
		docRef.current = doc;
	}, [doc]);
	// Anything that replaces the diagram can leave the selection pointing at what's gone.
	const selection = React.useMemo(
		() => withinDoc(storedSelection, new Set(doc.nodes.map((node) => node.id)), new Set(doc.wires.map((wire) => wire.id))),
		[doc.nodes, doc.wires, storedSelection]
	);

	React.useEffect(() => {
		let cancelled = false;
		getDiagram(diagramId)
			.then((record) => {
				if (cancelled) return;
				if (!record) {
					setLoadState('missing');
					return;
				}
				recordRef.current = record;
				setHistory(createHistory(record.doc));
				setName(record.name);
				setLoadState('ready');
			})
			.catch(() => {
				if (!cancelled) setLoadState('error');
			});
		return () => {
			cancelled = true;
		};
	}, [diagramId]);

	// Another tab saved this diagram. With nothing unsaved here its copy just comes across. With
	// unsaved edits, saving pauses until someone picks a side, so neither copy is lost silently.
	const [savedElsewhere, setSavedElsewhere] = React.useState(false);
	const savedElsewhereRef = React.useRef(false);

	const adoptStored = React.useCallback(async () => {
		const record = await getDiagram(diagramId);
		if (!record) return;
		pendingRef.current = null;
		const sameDrawing = JSON.stringify(record.doc) === JSON.stringify(docRef.current);
		recordRef.current = sameDrawing ? { ...record, doc: docRef.current } : record;
		if (!sameDrawing) setHistory(createHistory(record.doc));
		setName(record.name);
		setSaveState('saved');
	}, [diagramId]);

	React.useEffect(
		() =>
			onDiagramSavedElsewhere((message) => {
				const action = savedElsewhereAction(diagramId, message, !!pendingRef.current || !!coalescedRef.current);
				if (action === 'warn') {
					savedElsewhereRef.current = true;
					setSavedElsewhere(true);
				} else if (action === 'adopt') {
					void adoptStored();
				}
			}),
		[diagramId, adoptStored]
	);

	const flush = React.useCallback(() => {
		const pending = pendingRef.current;
		if (!pending || savedElsewhereRef.current) return;
		pendingRef.current = null;
		saveDiagram(pending)
			.then(() => {
				if (!pendingRef.current) setSaveState('saved');
			})
			.catch(() => setSaveState('error'));
	}, []);

	React.useEffect(() => {
		const record = recordRef.current;
		if (loadState !== 'ready' || !record) return;
		if (record.doc === doc && record.name === name) return;
		const next: DiagramRecord = { ...record, doc, name, updatedAt: Date.now() };
		recordRef.current = next;
		pendingRef.current = next;
		setSaveState('saving');
		const timer = window.setTimeout(flush, AUTOSAVE_DELAY_MS);
		return () => window.clearTimeout(timer);
	}, [doc, name, loadState, flush]);

	// A pending save must not be lost when leaving the page or closing the tab.
	React.useEffect(() => {
		window.addEventListener('pagehide', flush);
		return () => {
			window.removeEventListener('pagehide', flush);
			flush();
		};
	}, [flush]);

	const resolveSavedElsewhere = React.useCallback(
		(choice: 'keep' | 'theirs') => {
			savedElsewhereRef.current = false;
			setSavedElsewhere(false);
			if (choice === 'keep') flush();
			else void adoptStored();
		},
		[flush, adoptStored]
	);

	const settleCoalesced = React.useCallback(() => {
		const pending = coalescedRef.current;
		if (!pending) return;
		window.clearTimeout(pending.timer);
		coalescedRef.current = null;
		setHistory((current) => {
			const finished = pending.finish ? preview(current, pending.finish(current.present)) : current;
			return commitGesture(finished, pending.start);
		});
	}, []);

	const apply = React.useCallback(
		(update: (current: DiagramDoc) => DiagramDoc) => {
			settleCoalesced();
			setHistory((current) => commit(current, update(current.present)));
		},
		[settleCoalesced]
	);
	const previewDoc = React.useCallback((update: (current: DiagramDoc) => DiagramDoc) => {
		setHistory((current) => preview(current, update(current.present)));
	}, []);
	/** Changes the present without an undo step of its own, so undo takes it back with the edit before it. */
	const amend = React.useCallback((update: (current: DiagramDoc) => DiagramDoc) => {
		setHistory((current) => {
			const next = update(current.present);
			return next === current.present ? current : preview(current, next);
		});
	}, []);
	const finishGesture = React.useCallback((start: DiagramDoc) => {
		setHistory((current) => commitGesture(current, start));
	}, []);

	/**
	 * Edits arriving under one key within `delayMs` of each other become one undo step, like
	 * repeated arrow-key nudges. `finish` runs once when they stop, for anything too slow to do each time.
	 */
	const coalesce = React.useCallback(
		(key: string, update: (current: DiagramDoc) => DiagramDoc, delayMs: number, finish?: (doc: DiagramDoc) => DiagramDoc) => {
			if (coalescedRef.current && coalescedRef.current.key !== key) settleCoalesced();
			const start = coalescedRef.current?.start ?? docRef.current;
			if (coalescedRef.current) window.clearTimeout(coalescedRef.current.timer);
			coalescedRef.current = { key, start, finish, timer: window.setTimeout(settleCoalesced, delayMs) };
			setHistory((current) => preview(current, update(current.present)));
		},
		[settleCoalesced]
	);

	const [historyEpoch, setHistoryEpoch] = React.useState(0);
	const undoDoc = React.useCallback(() => {
		settleCoalesced();
		setHistoryEpoch((epoch) => epoch + 1);
		setHistory(undo);
		setSelection(EMPTY_SELECTION);
	}, [settleCoalesced]);
	const redoDoc = React.useCallback(() => {
		settleCoalesced();
		setHistoryEpoch((epoch) => epoch + 1);
		setHistory(redo);
		setSelection(EMPTY_SELECTION);
	}, [settleCoalesced]);

	const getDoc = React.useCallback(() => docRef.current, []);
	const canUndo = history.past.length > 0;
	const canRedo = history.future.length > 0;

	return React.useMemo(
		() => ({
			loadState,
			diagramId,
			saveState,
			doc,
			getDoc,
			name,
			setName,
			selection,
			setSelection,
			apply,
			previewDoc,
			amend,
			historyEpoch,
			finishGesture,
			coalesce,
			flushSave: flush,
			savedElsewhere,
			resolveSavedElsewhere,
			undo: undoDoc,
			redo: redoDoc,
			canUndo,
			canRedo
		}),
		[diagramId, loadState, saveState, doc, getDoc, name, selection, apply, previewDoc, amend, historyEpoch, finishGesture, coalesce, flush, savedElsewhere, resolveSavedElsewhere, undoDoc, redoDoc, canUndo, canRedo]
	);
}

export type DiagramEditor = ReturnType<typeof useDiagramEditor>;
