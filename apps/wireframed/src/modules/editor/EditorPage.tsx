import { Button, buttonClass, inputClass } from '@/components/ui';
import { cn } from '@/lib';
import type { BoardFocus, BoardViewHandle } from '@/modules/board-layout/BoardLayoutView';
import { OPEN_BOARD_EVENT } from '@/modules/board-layout/BoardNodeSection';
import { loadPalette, type PaletteEntry } from '@/modules/catalog';
import {
	addNode,
	addPlacedPart,
	createDiagram,
	createNode,
	deleteCustomPart,
	findNameClash,
	listCustomParts,
	listDiagrams,
	nextUntitledName,
	nodeBounds,
	pasteParts,
	placeWithoutOverlap,
	refreshStaleArtwork,
	withStandard,
	type CopiedParts,
	type DiagramDoc,
	type Point,
	type Rect
} from '@/modules/diagram';
import type { StandardId } from '@/modules/electrical';
import { simulateEnergyFlow, standardOf, useEngineStatus, type EnergyNode } from '@/modules/engine';
import { DesignQuestionsPanel } from '@/modules/generator/questions/DesignQuestionsPanel';
import { useDesignQuestions } from '@/modules/generator/questions/useDesignQuestions';
import { SchedulesDrawer, type ScheduleTab } from '@/modules/schedules/SchedulesDrawer';
import { NewDiagramHero } from '@/modules/tour/NewDiagramHero';
import { forgoTour, isTourOffered } from '@/modules/tour/tour';
import { TourPanel, type TourSpotlight } from '@/modules/tour/TourPanel';
import { Link, useNavigate } from '@tanstack/react-router';
import React from 'react';
import { COMMANDS_BY_ID } from './commandList';
import type { CommandContext, EditorDialog, EditorUi } from './commands';
import type { NoticeAction } from './DiagramCanvas';
import { clampScale, DiagramCanvas, type CanvasMenuRequest, type Viewport } from './DiagramCanvas';
import { DiagramSwitcher } from './DiagramSwitcher';
import { EditorDialogs } from './EditorDialogs';
import { firstUseHint } from './hints';
import { imageNode } from './images';
import { InspectorPanel } from './InspectorPanel';
import { issuesFor, type CanvasHighlight } from './issues';
import { ContextMenu, MenuBar } from './Menu';
import { CANVAS_MENU, MENU_BAR, NODE_MENU, WIRE_MENU, WIRE_PICKER_MENU, type NodePill } from './menus';
import { PalettePanel } from './PalettePanel';
import { NoticeToast, PhoneMoreSheet, PhonePeek, PhoneSheet, PhoneToolbar } from './PhoneChrome';
import { settlePlacedPlug } from './placedPlug';
import { QuickBar } from './QuickBar';
import { EMPTY_SELECTION, selectNodes } from './selection';
import {
	arrayGroups,
	encodeChoices,
	isNewPosition,
	loadChoices,
	nextPosition,
	pruneChoices,
	saveChoices,
	setAmps,
	setArrayOutput,
	setDevicePosition,
	setPosition,
	setPositions,
	withoutFlowInside,
	type SimulationChoices
} from './simulation';
import { SimulationPanel, type SimulationActions } from './SimulationPanel';
import { useIsPhone } from './touch';
import { useAutoSizing } from './useAutoSizing';
import { useDiagramEditor, type SaveState } from './useDiagramEditor';
import { useEditorKeyboard } from './useEditorKeyboard';
import { useQuestionFraming } from './useQuestionFraming';
import { issueActionsFor } from './ValidationPanel';
import { NO_INSETS, panelInsets, visibleCentre, visibleRect, type ViewInsets } from './viewInsets';
import { readRememberedViewport, rememberViewport } from './viewport';
import { viewportFlight } from './viewportFlight';
import { updateViewSettings, useViewSettings } from './viewSettings';

const BoardLayoutView = React.lazy(() => import('@/modules/board-layout/BoardLayoutView').then((module) => ({ default: module.BoardLayoutView })));

const LOCATE_HIGHLIGHT_MS = 2500;
const NOTICE_DURATION_MS = 4000;
const BOARD_LAYOUT_MIN_WIDTH = 768;
const ACTION_NOTICE_DURATION_MS = 12000;
/** Matches the panel's `w-[26rem]` in `DesignQuestionsPanel`. */
const QUESTIONS_PANEL_WIDTH = 416;
const FIT_PADDING = 100;
const FIT_MAX_SCALE = 2;
const FRAME_PADDING = 24;
const ZOOM_STEP = 1.2;
const HOME_VIEW: Viewport = { x: 400, y: 200, scale: 1 };
const VIEWPORT_SAVE_DELAY_MS = 300;
const DRAWN_ENTRY_TYPES = new Set(['area', 'rect', 'circle', 'triangle', 'line']);

const SAVE_LABELS: Record<SaveState, string> = {
	saved: 'Saved in this browser',
	saving: 'Saving…',
	error: 'Could not save'
};

export function EditorPage(props: { diagramId: string }) {
	const { diagramId } = props;
	const engine = useEngineStatus();
	if (engine.state === 'loading') {
		return <p className="text-muted-foreground p-8 text-sm">Starting the engine…</p>;
	}
	if (engine.state === 'error') {
		return (
			<div className="p-8">
				<p role="alert" className="text-destructive mb-3 font-medium">
					The diagram engine couldn't start: {engine.message}
				</p>
				<Link to="/dashboard" className={buttonClass('secondary')}>
					Back to diagrams
				</Link>
			</div>
		);
	}
	return <Editor key={diagramId} diagramId={diagramId} />;
}

type OpenMenu = (CanvasMenuRequest & { wireIds: string[] }) | null;

function Editor(props: { diagramId: string }) {
	const { diagramId } = props;
	const navigate = useNavigate();
	const editor = useDiagramEditor(diagramId);
	useAutoSizing(editor);
	const { loadState, doc, selection, setSelection, apply, getDoc, previewDoc } = editor;
	const view = useViewSettings();

	const [catalogParts, setCatalogParts] = React.useState<PaletteEntry[]>([]);
	const [savedParts, setSavedParts] = React.useState<PaletteEntry[]>([]);
	const palette = React.useMemo(() => [...savedParts, ...catalogParts], [catalogParts, savedParts]);
	const [isSimulating, setIsSimulating] = React.useState(false);
	const [isBoardLayout, setIsBoardLayout] = React.useState(false);
	const [boardFocus, setBoardFocus] = React.useState<BoardFocus | null>(null);
	const boardViewRef = React.useRef<BoardViewHandle | null>(null);
	const [dialog, setDialog] = React.useState<EditorDialog | null>(null);
	const [choices, setChoices] = React.useState<SimulationChoices>(() => (typeof window === 'undefined' ? {} : loadChoices(diagramId)));
	const [paletteError, setPaletteError] = React.useState<string | null>(null);
	const [viewport, setViewport] = React.useState<Viewport>({ x: 0, y: 0, scale: 1 });
	const [highlight, setHighlight] = React.useState<CanvasHighlight | null>(null);
	const [notice, setNotice] = React.useState<string | null>(null);
	const [noticeAction, setNoticeAction] = React.useState<NoticeAction | null>(null);
	const [isSelectMode, setIsSelectMode] = React.useState(false);
	const [placing, setPlacing] = React.useState<PaletteEntry | null>(null);
	const [openMenu, setOpenMenu] = React.useState<OpenMenu>(null);
	const [schedulesTab, setSchedulesTab] = React.useState<ScheduleTab | null>(null);
	const [tourSpotlight, setTourSpotlight] = React.useState<TourSpotlight | null>(null);
	const [tourRestart, setTourRestart] = React.useState(0);
	const [checksOpen, setChecksOpen] = React.useState(false);
	const [phoneSheet, setPhoneSheet] = React.useState<'palette' | 'inspector' | 'more' | null>(null);
	const isPhone = useIsPhone();
	const svgRef = React.useRef<SVGSVGElement>(null);
	const noticeTimerRef = React.useRef<number | undefined>(undefined);

	React.useEffect(() => {
		loadPalette()
			.then(setCatalogParts)
			.catch((cause: Error) => setPaletteError(cause.message));
		listCustomParts()
			.then(setSavedParts)
			.catch(() => setSavedParts([]));
	}, []);

	React.useEffect(() => {
		if (catalogParts.length > 0 && loadState === 'ready') {
			previewDoc((current) => refreshStaleArtwork(current, catalogParts));
		}
	}, [catalogParts, loadState, previewDoc]);

	// Choices follow the diagram, losing anything that's since been removed.
	React.useEffect(() => {
		saveChoices(diagramId, choices);
	}, [choices, diagramId]);
	const liveChoices = React.useMemo(() => pruneChoices(choices, doc.nodes), [choices, doc.nodes]);

	const referenceFlow = React.useMemo(() => {
		if (!isSimulating) return null;
		try {
			return simulateEnergyFlow(doc);
		} catch {
			return null;
		}
	}, [doc, isSimulating]);
	const panelFlow = React.useMemo(() => {
		if (!isSimulating) return null;
		try {
			return simulateEnergyFlow(doc, encodeChoices(liveChoices));
		} catch {
			return null;
		}
	}, [doc, isSimulating, liveChoices]);
	const arrayIds = React.useMemo(() => arrayGroups(referenceFlow), [referenceFlow]);
	const energyFlow = React.useMemo(() => withoutFlowInside(panelFlow, new Set(arrayIds.flat())), [arrayIds, panelFlow]);

	const resetChoices = React.useCallback(() => setChoices({}), []);
	const switchPart = (nodeId: string, state: string) => {
		const group = arrayIds.find((ids) => ids.includes(nodeId));
		setChoices((current) => (group ? setPositions(current, group, state) : setPosition(current, nodeId, state)));
	};
	const toggleNode = (nodeId: string) => {
		const node = panelFlow?.nodes.find((candidate) => candidate.id === nodeId);
		if (!node?.control) return;
		const next = nextPosition(node.control, node.state);
		if (isNewPosition(node.state, next)) switchPart(nodeId, next);
	};
	const simulationActions: SimulationActions = {
		setPosition: switchPart,
		setDevicePosition: (nodeId, deviceId, state) => setChoices((current) => setDevicePosition(current, nodeId, deviceId, state)),
		setAmps: (nodeId, amps) => setChoices((current) => setAmps(current, nodeId, amps)),
		setArrayOutput: (panels: EnergyNode[], fraction) => setChoices((current) => setArrayOutput(current, panels, fraction)),
		reset: () => setChoices({}),
		hover: (nodeId) => setHighlight(nodeId ? { nodeIds: arrayIds.find((ids) => ids.includes(nodeId)) ?? [nodeId], wireIds: [] } : null)
	};

	const refreshSavedParts = React.useCallback(() => {
		listCustomParts()
			.then(setSavedParts)
			.catch(() => setSavedParts([]));
	}, []);

	const nameAtFocusRef = React.useRef('');
	const showNotice = React.useCallback((message: string, action?: NoticeAction) => {
		setNotice(message);
		setNoticeAction(action ?? null);
		window.clearTimeout(noticeTimerRef.current);
		noticeTimerRef.current = window.setTimeout(() => {
			setNotice(null);
			setNoticeAction(null);
		}, action ? ACTION_NOTICE_DURATION_MS : NOTICE_DURATION_MS);
	}, []);

	const setBoardLayout = React.useCallback(
		(on: boolean, focus?: BoardFocus) => {
			if (on && window.innerWidth < BOARD_LAYOUT_MIN_WIDTH) {
				showNotice('Board layout needs a wider window. Showing the schematic for now. Widen the window and your boards are back.');
				return;
			}
			if (on) setIsSimulating(false);
			setIsBoardLayout(on);
			if (focus) setBoardFocus(focus);
		},
		[showNotice]
	);

	React.useEffect(() => {
		const open = (event: Event) => setBoardLayout(true, (event as CustomEvent<BoardFocus>).detail);
		window.addEventListener(OPEN_BOARD_EVENT, open);
		return () => window.removeEventListener(OPEN_BOARD_EVENT, open);
	}, [setBoardLayout]);

	const showInSchematic = React.useCallback(
		(nodeId: string) => {
			setIsBoardLayout(false);
			setSelection(selectNodes([nodeId]));
		},
		[setSelection]
	);
	const clearBoardFocus = React.useCallback(() => setBoardFocus(null), []);

	const removeSavedPart = React.useCallback(
		(id: string) => {
			deleteCustomPart(id)
				.then(refreshSavedParts)
				.catch((cause: Error) => showNotice(cause.message));
		},
		[refreshSavedParts, showNotice]
	);

	const insetsRef = React.useRef<ViewInsets>(NO_INSETS);
	const liveViewRef = React.useRef<Viewport>({ x: 0, y: 0, scale: 1 });
	liveViewRef.current = viewport;
	const flightRef = React.useRef<ReturnType<typeof viewportFlight> | null>(null);
	flightRef.current ??= viewportFlight({ apply: setViewport });
	React.useEffect(() => () => flightRef.current?.stop(), []);
	const moveView = React.useCallback((to: Viewport, clear: { x: number; y: number; width: number; height: number }, animate: boolean) => {
		if (animate) flightRef.current?.fly(liveViewRef.current, to, { x: clear.x + clear.width / 2, y: clear.y + clear.height / 2 });
		else {
			flightRef.current?.stop();
			setViewport(to);
		}
	}, []);
	const fitToView = React.useCallback(
		(target?: DiagramDoc, animate = false) => {
			const canvas = svgRef.current?.getBoundingClientRect();
			if (!canvas) return;
			const { nodes } = target ?? getDoc();
			if (nodes.length === 0) {
				setViewport(HOME_VIEW);
				return;
			}
			const boxes = nodes.map(nodeBounds);
			const left = Math.min(...boxes.map((box) => box.x)) - FIT_PADDING;
			const top = Math.min(...boxes.map((box) => box.y)) - FIT_PADDING;
			const width = Math.max(...boxes.map((box) => box.x + box.width)) + FIT_PADDING - left;
			const height = Math.max(...boxes.map((box) => box.y + box.height)) + FIT_PADDING - top;
			const clear = visibleRect(canvas.width, canvas.height, insetsRef.current);
			const scale = Math.min(clear.width / width, clear.height / height, FIT_MAX_SCALE);
			moveView(
				{
					scale: clampScale(scale),
					x: clear.x + (clear.width - width * scale) / 2 - left * scale,
					y: clear.y + (clear.height - height * scale) / 2 - top * scale
				},
				clear,
				animate
			);
		},
		[getDoc, moveView]
	);
	/** Brings a stretch of the drawing into the clear part of the canvas. */
	const frameRect = React.useCallback(
		(rect: Rect, options: { animate?: boolean; maxScale?: number } = {}) => {
			const canvas = svgRef.current?.getBoundingClientRect();
			if (!canvas || rect.width <= 0 || rect.height <= 0) return;
			const clear = visibleRect(canvas.width, canvas.height, insetsRef.current);
			const scale = clampScale(Math.min((clear.width - FRAME_PADDING * 2) / rect.width, (clear.height - FRAME_PADDING * 2) / rect.height, options.maxScale ?? FIT_MAX_SCALE));
			moveView({ scale, x: clear.x + clear.width / 2 - (rect.x + rect.width / 2) * scale, y: clear.y + clear.height / 2 - (rect.y + rect.height / 2) * scale }, clear, options.animate !== false);
		},
		[moveView]
	);

	// Come back to where this diagram was left, or frame it the first time.
	const hasFramedRef = React.useRef(false);
	React.useEffect(() => {
		if (loadState !== 'ready' || hasFramedRef.current || !svgRef.current) return;
		hasFramedRef.current = true;
		const remembered = readRememberedViewport(diagramId);
		if (remembered) setViewport(remembered);
		else fitToView();
	}, [diagramId, fitToView, loadState]);

	React.useEffect(() => {
		if (!hasFramedRef.current) return;
		const timer = window.setTimeout(() => rememberViewport(diagramId, viewport), VIEWPORT_SAVE_DELAY_MS);
		return () => window.clearTimeout(timer);
	}, [diagramId, viewport]);

	const zoomBy = React.useCallback((factor: number) => {
		const canvas = svgRef.current?.getBoundingClientRect();
		if (!canvas) return;
		setViewport((current) => {
			const scale = clampScale(current.scale * factor);
			const ratio = scale / current.scale;
			const centerX = canvas.width / 2;
			const centerY = canvas.height / 2;
			return { scale, x: centerX - (centerX - current.x) * ratio, y: centerY - (centerY - current.y) * ratio };
		});
	}, []);

	const viewportRef = React.useRef(viewport);
	React.useLayoutEffect(() => {
		viewportRef.current = viewport;
	}, [viewport]);

	const viewCenter = React.useCallback((): Point => {
		const canvas = svgRef.current?.getBoundingClientRect();
		const { current } = viewportRef;
		const centre = visibleCentre(canvas?.width ?? 800, canvas?.height ?? 600, insetsRef.current);
		return {
			x: (centre.x - current.x) / current.scale,
			y: (centre.y - current.y) / current.scale
		};
	}, []);

	const partCountRef = React.useRef<number | null>(null);
	React.useEffect(() => {
		if (loadState === 'loading') return;
		const count = doc.nodes.length;
		const before = partCountRef.current;
		partCountRef.current = count;
		if (before === null || count <= before) return;
		const hint = firstUseHint('first-component-drop');
		if (hint) showNotice(hint);
	}, [doc.nodes.length, loadState, showNotice]);

	const addAtCenter = (entry: PaletteEntry) => {
		const canvas = svgRef.current?.getBoundingClientRect();
		const node = placeWithoutOverlap(doc, createNode(entry, viewCenter()));
		const next = addPlacedPart(doc, node);
		apply(() => next);
		settlePlacedPlug(node, editor.amend);
		setSelection(selectNodes([node.id]));
		// A crowded canvas can push the new component out of sight.
		const left = node.x * viewport.scale + viewport.x;
		const top = node.y * viewport.scale + viewport.y;
		const isVisible =
			canvas &&
			left >= 0 &&
			top >= 0 &&
			left + node.width * viewport.scale <= canvas.width &&
			top + node.height * viewport.scale <= canvas.height;
		if (!isVisible) fitToView(next);
	};

	const armPlacing = React.useCallback((entry: PaletteEntry) => {
		setPlacing((current) => (current?.id === entry.id ? null : entry));
	}, []);
	const clearPlacing = React.useCallback(() => setPlacing(null), []);

	const placeImage = React.useCallback(
		(dataUrl: string, point: Point) => {
			const entry = catalogParts.find((candidate) => candidate.id === 'image');
			if (!entry) return;
			imageNode(entry, dataUrl, point)
				.then((node) => {
					apply((current) => addNode(current, node));
					setSelection(selectNodes([node.id]));
				})
				.catch((cause: Error) => showNotice(cause.message));
		},
		[apply, catalogParts, setSelection, showNotice]
	);

	const focusInspector = React.useCallback(() => {
		updateViewSettings({ rightPanelHidden: false });
		window.setTimeout(() => window.dispatchEvent(new CustomEvent('wireframe:focus-component-label')));
	}, []);

	const openDiagram = React.useCallback(
		(id: string) => {
			void navigate({ to: '/editor/$diagramId', params: { diagramId: id } });
		},
		[navigate]
	);

	const newDiagram = React.useCallback(() => {
		listDiagrams()
			.then((diagrams) => createDiagram(nextUntitledName(diagrams)))
			.then((record) => openDiagram(record.id))
			.catch((cause: Error) => showNotice(cause.message));
	}, [openDiagram, showNotice]);

	React.useEffect(() => {
		const onCalculator = (event: Event) => setDialog({ kind: 'calculator', slug: (event as CustomEvent<string>).detail });
		const onSaveComponent = (event: Event) => setDialog({ kind: 'saveComponent', nodeId: (event as CustomEvent<string>).detail });
		window.addEventListener('wireframe:open-calculator', onCalculator);
		window.addEventListener('wireframe:save-component', onSaveComponent);
		return () => {
			window.removeEventListener('wireframe:open-calculator', onCalculator);
			window.removeEventListener('wireframe:save-component', onSaveComponent);
		};
	}, []);

	const openChecks = () => {
		setSelection(EMPTY_SELECTION);
		updateViewSettings({ rightPanelHidden: false });
		setChecksOpen(true);
		setDialog({ kind: 'checks' });
	};

	// Selecting something else takes the checks off the panel.
	const hasSelection = selection.nodeIds.length + selection.wireIds.length > 0;
	React.useEffect(() => {
		if (hasSelection) setChecksOpen(false);
	}, [hasSelection]);

	const reveal = React.useCallback(
		(nodeIds: string[], wireIds: string[]) => {
			const canvas = svgRef.current?.getBoundingClientRect();
			const current = getDoc();
			const ends = new Set([...nodeIds, ...current.wires.filter((wire) => wireIds.includes(wire.id)).flatMap((wire) => [wire.sourceNodeId, wire.targetNodeId])]);
			const boxes = current.nodes.filter((node) => ends.has(node.id)).map(nodeBounds);
			if (!canvas || boxes.length === 0) return;
			setViewport((view_) => {
				const left = Math.min(...boxes.map((box) => box.x)) * view_.scale + view_.x;
				const top = Math.min(...boxes.map((box) => box.y)) * view_.scale + view_.y;
				const right = Math.max(...boxes.map((box) => box.x + box.width)) * view_.scale + view_.x;
				const bottom = Math.max(...boxes.map((box) => box.y + box.height)) * view_.scale + view_.y;
				if (left >= 0 && top >= 0 && right <= canvas.width && bottom <= canvas.height) return view_;
				return { ...view_, x: view_.x + canvas.width / 2 - (left + right) / 2, y: view_.y + canvas.height / 2 - (top + bottom) / 2 };
			});
		},
		[getDoc]
	);
	const locate = React.useCallback(
		(nodeIds: string[], wireIds: string[]) => {
			setSelection({ nodeIds, wireIds });
			reveal(nodeIds, wireIds);
		},
		[reveal, setSelection]
	);
	// Starting a blank diagram by hand gives up the tour, as dismissing the new-diagram choices does.
	const startedEmptyRef = React.useRef(false);
	const isEmptyDiagram = doc.nodes.length === 0;
	React.useEffect(() => {
		if (loadState === 'loading') return;
		if (isEmptyDiagram) {
			startedEmptyRef.current = true;
			return;
		}
		if (startedEmptyRef.current && !isTourOffered(diagramId)) forgoTour();
		startedEmptyRef.current = false;
	}, [loadState, isEmptyDiagram, diagramId]);

	const onTourSpotlight = React.useCallback(
		(spotlight: TourSpotlight | null) => {
			setTourSpotlight(spotlight);
			if (spotlight) reveal(spotlight.nodeIds, spotlight.wireIds);
		},
		[reveal]
	);

	const locateIssue = React.useCallback(
		(nodeIds: string[], wireIds: string[]) => {
			locate(nodeIds, wireIds);
			setHighlight({ nodeIds, wireIds });
			window.setTimeout(() => setHighlight(null), LOCATE_HIGHLIGHT_MS);
		},
		[locate]
	);
	const issueActions = issueActionsFor({ editor, openDialog: setDialog, onLocate: locateIssue, onHighlight: setHighlight, onNotice: showNotice });

	const ui: EditorUi = {
		notify: showNotice,
		zoomBy: (factor) => (isBoardLayout ? boardViewRef.current?.zoomBy(factor) : zoomBy(factor)),
		setZoom: (scale) => (isBoardLayout ? boardViewRef.current?.setZoom(scale) : zoomBy(scale / viewportRef.current.scale)),
		fitToView: (target) => (isBoardLayout ? boardViewRef.current?.fit() : fitToView(target)),
		resetView: () => (isBoardLayout ? boardViewRef.current?.reset() : setViewport(HOME_VIEW)),
		openDialog: (next) => {
			if (isBoardLayout && next.kind === 'export') boardViewRef.current?.openExport();
			else if (isBoardLayout && next.kind === 'shortcuts') boardViewRef.current?.openShortcuts();
			else setDialog(next);
		},
		isBoardLayout,
		setBoardLayout,
		openDiagram,
		newDiagram,
		stopSimulating: () => setIsSimulating(false),
		pasteParts: (parts: CopiedParts) => {
			const result = pasteParts(getDoc(), parts, viewCenter());
			apply(() => result.doc);
			setSelection(selectNodes(result.newNodeIds));
		},
		pasteImage: (dataUrl) => placeImage(dataUrl, viewCenter()),
		isSimulating,
		isSelectMode,
		setSelectMode: setIsSelectMode,
		cancelPlacing: () => {
			if (!placing) return false;
			setPlacing(null);
			return true;
		},
		focusInspector,
		openSchedules: (tab) => {
			if (isPhone) showNotice('Schedules and the bill of materials need a bigger screen.');
			else setSchedulesTab(tab);
		},
		restartTour: () => setTourRestart((current) => current + 1)
	};

	const baseContext: CommandContext = {
		editor,
		ui,
		nodeIds: selection.nodeIds,
		wireIds: selection.wireIds,
		fromMenu: false,
		point: null,
		event: null
	};
	const contextRef = React.useRef(baseContext);
	React.useLayoutEffect(() => {
		contextRef.current = baseContext;
	});
	const getContext = React.useCallback(() => contextRef.current, []);
	useEditorKeyboard(getContext);

	const runCommand = (id: string) => {
		const command = COMMANDS_BY_ID.get(id);
		if (command) command.run(baseContext);
	};

	const openCanvasMenu = React.useCallback((request: CanvasMenuRequest) => {
		const selected = contextRef.current.nodeIds.length === 0 ? contextRef.current.wireIds : [];
		if (request.type === 'wire' || request.type === 'wire-picker') {
			const wireIds = selected.includes(request.wireId)
				? [...selected.filter((id) => id !== request.wireId), request.wireId]
				: [...selected, request.wireId];
			setOpenMenu({ ...request, wireIds });
		} else {
			setOpenMenu({ ...request, wireIds: [] });
		}
	}, []);

	const runPill = (pill: NodePill, nodeId: string) => pill.run({ ...baseContext, nodeIds: [nodeId], fromMenu: true });

	const issues = React.useMemo(() => issuesFor(doc).issues, [doc]);
	const activeIssues = issues.filter((issue) => !issue.dismissed);
	const safetyCount = activeIssues.filter((issue) => issue.severity === 'safety').length;
	const issueLabel = (() => {
		const count = activeIssues.length;
		return `${count} ${count === 1 ? 'issue' : 'issues'}`;
	})();

	const changeStandard = React.useCallback(
		(installationStandard: StandardId) => {
			setDialog({
				kind: 'confirm',
				title: 'Switch standard?',
				body: 'Ampacity tables, validation rules, deratings and units change to match it. Per-wire overrides you have already set are preserved.',
				actions: [
					{
						label: 'Switch standard',
						variant: 'primary',
						run: () => apply((current) => withStandard(current, installationStandard))
					}
				]
			});
		},
		[apply]
	);

	const closeDialog = React.useCallback(() => setDialog(null), []);
	const [ring, setRing] = React.useState<{ id: number; nodeIds: string[] } | null>(null);
	const onRing = React.useCallback((nodeIds: string[]) => setRing({ id: Date.now(), nodeIds }), []);
	const framingRef = React.useRef<ReturnType<typeof useQuestionFraming> | null>(null);
	const onQuestionsBuilt = React.useCallback((built: DiagramDoc, wasEmpty: boolean) => framingRef.current?.onBuilt(built, wasEmpty), []);
	const onQuestionsFinished = React.useCallback(() => framingRef.current?.onFinished(), []);
	const questions = useDesignQuestions({ diagramId, editor, standard: standardOf(doc), loaded: loadState === 'ready', onBuilt: onQuestionsBuilt, onFinished: onQuestionsFinished, onSystemBuilt: resetChoices, onRing });
	insetsRef.current = questions.isOpen && !isPhone ? panelInsets({ panelWidth: QUESTIONS_PANEL_WIDTH, bottomChrome: 0 }) : NO_INSETS;
	const framing = useQuestionFraming({ nodes: doc.nodes, frame: frameRect, fitAll: fitToView, scope: questions.isOpen ? questions.scope : null });
	framingRef.current = framing;
	const openQuestions = questions.open;
	React.useEffect(() => {
		if (dialog?.kind !== 'questions') return;
		setDialog(null);
		openQuestions();
	}, [dialog, openQuestions]);
	const onZoomIn = React.useCallback(() => zoomBy(ZOOM_STEP), [zoomBy]);
	const onZoomOut = React.useCallback(() => zoomBy(1 / ZOOM_STEP), [zoomBy]);
	const onZoomChange = React.useCallback((scale: number) => zoomBy(scale / viewportRef.current.scale), [zoomBy]);
	const onReset = React.useCallback(() => setViewport(HOME_VIEW), []);
	const onFit = React.useCallback(() => fitToView(), [fitToView]);
	const onToggleSelect = React.useCallback(() => setIsSelectMode((current) => !current), []);
	const onShortcuts = React.useCallback(() => setDialog({ kind: 'shortcuts' }), []);

	if (loadState === 'loading') {
		return <p className="text-muted-foreground p-8 text-sm">Opening diagram…</p>;
	}
	if (loadState !== 'ready') {
		return (
			<div className="p-8">
				<p className="mb-3 font-medium">
					{loadState === 'missing' ? "This diagram doesn't exist in this browser." : "This diagram couldn't be opened."}
				</p>
				<Link to="/dashboard" className={buttonClass('secondary')}>
					Back to diagrams
				</Link>
			</div>
		);
	}

	const menuContext: CommandContext | null = openMenu
		? {
				...baseContext,
				fromMenu: true,
				point: openMenu.point,
				nodeIds: openMenu.type === 'node' ? [openMenu.nodeId] : [],
				wireIds: openMenu.wireIds
			}
		: null;
	const menuEntries =
		openMenu?.type === 'node'
			? NODE_MENU
			: openMenu?.type === 'wire'
				? WIRE_MENU
				: openMenu?.type === 'wire-picker'
					? WIRE_PICKER_MENU
					: CANVAS_MENU;

	return (
		<div className="flex h-dvh flex-col">
			<header className="border-border bg-card flex h-12 shrink-0 items-center gap-2 border-b px-3">
				<Link to="/dashboard" aria-label="Back to diagrams" className="shrink-0">
					<img src="/logo512.png" alt="" className="h-7 w-7" />
				</Link>
				<input
					aria-label="Diagram name"
					value={editor.name}
					onChange={(event) => editor.setName(event.target.value)}
					onFocus={() => {
						nameAtFocusRef.current = editor.name;
					}}
					onBlur={() => {
						const typed = editor.name;
						const previous = nameAtFocusRef.current;
						if (typed === previous) return;
						void listDiagrams().then((diagrams) => {
							if (!findNameClash(diagrams, typed, diagramId)) return;
							editor.setName(previous);
							showNotice(`You already have a diagram called "${typed}", so the name stays "${previous}".`);
						});
					}}
					className={cn(inputClass, 'min-w-0 border-transparent font-medium hover:border-[--color-border]', isPhone ? 'flex-1' : 'w-20 lg:w-48')}
				/>
				{isPhone ? null : (
					<DiagramSwitcher
						currentId={diagramId}
						onOpen={openDiagram}
						onBrowseAll={() => setDialog({ kind: 'open' })}
						onNew={() => runCommand('file.new')}
						onVersions={() => setDialog({ kind: 'versions' })}
						onRename={() => document.querySelector<HTMLInputElement>('[aria-label="Diagram name"]')?.select()}
					/>
				)}
				{isPhone ? null : <MenuBar menus={MENU_BAR} context={baseContext} />}
				<span
					role="status"
					className={cn('hidden shrink-0 text-xs xl:inline', editor.saveState === 'error' ? 'text-destructive' : 'text-muted-foreground')}
				>
					{SAVE_LABELS[editor.saveState]}
				</span>
				{isPhone ? (
					<Button variant="ghost" className="ml-auto shrink-0" aria-label="More actions" onClick={() => setPhoneSheet('more')}>
						⋯
					</Button>
				) : null}
				<div className={cn('ml-auto items-center gap-1', isPhone ? 'hidden' : 'flex')}>
					{doc.nodes.length > 0 ? (
						<Button
							variant="ghost"
							className={cn('hidden lg:inline-flex', safetyCount > 0 ? 'text-destructive font-medium' : 'text-muted-foreground')}
							title={safetyCount > 0 ? `${safetyCount} safety ${safetyCount === 1 ? 'issue' : 'issues'} to review` : 'Open the checks'}
							onClick={openChecks}
						>
							{activeIssues.length > 0 ? issueLabel : 'No issues'}
						</Button>
					) : null}
					<div role="group" aria-label="View" className="border-border flex rounded-md border">
						<Button variant={isBoardLayout ? 'ghost' : 'primary'} aria-pressed={!isBoardLayout} className="h-8 rounded-r-none px-2" onClick={() => setBoardLayout(false)}>
							Schematic
						</Button>
						<Button variant={isBoardLayout ? 'primary' : 'ghost'} aria-pressed={isBoardLayout} className="h-8 rounded-l-none px-2" title="Where each part goes on the real board" onClick={() => setBoardLayout(true)}>
							Board layout
						</Button>
					</div>
					<Button
						variant={isSimulating ? 'primary' : 'ghost'}
						aria-pressed={isSimulating}
						title="Show current flowing, and click parts to switch them"
						onClick={() => {
							setIsBoardLayout(false);
							setIsSimulating((current) => !current);
							setSelection(EMPTY_SELECTION);
						}}
					>
						Simulate
					</Button>
					<span aria-hidden className="bg-border mx-1 hidden h-5 w-px xl:block" />
					<Button className="hidden xl:inline-flex" onClick={() => runCommand('file.versions')}>Versions</Button>
					<Button className="hidden xl:inline-flex" onClick={() => runCommand('docs.costs')}>Parts and costs</Button>
					<Button variant="primary" onClick={() => runCommand('file.export')}>
						Export
					</Button>
				</div>
			</header>

			{editor.savedElsewhere ? (
				<div role="alert" className="border-border bg-card flex flex-wrap items-center gap-3 border-b px-4 py-2 text-sm">
					<p className="min-w-0 flex-1">
						<span className="font-medium">This diagram was saved in another tab.</span> Your unsaved changes here are not in that version.
						Saving is paused until you choose.
					</p>
					<Button onClick={() => editor.resolveSavedElsewhere('theirs')}>Use theirs</Button>
					<Button variant="primary" onClick={() => editor.resolveSavedElsewhere('keep')}>
						Keep my changes
					</Button>
				</div>
			) : null}

			{isBoardLayout ? (
				<React.Suspense fallback={<p className="text-muted-foreground flex flex-1 items-center justify-center text-sm">Loading Board Layout…</p>}>
					<div className="relative flex min-h-0 flex-1">
						<BoardLayoutView
							editor={editor}
							diagramId={diagramId}
							diagramName={editor.name}
							palette={palette}
							focus={boardFocus}
							onFocusHandled={clearBoardFocus}
							onNotice={showNotice}
							onShowInSchematic={showInSchematic}
							menuContext={baseContext}
							handleRef={boardViewRef}
						/>
						{notice ? (
							<p role="alert" className="bg-foreground text-background absolute bottom-14 left-1/2 max-w-lg -translate-x-1/2 rounded-md px-3 py-2 text-sm shadow-lg">
								{notice}
							</p>
						) : null}
					</div>
				</React.Suspense>
			) : (
			<div className="flex min-h-0 flex-1">
				{view.leftPanelHidden || isPhone || isSimulating ? null : paletteError ? (
					<p role="alert" className="text-destructive w-72 p-4 text-sm">
						{paletteError}
					</p>
				) : (
					<PalettePanel palette={palette} armedId={placing?.id ?? null} onAdd={armPlacing} onRemoveSaved={removeSavedPart} onBuild={(kind) => setDialog({ kind })} />
				)}
				<div className="flex min-w-0 flex-1 flex-col">
				<main className="relative min-h-0 min-w-0 flex-1">
					<DiagramCanvas
						spotlight={tourSpotlight}
						ring={ring}
						dimmedNodeIds={framing.dimmedNodeIds}
						reveal={framing.reveal}
						editor={editor}
						viewport={viewport}
						onViewportChange={setViewport}
						palette={palette}
						onNotice={showNotice}
						onSpliceWire={(wireId, point) => setDialog({ kind: 'splice', wireId, point })}
						svgRef={svgRef}
						energyFlow={energyFlow}
						onToggleNode={toggleNode}
						isSelectMode={isSelectMode}
						placing={placing}
						onPlaced={clearPlacing}
						onContextMenu={openCanvasMenu}
						onDropImage={placeImage}
						onRunPill={runPill}
						issues={issues}
						issueActions={issueActions}
						highlight={highlight}
					/>
					{isPhone ? null : <button
						type="button"
						aria-label={view.leftPanelHidden ? 'Show components panel' : 'Hide components panel'}
						title="Toggle left panel ([)"
						className="border-border bg-card hover:bg-muted absolute top-3 left-3 h-7 w-5 rounded border text-xs"
						onClick={() => updateViewSettings({ leftPanelHidden: !view.leftPanelHidden })}
					>
						{view.leftPanelHidden ? '›' : '‹'}
					</button>}
					{isPhone ? null : <button
						type="button"
						aria-label={view.rightPanelHidden ? 'Show properties panel' : 'Hide properties panel'}
						title="Toggle right panel (])"
						className="border-border bg-card hover:bg-muted absolute top-3 right-3 h-7 w-5 rounded border text-xs"
						onClick={() => updateViewSettings({ rightPanelHidden: !view.rightPanelHidden })}
					>
						{view.rightPanelHidden ? '‹' : '›'}
					</button>}
					{isPhone ? null : <QuickBar
						scale={viewport.scale}
						canUndo={editor.canUndo}
						canRedo={editor.canRedo}
						isSelectMode={isSelectMode}
						standard={standardOf(doc)}
						onUndo={editor.undo}
						onRedo={editor.redo}
						onZoomIn={onZoomIn}
						onZoomOut={onZoomOut}
						onZoomChange={onZoomChange}
						onReset={onReset}
						onFit={onFit}
						onToggleSelect={onToggleSelect}
						onShortcuts={onShortcuts}
						onStandardChange={changeStandard}
					/>}
					{placing ? (
						<div
							role="status"
							className="border-border bg-card absolute bottom-16 left-1/2 flex w-full max-w-xl -translate-x-1/2 items-center gap-4 rounded-md border p-3 shadow-lg"
						>
							<div className="min-w-0 flex-1">
								<p className="text-muted-foreground text-xs font-medium">Placing</p>
								<p className="truncate text-sm font-medium">{placing.label}</p>
								<p className="text-muted-foreground text-xs">
									{isPhone
										? 'Tap the canvas where it goes'
										: DRAWN_ENTRY_TYPES.has(placing.type)
											? 'Drag on the canvas to draw it, or click to place a default size.'
											: 'Click the canvas where you want it.'}
								</p>
							</div>
							<Button
								onClick={() => {
									addAtCenter(placing);
									setPlacing(null);
								}}
							>
								Place in view
							</Button>
							<Button variant="ghost" onClick={() => setPlacing(null)}>
								Cancel
							</Button>
						</div>
					) : null}
					{doc.notes?.length ? (
						<aside
							aria-label="Notes on this system"
							className="border-border bg-card absolute top-3 left-1/2 w-full max-w-lg -translate-x-1/2 rounded-md border p-3 text-sm shadow-lg"
						>
							<div className="mb-1 flex items-center justify-between">
								<h2 className="font-medium">Notes on this system</h2>
								<Button variant="ghost" className="h-7 px-2" onClick={() => apply(({ notes: _notes, ...current }) => current)}>
									Dismiss
								</Button>
							</div>
							<ul className="text-muted-foreground list-disc space-y-1 pl-4">
								{doc.notes.map((note) => (
									<li key={note}>{note}</li>
								))}
							</ul>
						</aside>
					) : null}
					{notice ? (
						<NoticeToast raised={isPhone}>
							{notice}
							{noticeAction ? (
								<button
									type="button"
									className="ml-3 font-medium underline"
									onClick={() => {
										noticeAction.run();
										setNotice(null);
										setNoticeAction(null);
									}}
								>
									{noticeAction.label}
								</button>
							) : null}
						</NoticeToast>
					) : null}
					{doc.nodes.length === 0 && !placing && !dialog && !isSimulating && !questions.isOpen ? (
						<NewDiagramHero onBrowse={() => setDialog({ kind: 'templates' })} onChoose={() => setDialog({ kind: 'templates', wizard: true })} onBuild={(buildType) => questions.start({ kind: 'build', buildType })} onDismiss={forgoTour} />
					) : null}
					<DesignQuestionsPanel questions={questions} />
					<TourPanel
						diagramId={diagramId}
						doc={doc}
						selection={selection}
						checksOpen={checksOpen}
						restartSignal={tourRestart}
						onOpenChecks={openChecks}
						onCloseChecks={() => setChecksOpen(false)}
						onSave={() => runCommand('file.save')}
						onSpotlight={onTourSpotlight}
					/>
				</main>
				</div>
				{isPhone ? null : isSimulating ? (
						<SimulationPanel flow={panelFlow} reference={referenceFlow} nodes={doc.nodes} choices={liveChoices} actions={simulationActions} />
					) : view.rightPanelHidden ? null : (
						<InspectorPanel editor={editor} onSavedPart={refreshSavedParts} onNotice={showNotice} onOpenDialog={setDialog} issueActions={issueActions} />
					)}
			</div>
			)}
			{schedulesTab && !isPhone && !isBoardLayout ? (
				<SchedulesDrawer
					editor={editor}
					name={editor.name}
					tab={schedulesTab}
					palette={palette}
					onTab={setSchedulesTab}
					onClose={() => setSchedulesTab(null)}
					onNotice={showNotice}
					onExport={(offered) => setDialog({ kind: 'export', step: 'schedules', offered })}
					onLocate={locate}
				/>
			) : null}

			{isPhone ? (
				<>
					{selection.nodeIds.length + selection.wireIds.length > 0 && !phoneSheet && !dialog ? (
						<PhonePeek
							kind={selection.nodeIds.length > 0 ? 'node' : 'wire'}
							label={selection.nodeIds.length > 1 ? `${selection.nodeIds.length} components` : selection.wireIds.length > 1 ? `${selection.wireIds.length} wires` : (doc.nodes.find((node) => node.id === selection.nodeIds[0])?.label ?? doc.wires.find((wire) => wire.id === selection.wireIds[0])?.cableTag ?? '')}
							onOpen={() => setPhoneSheet('inspector')}
							onDelete={() => runCommand('edit.delete')}
							onDismiss={() => setSelection(EMPTY_SELECTION)}
						/>
					) : null}
					{placing ? null : (
						<PhoneToolbar
							canUndo={editor.canUndo}
							canRedo={editor.canRedo}
							issueCount={activeIssues.length}
							safetyCount={safetyCount}
							onComponents={() => setPhoneSheet('palette')}
							onUndo={editor.undo}
							onRedo={editor.redo}
							onFit={onFit}
							onIssues={() => {
								setSelection(EMPTY_SELECTION);
								setChecksOpen(true);
								setPhoneSheet('inspector');
							}}
						/>
					)}
					{phoneSheet === 'palette' ? (
						<PhoneSheet title="Add a component" onClose={() => setPhoneSheet(null)}>
							<PalettePanel
								palette={palette}
								armedId={placing?.id ?? null}
								onAdd={(entry) => {
									armPlacing(entry);
									setPhoneSheet(null);
								}}
								onRemoveSaved={removeSavedPart}
							/>
						</PhoneSheet>
					) : null}
					{phoneSheet === 'inspector' ? (
						<PhoneSheet title={selection.nodeIds.length + selection.wireIds.length > 0 ? 'Properties' : 'System Checks'} onClose={() => setPhoneSheet(null)}>
							<InspectorPanel editor={editor} onSavedPart={refreshSavedParts} onNotice={showNotice} onOpenDialog={setDialog} issueActions={issueActions} />
						</PhoneSheet>
					) : null}
					{phoneSheet === 'more' ? <PhoneMoreSheet context={baseContext} onClose={() => setPhoneSheet(null)} onCalculators={() => void navigate({ to: '/calculators' })} /> : null}
				</>
			) : null}

			{openMenu && menuContext ? (
				<ContextMenu x={openMenu.clientX} y={openMenu.clientY} entries={menuEntries} context={menuContext} onClose={() => setOpenMenu(null)} />
			) : null}

			<EditorDialogs
				dialog={dialog}
				onClose={closeDialog}
				editor={editor}
				diagramId={diagramId}
				onNotice={showNotice}
				onOpenDiagram={openDiagram}
				onNewDiagram={newDiagram}
				palette={catalogParts}
				allParts={palette}
				onSavedPart={refreshSavedParts}
				viewCenter={viewCenter}
				fitToView={fitToView}
				openDialog={setDialog}
				issueActions={issueActions}
				onSystemBuilt={resetChoices}
			/>
		</div>
	);
}
