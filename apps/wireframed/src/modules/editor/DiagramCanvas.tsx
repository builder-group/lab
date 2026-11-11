import React from 'react';
import { usePinchZoom } from './touch';
import { loadComponentLibrary, loadedComponentLibrary, loadPalette, type PaletteEntry } from '@/modules/catalog';
import {
	addNode,
	addPlacedPart,
	applyCombOffer,
	applyParallelHint,
	parallelHintOffer,
	attachNodes,
	combOfferFor,
	combOfferWords,
	combPinOver,
	type CombOffer,
	type JointPlan,
	detachNode,
	findJointCandidate,
	jointRole,
	mateFaces,
	planWireJoint,
	moveLineEnd,
	movesTogether,
	withZoneContents,
	acLoomLegs,
	addWireBend,
	alignmentRefs,
	alignPositions,
	BOX_SELECT_MIN,
	bundleCorridor,
	bundleSpanPreview,
	bundlesOf,
	canOfferSeries,
	closestOnPath,
	connectAcLoom,
	connectPorts,
	createNode,
	dragLabelPlacement,
	drawOrder,
	expandGroups,
	findPort,
	fractionAlong,
	groupMembers,
	isBackgroundNode,
	moveBundleSegment,
	moveBundleSpan,
	moveNodes,
	movePort,
	moveWireCorner,
	moveWireSegment,
	nodeAspect,
	nodeBounds,
	nodesAndWiresInBox,
	parallelKey,
	pointerAngle,
	polylinePoints,
	portColor,
	portPlacementAt,
	RESIZE_CURSORS,
	resizeBox,
	resizeNode,
	rectFromPoints,
	rotationAtPointer,
	setLocked,
	setNodeRotation,
	shapeEdgeAt,
	snapToGrid,
	updateBundleSpec,
	updateNode,
	updateWire,
	wayFacesOf,
	wireColour,
	wireCorners,
	wireLayers,
	wireHandles,
	isLabelledByBundle,
	wireLabelSize,
	wireLabelText,
	wirePath,
	wirePaths,
	wireThickness,
	type Bundle,
	type AlignmentGuide,
	type AlignmentRefs,
	type DiagramDoc,
	type DiagramNode,
	type LabelPlacement,
	type Point,
	type Rect,
	type ResizeHandle,
	type WireHandle
} from '@/modules/diagram';
import {
	hasOwnLength,
	orthogonalPath,
	portAnchor,
	traceCircuits,
	type DiagramIssue,
	type EnergyFlow
} from '@/modules/engine';
import { useCanvasFades } from './useCanvasFades';
import { CanvasHighlightMarks, ChangedRings, GroupOutline, isWholeGroupSelected, NodeHandles, NodePills, SELECTION_COLOR } from './CanvasOverlays';
import { clearPreview, restoreLines, startWirePlans, type MovePreview } from './canvasPreview';
import { startLiveBundles } from './liveBundles';
import type { CanvasHighlight } from './issues';
import { firstUseHint } from './hints';
import { InlineTextEditor } from './InlineTextEditor';
import { settlePlacedPlug } from './placedPlug';
import { nodePills, type NodePill } from './menus';
import { portMoveHint, portTooltipText } from './portTooltip';
import type { IssueActions } from './ValidationPanel';
import { ValidationPins } from './ValidationPins';
import { NodeView } from './NodeView';
import { EMPTY_SELECTION, selectNodes, selectWires, toggled } from './selection';
import { ConfirmDialog } from './dialogs';
import type { DiagramEditor } from './useDiagramEditor';
import {
	isLabelVisible,
	sheetRect,
	sheetSizeAtPoint,
	updateViewSettings,
	useViewSettings
} from './viewSettings';
import { createWheelClassifier, wheelAction } from './wheel';
import { BundleOverlay, WireView, type WireFlow } from './WireLayer';

export interface Viewport {
	x: number;
	y: number;
	scale: number;
}

export const MIN_SCALE = 0.03;
export const MAX_SCALE = 3;
export const clampScale = (scale: number): number => Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale));

export const COMPONENT_DRAG_TYPE = 'application/x-wireframe-component';

const DRAG_THRESHOLD_PX = 4;
/** A fingertip wanders further than a mouse during a tap. */
const TOUCH_THRESHOLD_PX = 8;
const thresholdFor = (event: PointerEvent): number => (event.pointerType === 'touch' ? TOUCH_THRESHOLD_PX : DRAG_THRESHOLD_PX);
/** Holding a finger still stands in for a right click. */
const LONG_PRESS_MS = 500;
const LONG_PRESS_SLOP_PX = 8;
const DOUBLE_CLICK_MS = 400;
const PLACE_DRAG_MIN_PX = 10;
const DRAWN_TYPES = new Set(['area', 'rect', 'circle', 'triangle', 'line']);
const MIN_DRAWN_SIZE = 20;
const PICKER_MOVE_PX = 12;
const PILL_LINGER_MS = 300;

type Gesture =
	| { kind: 'lineEnd'; node: DiagramNode; end: 'start' | 'end'; last: Point | null }
	| { kind: 'pan'; startX: number; startY: number; origin: Viewport; moved: boolean; deselectOnClick: boolean }
	| { kind: 'box'; start: Point; additive: boolean }
	| { kind: 'lockedClick'; nodeId: string; startX: number; startY: number }
	| {
			kind: 'move';
			primaryId: string;
			/** Alt-drag: leaves its joint, and a zone leaves what's inside it. */
			isAlone: boolean;
			lead: DiagramNode;
			startClientX: number;
			startClientY: number;
			startPointer: Point;
			offset: Point;
			starts: Map<string, Point>;
			refs: AlignmentRefs;
			preview: MovePreview | null;
			last: Map<string, Point> | null;
	  }
	| { kind: 'segment'; wireId: string; handle: WireHandle; path: Point[]; last: number | null }
	| { kind: 'corner'; wireId: string; index: number; last: Point | null }
	| { kind: 'wireLabel'; wireId: string; start: DiagramDoc; last: number | null }
	| { kind: 'bundleSegment'; bundleId: string; segmentIndex: number; isHorizontal: boolean; last: number | null }
	| { kind: 'bundleSpan'; bundleId: string; end: 'start' | 'end'; corridor: Point[] | null; last: Point | null }
	| { kind: 'bundleLabel'; bundleId: string; spine: Point[]; last: number | null }
	| { kind: 'resize'; node: DiagramNode; handle: ResizeHandle; startPointer: Point; aspect: number | null; last: Rect | null }
	| { kind: 'rotate'; node: DiagramNode; startAngle: number; startRotation: number; last: number | null }
	| { kind: 'label'; node: DiagramNode; last: LabelPlacement | null }
	| { kind: 'port'; node: DiagramNode; portId: string; last: { side: 'top' | 'right' | 'bottom' | 'left'; offset: number } | null }
	| { kind: 'draw'; entry: PaletteEntry; start: Point; current: Point }
	| { kind: 'sheet' };

interface PendingPort {
	nodeId: string;
	portId: string;
	portType: string;
}

type PortRef = { nodeId: string; portId: string };

type JointPrompt = ({ kind: 'comb'; offer: CombOffer } | { kind: 'joint'; plan: Extract<JointPlan, { kind: 'prompt' }> }) & { from: PortRef; to: PortRef };

interface WireDraft extends PendingPort {
	to: Point;
	startX: number;
	startY: number;
	moved: boolean;
}

interface LongPress {
	x: number;
	y: number;
	timer: number;
}

interface Hover {
	nodeId: string | null;
	portId: string | null;
	wireId: string | null;
	point: Point | null;
}

const NO_HOVER: Hover = { nodeId: null, portId: null, wireId: null, point: null };

/** A button on a notice, such as "Allow series wiring". */
export interface NoticeAction {
	label: string;
	run: () => void;
}

export type CanvasMenuRequest =
	| { type: 'node'; nodeId: string; clientX: number; clientY: number; point: Point }
	| { type: 'wire' | 'wire-picker'; wireId: string; clientX: number; clientY: number; point: Point }
	| { type: 'canvas'; clientX: number; clientY: number; point: Point };

function nodeFromLabelPlacement(node: DiagramNode, placement: LabelPlacement): DiagramNode {
	const { labelOffset: _offset, labelPositionOverride: _position, ...data } = node.data;
	return { ...node, data: { ...data, ...placement } };
}

/** Everything a pointer does on the canvas. Drags draw straight to the DOM and commit once on release. */
export function DiagramCanvas(props: {
	editor: DiagramEditor;
	viewport: Viewport;
	onViewportChange: React.Dispatch<React.SetStateAction<Viewport>>;
	palette: PaletteEntry[];
	onNotice: (message: string, action?: NoticeAction) => void;
	onSpliceWire: (wireId: string, point: Point) => void;
	svgRef: React.RefObject<SVGSVGElement | null>;
	energyFlow: EnergyFlow | null;
	onToggleNode: (nodeId: string) => void;
	isSelectMode: boolean;
	placing: PaletteEntry | null;
	onPlaced: () => void;
	onContextMenu: (request: CanvasMenuRequest) => void;
	onDropImage: (dataUrl: string, point: Point) => void;
	onRunPill: (pill: NodePill, nodeId: string) => void;
	issues: DiagramIssue[];
	issueActions?: IssueActions;
	highlight?: CanvasHighlight | null;
	/** What the guided tour is pointing at. */
	spotlight?: { nodeIds: string[]; wireIds: string[] } | null;
	/** Appliances the questions just added. */
	ring?: { id: number; nodeIds: string[] } | null;
	/** Parts outside what the questions are about. */
	dimmedNodeIds?: Set<string>;
	/** Plays a first build's fade-in. */
	reveal?: { id: number } | null;
}) {
	const {
		editor,
		viewport,
		onViewportChange,
		palette,
		onNotice,
		onSpliceWire,
		svgRef,
		energyFlow,
		onToggleNode,
		isSelectMode,
		placing,
		onPlaced,
		onContextMenu,
		onDropImage,
		onRunPill,
		spotlight,
		issues,
		issueActions,
		highlight,
		ring,
		dimmedNodeIds,
		reveal
	} = props;
	const { doc, selection, setSelection, apply, previewDoc, finishGesture } = editor;
	useCanvasFades(svgRef, doc, dimmedNodeIds, reveal);
	const view = useViewSettings();
	const [highlightedWires, setHighlightedWires] = React.useState<string[]>([]);
	const [bundleDrag, setBundleDrag] = React.useState<{ bundleId: string; spine: Point[] } | null>(null);
	const [liveSpines, setLiveSpines] = React.useState<Map<string, Point[]> | null>(null);
	React.useEffect(() => {
		const handle = (event: Event) => setHighlightedWires((event as CustomEvent<string[]>).detail);
		window.addEventListener('wireframe:highlight-wires', handle);
		return () => window.removeEventListener('wireframe:highlight-wires', handle);
	}, []);

	const [wireDraft, setWireDraft] = React.useState<WireDraft | null>(null);
	// A port tapped without dragging waits for the port it should connect to.
	const [pendingPort, setPendingPort] = React.useState<PendingPort | null>(null);
	const [editingTextId, setEditingTextId] = React.useState<string | null>(null);
	const [jointPrompt, setJointPrompt] = React.useState<JointPrompt | null>(null);
	const finishWireRef = React.useRef<(from: PortRef, to: PortRef, asCable: boolean) => void>(() => undefined);
	const offeredStrandsRef = React.useRef(new Set<string>());
	const longPressRef = React.useRef<LongPress | null>(null);
	const [marquee, setMarquee] = React.useState<Rect | null>(null);
	const [guides, setGuides] = React.useState<AlignmentGuide[]>([]);
	const [hover, setHover] = React.useState<Hover>(NO_HOVER);
	const [overrides, setOverrides] = React.useState<Map<string, DiagramNode> | null>(null);
	const [isGesturing, setIsGesturing] = React.useState(false);
	const [isSpaceHeld, setIsSpaceHeld] = React.useState(false);
	const [drawnBox, setDrawnBox] = React.useState<{ type: string; start: Point; current: Point } | null>(null);
	const [resyncTick, setResyncTick] = React.useState(0);
	const [pillNodeId, setPillNodeId] = React.useState<string | null>(null);
	const isOverPillRef = React.useRef(false);

	const gestureRef = React.useRef<Gesture | null>(null);
	const focusedGroupRef = React.useRef<string | null>(null);
	const lastClickRef = React.useRef<{ nodeId: string; time: number } | null>(null);
	const resyncRef = React.useRef<{ preview: MovePreview | null; wireIds: string[] } | null>(null);
	const ghostRef = React.useRef<SVGRectElement>(null);
	const latestRef = React.useRef({ doc, viewport, wireDraft, pendingPort, selection, view, isSelectMode, placing, isSpaceHeld });
	React.useLayoutEffect(() => {
		latestRef.current = { doc, viewport, wireDraft, pendingPort, selection, view, isSelectMode, placing, isSpaceHeld };
	});

	const screenToWorld = React.useCallback(
		(clientX: number, clientY: number): Point => {
			const bounds = svgRef.current?.getBoundingClientRect();
			const { x, y, scale } = latestRef.current.viewport;
			return { x: (clientX - (bounds?.left ?? 0) - x) / scale, y: (clientY - (bounds?.top ?? 0) - y) / scale };
		},
		[svgRef]
	);

	const endGesture = React.useCallback(() => {
		gestureRef.current = null;
		setIsGesturing(false);
		setGuides([]);
		setOverrides(null);
		setDrawnBox(null);
	}, []);

	const previewMove = React.useCallback((gesture: Extract<Gesture, { kind: 'move' }>, positions: Map<string, Point>) => {
		const svg = svgRef.current;
		if (!svg) return;
		if (!gesture.preview) {
			const nodes = new Map<string, { element: Element | null; start: Point }>();
			const current = latestRef.current.doc;
			for (const id of positions.keys()) {
				const node = current.nodes.find((candidate) => candidate.id === id);
				if (node) nodes.set(id, { element: svg.querySelector(`[data-node-id="${id}"]`), start: { x: node.x, y: node.y } });
			}
			const moving = new Set(positions.keys());
			const bundles = startLiveBundles(current, moving);
			const overlays = bundles.whole.flatMap((bundle) => svg.querySelector(`[data-bundle-overlay="${bundle.id}"]`) ?? []);
			gesture.preview = { nodes, wires: startWirePlans(current, moving, svg), bundles, overlays };
			setIsGesturing(true);
		}
		const { preview } = gesture;
		let delta = { x: 0, y: 0 };
		for (const [id, position] of positions) {
			const entry = preview.nodes.get(id);
			if (!entry) continue;
			const dx = position.x - entry.start.x;
			const dy = position.y - entry.start.y;
			delta = { x: dx, y: dy };
			entry.element?.setAttribute('transform', `translate(${dx} ${dy})`);
		}
		for (const overlay of preview.overlays) overlay.setAttribute('transform', `translate(${delta.x} ${delta.y})`);
		const shapes = preview.bundles.step(positions);
		if (shapes) {
			const routes = new Map([...shapes.values()].flatMap((shape) => [...shape.midpoints]));
			for (const plan of preview.wires) {
				const route = routes.get(plan.id);
				if (!route) continue;
				plan.midpoints = route;
				plan.isReshaped = true;
			}
			if (preview.bundles.spinesMoved) setLiveSpines(new Map([...shapes].map(([id, shape]) => [id, shape.spine])));
		}
		for (const plan of preview.wires) {
			if (plan.moves === 'both' && !plan.isReshaped) {
				plan.group.setAttribute('transform', `translate(${delta.x} ${delta.y})`);
				continue;
			}
			const source = plan.moves !== 'target' ? { x: plan.source.x + delta.x, y: plan.source.y + delta.y } : plan.source;
			const target = plan.moves !== 'source' ? { x: plan.target.x + delta.x, y: plan.target.y + delta.y } : plan.target;
			const line = polylinePoints(orthogonalPath([source, ...plan.midpoints, target]));
			for (const element of plan.lines) element.setAttribute('points', line);
			for (const label of plan.labels) label.setAttribute('visibility', 'hidden');
		}
	}, [svgRef]);

	/** Redraws a single node's wires while it's being resized or turned, without touching the diagram. */
	const previewNode = React.useCallback(
		(node: DiagramNode) => {
			const svg = svgRef.current;
			const current = latestRef.current.doc;
			setOverrides(new Map([[node.id, node]]));
			if (!svg) return;
			for (const wire of current.wires) {
				if (wire.sourceNodeId !== node.id && wire.targetNodeId !== node.id) continue;
				const source = findPort(current, wire.sourceNodeId, wire.sourcePortId);
				const target = findPort(current, wire.targetNodeId, wire.targetPortId);
				if (!source || !target) continue;
				const from = portAnchor(source.node.id === node.id ? node : source.node, source.port).point;
				const to = portAnchor(target.node.id === node.id ? node : target.node, target.port).point;
				const line = polylinePoints(orthogonalPath([from, ...wire.midpoints, to]));
				svg.querySelectorAll(`[data-wire-id="${wire.id}"] [data-wire-line]`).forEach((element) => element.setAttribute('points', line));
			}
		},
		[svgRef]
	);

	const cancelGestureFirst = React.useRef<() => void>(() => undefined);
	usePinchZoom(
		svgRef,
		() => latestRef.current.viewport,
		onViewportChange,
		() => cancelGestureFirst.current(),
		clampScale
	);

	const cancelLongPress = React.useCallback(() => {
		if (longPressRef.current) window.clearTimeout(longPressRef.current.timer);
		longPressRef.current = null;
	}, []);

	const cancelGesture = React.useCallback((): boolean => {
		const gesture = gestureRef.current;
		cancelLongPress();
		const hadDraft = !!latestRef.current.wireDraft || !!latestRef.current.pendingPort;
		setWireDraft(null);
		setPendingPort(null);
		if (!gesture) return hadDraft;
		if (gesture.kind === 'move' && gesture.preview) {
			clearPreview(gesture.preview);
			restoreLines(gesture.preview.wires);
			setLiveSpines(null);
		}
		if (gesture.kind === 'resize' || gesture.kind === 'rotate' || gesture.kind === 'port') {
			resyncRef.current = { preview: null, wireIds: latestRef.current.doc.wires.map((wire) => wire.id) };
			setResyncTick((tick) => tick + 1);
		}
		if (gesture.kind === 'segment' || gesture.kind === 'corner') {
			resyncRef.current = { preview: null, wireIds: [gesture.wireId] };
			setResyncTick((tick) => tick + 1);
		}
		if (gesture.kind === 'bundleSegment' || gesture.kind === 'bundleSpan') setBundleDrag(null);
		if (gesture.kind === 'wireLabel') previewDoc(() => gesture.start);
		setMarquee(null);
		endGesture();
		return true;
	}, [cancelLongPress, endGesture, previewDoc]);

	React.useEffect(() => {
		const handleMove = (event: PointerEvent) => {
			const gesture = gestureRef.current;
			const press = longPressRef.current;
			if (press && (Math.abs(event.clientX - press.x) > LONG_PRESS_SLOP_PX || Math.abs(event.clientY - press.y) > LONG_PRESS_SLOP_PX)) cancelLongPress();
			if (latestRef.current.wireDraft) {
				const to = screenToWorld(event.clientX, event.clientY);
				setWireDraft((draft) => {
					if (!draft) return draft;
					const moved = draft.moved || Math.hypot(event.clientX - draft.startX, event.clientY - draft.startY) > thresholdFor(event);
					return { ...draft, to, moved };
				});
				return;
			}
			if (!gesture) return;
			switch (gesture.kind) {
				case 'pan': {
					if (
						Math.abs(event.clientX - gesture.startX) > thresholdFor(event) ||
						Math.abs(event.clientY - gesture.startY) > thresholdFor(event)
					) {
						gesture.moved = true;
					}
					onViewportChange({
						...gesture.origin,
						x: gesture.origin.x + event.clientX - gesture.startX,
						y: gesture.origin.y + event.clientY - gesture.startY
					});
					return;
				}
				case 'box':
					setMarquee(rectFromPoints(gesture.start, screenToWorld(event.clientX, event.clientY)));
					return;
				case 'move': {
					if (
						!gesture.preview &&
						Math.abs(event.clientX - gesture.startClientX) <= thresholdFor(event) &&
						Math.abs(event.clientY - gesture.startClientY) <= thresholdFor(event)
					) {
						return;
					}
					const pointer = screenToWorld(event.clientX, event.clientY);
					const positions = new Map<string, Point>();
					if (gesture.starts.size > 1) {
						const dx = snapToGrid(pointer.x - gesture.startPointer.x);
						const dy = snapToGrid(pointer.y - gesture.startPointer.y);
						for (const [id, start] of gesture.starts) positions.set(id, { x: start.x + dx, y: start.y + dy });
					} else {
						positions.set(gesture.primaryId, {
							x: snapToGrid(pointer.x - gesture.offset.x),
							y: snapToGrid(pointer.y - gesture.offset.y)
						});
					}
					const aligned = alignPositions(positions, gesture.lead, gesture.refs, latestRef.current.view.snapToComponents);
					gesture.last = aligned.positions;
					previewMove(gesture, aligned.positions);
					setGuides((current) => (JSON.stringify(current) === JSON.stringify(aligned.guides) ? current : aligned.guides));
					return;
				}
				case 'segment': {
					const pointer = screenToWorld(event.clientX, event.clientY);
					const value = snapToGrid(gesture.handle.orientation === 'horizontal' ? pointer.y : pointer.x);
					if (value === gesture.last) return;
					if (gesture.last === null) setIsGesturing(true);
					gesture.last = value;
					const moved = gesture.path.map((point, index) => {
						if (index !== gesture.handle.index && index !== gesture.handle.index + 1) return point;
						return gesture.handle.orientation === 'horizontal' ? { ...point, y: value } : { ...point, x: value };
					});
					const line = polylinePoints(moved);
					svgRef.current
						?.querySelectorAll(`[data-wire-id="${gesture.wireId}"] [data-wire-line]`)
						.forEach((element) => element.setAttribute('points', line));
					return;
				}
				case 'corner': {
					const pointer = screenToWorld(event.clientX, event.clientY);
					const position = { x: snapToGrid(pointer.x), y: snapToGrid(pointer.y) };
					if (gesture.last && gesture.last.x === position.x && gesture.last.y === position.y) return;
					if (gesture.last === null) setIsGesturing(true);
					gesture.last = position;
					const next = moveWireCorner(latestRef.current.doc, gesture.wireId, gesture.index, position);
					const moved = next.wires.find((wire) => wire.id === gesture.wireId);
					const path = moved && wirePath(next, moved);
					if (path) {
						const line = polylinePoints(path);
						svgRef.current?.querySelectorAll(`[data-wire-id="${gesture.wireId}"] [data-wire-line]`).forEach((element) => element.setAttribute('points', line));
					}
					return;
				}
				case 'wireLabel': {
					const path = wirePaths(gesture.start).get(gesture.wireId);
					if (!path) return;
					const fraction = fractionAlong(path, screenToWorld(event.clientX, event.clientY));
					gesture.last = fraction;
					previewDoc((current) => updateWire(current, gesture.wireId, { labelPosition: fraction }));
					return;
				}
				case 'bundleSegment': {
					const pointer = screenToWorld(event.clientX, event.clientY);
					const value = snapToGrid(gesture.isHorizontal ? pointer.y : pointer.x);
					gesture.last = value;
					const bundle = bundlesOf(latestRef.current.doc).get(gesture.bundleId);
					if (!bundle) return;
					setBundleDrag({
						bundleId: gesture.bundleId,
						spine: bundle.spec.spine.map((point, index) =>
							index !== gesture.segmentIndex && index !== gesture.segmentIndex + 1 ? point : gesture.isHorizontal ? { x: point.x, y: value } : { x: value, y: point.y }
						)
					});
					return;
				}
				case 'bundleSpan': {
					const pointer = screenToWorld(event.clientX, event.clientY);
					const snapped = { x: snapToGrid(pointer.x), y: snapToGrid(pointer.y) };
					gesture.last = snapped;
					const bundle = bundlesOf(latestRef.current.doc).get(gesture.bundleId);
					const preview = bundle && gesture.corridor ? bundleSpanPreview(gesture.corridor, bundle.spec.spine, gesture.end, snapped) : null;
					if (preview) setBundleDrag({ bundleId: gesture.bundleId, spine: preview });
					return;
				}
				case 'bundleLabel': {
					const fraction = fractionAlong(gesture.spine, screenToWorld(event.clientX, event.clientY));
					gesture.last = fraction;
					previewDoc((current) => updateBundleSpec(current, gesture.bundleId, { labelPosition: fraction }));
					return;
				}
				case 'lineEnd': {
					const pointer = screenToWorld(event.clientX, event.clientY);
					const to = { x: snapToGrid(pointer.x), y: snapToGrid(pointer.y) };
					gesture.last = to;
					previewNode({ ...gesture.node, ...moveLineEnd(gesture.node, gesture.end, to) });
					return;
				}
				case 'resize': {
					const pointer = screenToWorld(event.clientX, event.clientY);
					const { node } = gesture;
					const box = resizeBox(
						{ x: node.x, y: node.y, width: node.width, height: node.height },
						gesture.handle,
						Number(node.data.rotation ?? 0),
						{ x: pointer.x - gesture.startPointer.x, y: pointer.y - gesture.startPointer.y },
						gesture.aspect
					);
					gesture.last = box;
					previewNode({ ...node, ...box });
					return;
				}
				case 'rotate': {
					const pointer = screenToWorld(event.clientX, event.clientY);
					const rotation = rotationAtPointer(gesture.node, pointer, gesture.startAngle, gesture.startRotation, event.shiftKey);
					gesture.last = rotation;
					previewNode({ ...gesture.node, data: { ...gesture.node.data, rotation } });
					return;
				}
				case 'label': {
					const placement = dragLabelPlacement(
						gesture.node,
						screenToWorld(event.clientX, event.clientY),
						latestRef.current.viewport.scale
					);
					gesture.last = placement;
					setOverrides(new Map([[gesture.node.id, nodeFromLabelPlacement(gesture.node, placement)]]));
					return;
				}
				case 'port': {
					const placement = portPlacementAt(gesture.node, screenToWorld(event.clientX, event.clientY));
					gesture.last = placement;
					previewNode({
						...gesture.node,
						ports: gesture.node.ports.map((port) => (port.id === gesture.portId ? { ...port, ...placement } : port))
					});
					return;
				}
				case 'draw': {
					const pointer = screenToWorld(event.clientX, event.clientY);
					gesture.current = { x: snapToGrid(pointer.x), y: snapToGrid(pointer.y) };
					setDrawnBox({ type: gesture.entry.type, start: gesture.start, current: gesture.current });
					return;
				}
				case 'sheet': {
					const pointer = screenToWorld(event.clientX, event.clientY);
					const { sheetGuide } = latestRef.current.view;
					updateViewSettings({ sheetGuide: { ...sheetGuide, sizeWorld: sheetSizeAtPoint(sheetGuide, pointer.x, pointer.y) } });
					return;
				}
				default:
			}
		};

		const handleUp = (event: PointerEvent) => {
			cancelLongPress();
			const draft = latestRef.current.wireDraft;
			if (draft) {
				setWireDraft(null);
				const element = document.elementFromPoint(event.clientX, event.clientY);
				const portElement = element?.closest<SVGElement>('[data-port-id]');
				const nodeId = portElement?.dataset['nodeId'];
				const portId = portElement?.dataset['portId'];
				const isSamePort = nodeId === draft.nodeId && portId === draft.portId;
				if (isSamePort && !draft.moved) {
					setPendingPort({ nodeId: draft.nodeId, portId: draft.portId, portType: draft.portType });
					const portHint = firstUseHint('first-port-click');
					if (portHint) onNotice(portHint);
				} else if (nodeId && portId && !isSamePort) {
					const current = latestRef.current.doc;
					const from = combPinOver(current, { nodeId: draft.nodeId, portId: draft.portId });
					const to = combPinOver(current, { nodeId, portId });
					const result = connectPorts(current, from, to);
					if (result.ok) {
						const combOffer = result.isParallel ? null : combOfferFor(current, from, to);
						const plan = result.isParallel || combOffer ? null : planWireJoint(current, from, to);
						if (combOffer) setJointPrompt({ kind: 'comb', offer: combOffer, from, to });
						else if (plan?.kind === 'prompt') setJointPrompt({ kind: 'joint', plan, from, to });
						else if (plan?.kind === 'refused') onNotice(`${plan.title}. ${plan.description}`);
						else finishWire(from, to, plan?.kind === 'cable');
					} else {
						refuseConnection(current, draft, nodeId, portId, result.reason);
					}
				}
			}
			const gesture = gestureRef.current;
			if (!gesture) return;
			switch (gesture.kind) {
				case 'pan':
					if (!gesture.moved && gesture.deselectOnClick) setSelection(EMPTY_SELECTION);
					break;
				case 'box': {
					const area = rectFromPoints(gesture.start, screenToWorld(event.clientX, event.clientY));
					setMarquee(null);
					if (area.width > BOX_SELECT_MIN && area.height > BOX_SELECT_MIN) {
						const { selection: current, doc: currentDoc } = latestRef.current;
						const hits = nodesAndWiresInBox(currentDoc, area);
						setSelection(
							event.shiftKey
								? {
										nodeIds: [...new Set([...current.nodeIds, ...hits.nodeIds])],
										wireIds: [...new Set([...current.wireIds, ...hits.wireIds])]
									}
								: hits
						);
					}
					break;
				}
				case 'lockedClick':
					if (
						Math.abs(event.clientX - gesture.startX) <= thresholdFor(event) &&
						Math.abs(event.clientY - gesture.startY) <= thresholdFor(event)
					) {
						setSelection(selectNodes([gesture.nodeId]));
					}
					break;
				case 'move':
					if (gesture.preview) setLiveSpines(null);
					if (gesture.preview && gesture.last) {
						const positions = gesture.last;
						resyncRef.current = { preview: gesture.preview, wireIds: gesture.preview.wires.map((plan) => plan.id) };
						const { primaryId, isAlone } = gesture;
						let message: string | null = null;
						apply((current) => {
							const moved = moveNodes(current, positions);
							if (isAlone) {
								const left = detachNode(moved, primaryId);
								if (!left) return moved;
								message = left.message;
								return left.doc;
							}
							const candidate = findJointCandidate(moved, primaryId);
							if (!candidate) {
								// Dragged clear of its rail, a module comes off it.
								const before = moved.nodes.find((node) => node.id === primaryId);
								if (before && jointRole(before) === 'din-device' && before.data['attachedToId']) {
									const left = detachNode(moved, primaryId);
									if (left) {
										message = left.message;
										return left.doc;
									}
								}
								return moved;
							}
							if (candidate.refused) {
								message = candidate.refused;
								return moved;
							}
							const joined = attachNodes(moved, candidate);
							if (!joined) {
								message = 'No room on the rail for it. Make space, then drop it back on.';
								return moved;
							}
							message = joined.message;
							return joined.doc;
						});
						// `apply` runs its update when React gets to it, which is after this.
						window.setTimeout(() => {
							if (message) onNotice(message);
						});
					}
					break;
				case 'lineEnd':
					if (gesture.last) {
						const { node, end, last } = gesture;
						apply((current) => updateNode(current, node.id, moveLineEnd(node, end, last)));
					}
					break;
				case 'segment':
					if (gesture.last !== null) {
						const { wireId, handle, last } = gesture;
						resyncRef.current = { preview: null, wireIds: [wireId] };
						apply((current) => moveWireSegment(current, wireId, handle, last));
					}
					break;
				case 'corner':
					if (gesture.last) {
						const { wireId, index, last } = gesture;
						resyncRef.current = { preview: null, wireIds: [wireId] };
						apply((current) => moveWireCorner(current, wireId, index, last));
					}
					break;
				case 'wireLabel':
					if (gesture.last !== null) finishGesture(gesture.start);
					break;
				case 'bundleSegment': {
					setBundleDrag(null);
					if (gesture.last !== null) {
						const { bundleId, segmentIndex, last } = gesture;
						apply((current) => moveBundleSegment(current, bundleId, segmentIndex, last));
					}
					break;
				}
				case 'bundleSpan': {
					setBundleDrag(null);
					if (gesture.last) {
						const { bundleId, end, last } = gesture;
						apply((current) => moveBundleSpan(current, bundleId, end, last));
					}
					break;
				}
				case 'bundleLabel':
					if (gesture.last !== null) {
						const { bundleId, last } = gesture;
						apply((current) => updateBundleSpec(current, bundleId, { labelPosition: last }));
					}
					break;
				case 'resize':
					if (gesture.last) {
						const box = gesture.last;
						const { id } = gesture.node;
						resyncRef.current = { preview: null, wireIds: wireIdsOf(latestRef.current.doc, id) };
						apply((current) => resizeNode(current, id, box));
					}
					break;
				case 'rotate':
					if (gesture.last !== null) {
						const rotation = gesture.last;
						const { id } = gesture.node;
						resyncRef.current = { preview: null, wireIds: wireIdsOf(latestRef.current.doc, id) };
						apply((current) => setNodeRotation(current, id, rotation));
					}
					break;
				case 'label':
					if (gesture.last) {
						const placement = gesture.last;
						const { id } = gesture.node;
						apply((current) => {
							const node = current.nodes.find((candidate) => candidate.id === id);
							return node ? updateNode(current, id, { data: nodeFromLabelPlacement(node, placement).data }) : current;
						});
					}
					break;
				case 'port':
					if (gesture.last) {
						const placement = gesture.last;
						const { id } = gesture.node;
						const { portId } = gesture;
						resyncRef.current = { preview: null, wireIds: wireIdsOf(latestRef.current.doc, id) };
						apply((current) => movePort(current, id, portId, placement));
					}
					break;
				case 'draw':
					finishDrawing(gesture);
					break;
				default:
			}
			endGesture();
		};

		const refuseConnection = (current: DiagramDoc, draft: WireDraft, nodeId: string, portId: string, reason: string) => {
			const source = findPort(current, draft.nodeId, draft.portId);
			const target = findPort(current, nodeId, portId);
			if (source && target && canOfferSeries(source.port, target.port, source.node, target.node)) {
				onNotice('Series wiring is disabled for these components. Batteries and solar panels can be wired in series, but it must be enabled per component.', {
					label: 'Allow series wiring',
					run: () => {
						apply((latest) => {
							const allowed: DiagramDoc = {
								...latest,
								nodes: latest.nodes.map((node) => (node.id === draft.nodeId || node.id === nodeId ? { ...node, data: { ...node.data, seriesAllowed: true } } : node))
							};
							const connected = connectPorts(allowed, { nodeId: draft.nodeId, portId: draft.portId }, { nodeId, portId });
							return connected.ok ? connected.doc : allowed;
						});
					}
				});
				return;
			}
			onNotice(reason);
		};

		const finishWire = (from: PortRef, to: PortRef, asCable: boolean) => {
			const connected = connectPorts(latestRef.current.doc, from, to);
			if (!connected.ok) {
				onNotice(connected.reason);
				return;
			}
			const wire = asCable ? { ...connected.wire, connectionType: 'cable' as const } : connected.wire;
			const next = asCable ? { ...connected.doc, wires: connected.doc.wires.map((other) => (other.id === wire.id ? wire : other)) } : connected.doc;
			apply(() => next);
			setSelection(selectWires([wire.id]));
			if (connected.isParallel) onNotice('Added as parallel wire. Sized as ~1/N of the run current. Edit parallel wire count in Properties.');
			else offerAcLoom(next, wire);
			void offerParallelHint(next, wire.id);
		};
		finishWireRef.current = finishWire;

		const offerParallelHint = async (current: DiagramDoc, wireId: string) => {
			const wire = current.wires.find((candidate) => candidate.id === wireId);
			if (!wire) return;
			await Promise.all(
				[wire.sourceNodeId, wire.targetNodeId].map((nodeId) => {
					const node = current.nodes.find((candidate) => candidate.id === nodeId);
					return node?.modelId && !loadedComponentLibrary(node.componentId) ? loadComponentLibrary(node.componentId).catch(() => null) : null;
				})
			);
			const latest = latestRef.current.doc;
			const offer = parallelHintOffer(latest.wires.some((candidate) => candidate.id === wireId) ? latest : current, wireId, (componentId, modelId) => (modelId ? loadedComponentLibrary(componentId)?.models.find((model) => model.id === modelId) : undefined), offeredStrandsRef.current);
			if (!offer) return;
			offeredStrandsRef.current.add(offer.nodeId);
			onNotice(`${offer.name} recommends ${offer.count}× parallel conductors here.${offer.quote ? ` ${offer.quote}` : ''}`, {
				label: `Apply ${offer.count}×`,
				run: () => apply((doc) => applyParallelHint(doc, wireId, offer))
			});
		};

		const offerAcLoom = (current: DiagramDoc, wire: DiagramDoc['wires'][number]) => {
			const legs = acLoomLegs(current, wire);
			if (!legs) return;
			const count = legs.length + 1;
			const name = (type: string): string => (type === 'PE' ? 'E' : type);
			const firstType = findPort(current, wire.sourceNodeId, wire.sourcePortId)?.port.type ?? '';
			const rest = legs.map((leg) => name(leg.kind));
			const others = rest.length > 1 ? `${rest.slice(0, -1).join(', ')} and ${rest[rest.length - 1] as string}` : (rest[0] as string);
			onNotice(`${count === 3 ? 'Connect all three AC wires?' : `Connect all ${count} AC wires?`} ${name(firstType)} is connected. ${others} can run alongside as one loom.`, {
				label: `Connect all ${count}`,
				run: () => {
					const loom = connectAcLoom(latestRef.current.doc, wire.id);
					if (!loom) return;
					apply(() => loom.doc);
					onNotice(loom.bundled ? 'Connected L, N and E as a loom' : 'Connected L, N and E');
				}
			});
		};

		const finishDrawing = (gesture: Extract<Gesture, { kind: 'draw' }>) => {
			const { entry, start, current } = gesture;
			const dx = current.x - start.x;
			const dy = current.y - start.y;
			const { scale } = latestRef.current.viewport;
			let node = createNode(entry, start);
			if (Math.abs(dx) * scale >= PLACE_DRAG_MIN_PX || Math.abs(dy) * scale >= PLACE_DRAG_MIN_PX) {
				node =
					entry.type === 'line'
						? { ...node, x: start.x, y: start.y, width: Math.abs(dx), height: Math.abs(dy), data: { ...node.data, lineEndX: dx, lineEndY: dy } }
						: {
								...node,
								x: Math.min(start.x, current.x),
								y: Math.min(start.y, current.y),
								width: Math.max(MIN_DRAWN_SIZE, Math.abs(dx)),
								height: Math.max(MIN_DRAWN_SIZE, Math.abs(dy))
							};
			}
			apply((currentDoc) => addNode(currentDoc, node));
			setSelection(selectNodes([node.id]));
			onPlaced();
		};

		window.addEventListener('pointermove', handleMove);
		window.addEventListener('pointerup', handleUp);
		window.addEventListener('pointercancel', cancelGesture);
		return () => {
			window.removeEventListener('pointermove', handleMove);
			window.removeEventListener('pointerup', handleUp);
			window.removeEventListener('pointercancel', cancelGesture);
		};
	}, [apply, cancelGesture, cancelLongPress, endGesture, finishGesture, previewDoc, onNotice, onPlaced, onViewportChange, previewMove, previewNode, screenToWorld, setSelection, svgRef]);

	// Space held turns a left drag into a pan. Esc stops whatever gesture is under way.
	React.useEffect(() => {
		const isTyping = (target: EventTarget | null) =>
			target instanceof Element && (target.closest('input, select, textarea') !== null || (target as HTMLElement).isContentEditable);
		const handleDown = (event: KeyboardEvent) => {
			if (event.code === 'Space' && !event.repeat && !isTyping(event.target)) {
				event.preventDefault();
				setIsSpaceHeld(true);
			}
			if (event.key === 'Escape' && cancelGesture()) event.stopImmediatePropagation();
		};
		const handleUp = (event: KeyboardEvent) => {
			if (event.code === 'Space') setIsSpaceHeld(false);
		};
		const handleBlur = () => setIsSpaceHeld(false);
		window.addEventListener('keydown', handleDown, true);
		window.addEventListener('keyup', handleUp);
		window.addEventListener('blur', handleBlur);
		return () => {
			window.removeEventListener('keydown', handleDown, true);
			window.removeEventListener('keyup', handleUp);
			window.removeEventListener('blur', handleBlur);
		};
	}, [cancelGesture]);

	// React attaches wheel listeners as passive, which can't prevent page zoom.
	React.useEffect(() => {
		const svg = svgRef.current;
		if (!svg) return;
		const classify = createWheelClassifier();
		const handleWheel = (event: WheelEvent) => {
			event.preventDefault();
			const action = wheelAction(
				event as WheelEvent & { wheelDeltaY?: number },
				classify(event as WheelEvent & { wheelDeltaY?: number }),
				latestRef.current.view.wheelDevice
			);
			if (action.kind === 'pan') {
				onViewportChange((current) => ({ ...current, x: current.x - action.dx, y: current.y - action.dy }));
				return;
			}
			const bounds = svg.getBoundingClientRect();
			const pointerX = event.clientX - bounds.left;
			const pointerY = event.clientY - bounds.top;
			onViewportChange((current) => {
				const scale = clampScale(current.scale * action.factor);
				const ratio = scale / current.scale;
				return { scale, x: pointerX - (pointerX - current.x) * ratio, y: pointerY - (pointerY - current.y) * ratio };
			});
		};
		svg.addEventListener('wheel', handleWheel, { passive: false });
		return () => svg.removeEventListener('wheel', handleWheel);
	}, [onViewportChange, svgRef]);

	const startPan = (event: React.PointerEvent, deselectOnClick: boolean) => {
		gestureRef.current = {
			kind: 'pan',
			startX: event.clientX,
			startY: event.clientY,
			origin: viewport,
			moved: false,
			deselectOnClick
		};
	};

	const pressNode = (event: React.PointerEvent, node: DiagramNode) => {
		const { nodes } = doc;
		const now = event.timeStamp;
		const last = lastClickRef.current;
		let focused = focusedGroupRef.current;
		let justFocused = false;
		if (last && last.nodeId === node.id && now - last.time < DOUBLE_CLICK_MS) {
			lastClickRef.current = null;
			if (node.type === 'text' || node.type === 'area') {
				setEditingTextId(node.id);
				return;
			}
			const { groupId } = node.data;
			if (groupId && groupId !== focused && groupMembers(nodes, groupId).length >= 2) {
				focusedGroupRef.current = groupId;
				focused = groupId;
				justFocused = true;
			}
		} else {
			lastClickRef.current = { nodeId: node.id, time: now };
		}
		if (focused && !justFocused) {
			const stillInside =
				node.data.groupId === focused &&
				selection.nodeIds.some((id) => nodes.find((candidate) => candidate.id === id)?.data.groupId === focused);
			if (!stillInside) {
				focusedGroupRef.current = null;
				focused = null;
			}
		}
		if (node.data.locked === true) {
			gestureRef.current = { kind: 'lockedClick', nodeId: node.id, startX: event.clientX, startY: event.clientY };
			return;
		}
		const { groupId } = node.data;
		const members = groupId && groupId !== focused ? groupMembers(nodes, groupId) : [];
		const inGroup = members.length >= 2;
		const multi = selection.nodeIds.length > 1 ? selection.nodeIds : [];
		const picked = !justFocused && multi.includes(node.id) ? expandGroups(nodes, multi, focused) : inGroup ? members : [node.id];
		const isAlone = event.altKey;
		const dragged = isAlone ? picked : withZoneContents(doc, movesTogether(doc, picked));

		const starts = new Map<string, Point>();
		for (const id of dragged) {
			const candidate = nodes.find((other) => other.id === id);
			if (candidate) starts.set(id, { x: snapToGrid(candidate.x), y: snapToGrid(candidate.y) });
		}
		const pointer = screenToWorld(event.clientX, event.clientY);
		const leadId = dragged[0] ?? node.id;
		gestureRef.current = {
			kind: 'move',
			primaryId: node.id,
			isAlone,
			lead: nodes.find((candidate) => candidate.id === leadId) ?? node,
			startClientX: event.clientX,
			startClientY: event.clientY,
			startPointer: pointer,
			offset: { x: pointer.x - node.x, y: pointer.y - node.y },
			starts,
			refs: alignmentRefs(nodes, dragged),
			preview: null,
			last: null
		};

		if (event.shiftKey) {
			const base = expandGroups(nodes, selection.nodeIds, focused);
			const added = inGroup ? members : [node.id];
			const included = new Set(base);
			setSelection(
				selectNodes(
					added.every((id) => included.has(id))
						? base.filter((id) => !added.includes(id))
						: [...new Set([...base, ...added])]
				)
			);
		} else if (justFocused) {
			setSelection(selectNodes([node.id]));
		} else if (!multi.includes(node.id)) {
			setSelection(selectNodes(inGroup ? members : [node.id]));
		} else if (selection.wireIds.length > 0) {
			setSelection(selectNodes(multi));
		}
	};

	React.useLayoutEffect(() => {
		cancelGestureFirst.current = () => {
			cancelGesture();
		};
	}, [cancelGesture]);

	const handlePointerDown = (event: React.PointerEvent<SVGSVGElement>) => {
		(document.activeElement as HTMLElement | null)?.blur();
		if (event.button === 1 || (event.button === 0 && isSpaceHeld)) {
			event.preventDefault();
			startPan(event, false);
			return;
		}
		if (event.button !== 0) return;
		const target = event.target as Element;
		const pointer = screenToWorld(event.clientX, event.clientY);
		const pending = pendingPort;
		if (pending) setPendingPort(null);
		if (event.pointerType === 'touch' && !placing) {
			const { clientX, clientY } = event;
			cancelLongPress();
			longPressRef.current = {
				x: clientX,
				y: clientY,
				timer: window.setTimeout(() => {
					longPressRef.current = null;
					cancelGesture();
					openContextMenu(document.elementFromPoint(clientX, clientY) ?? target, clientX, clientY);
				}, LONG_PRESS_MS)
			};
		}

		if (placing) {
			const start = { x: snapToGrid(pointer.x), y: snapToGrid(pointer.y) };
			if (DRAWN_TYPES.has(placing.type)) {
				gestureRef.current = { kind: 'draw', entry: placing, start, current: start };
				setIsGesturing(true);
			} else {
				const node = createNode(placing, start);
				apply((current) => addPlacedPart(current, node));
				settlePlacedPlug(node, editor.amend);
				setSelection(selectNodes([node.id]));
				onPlaced();
			}
			return;
		}

		const lockToggle = target.closest<SVGElement>('[data-lock-toggle]')?.dataset['lockToggle'];
		if (lockToggle && !energyFlow) {
			apply((current) => setLocked(current, [lockToggle], 'toggle'));
			return;
		}

		if (target.closest('[data-sheet-handle]')) {
			gestureRef.current = { kind: 'sheet' };
			return;
		}

		const lineEndElement = target.closest<SVGElement>('[data-line-end]');
		const lineNode = lineEndElement ? doc.nodes.find((node) => node.id === lineEndElement.dataset['lineNode']) : undefined;
		if (lineEndElement && lineNode) {
			gestureRef.current = { kind: 'lineEnd', node: lineNode, end: lineEndElement.dataset['lineEnd'] as 'start' | 'end', last: null };
			setIsGesturing(true);
			return;
		}
		const rotateNodeId = target.closest<SVGElement>('[data-rotate-handle]')?.dataset['rotateHandle'];
		const rotating = rotateNodeId ? doc.nodes.find((node) => node.id === rotateNodeId) : undefined;
		if (rotating) {
			gestureRef.current = {
				kind: 'rotate',
				node: rotating,
				startAngle: pointerAngle(rotating, pointer),
				startRotation: Number(rotating.data.rotation ?? 0),
				last: null
			};
			setIsGesturing(true);
			return;
		}

		const resizeElement = target.closest<SVGElement>('[data-resize-handle]');
		const resizeHandle = resizeElement?.dataset['resizeHandle'] as ResizeHandle | undefined;
		const resizing = doc.nodes.find((node) => node.id === resizeElement?.dataset['resizeNode']);
		if (resizeHandle && resizing) {
			gestureRef.current = { kind: 'resize', node: resizing, handle: resizeHandle, startPointer: pointer, aspect: nodeAspect(resizing), last: null };
			setIsGesturing(true);
			return;
		}

		const portElement = target.closest<SVGElement>('[data-port-id]');
		const portNodeId = portElement?.dataset['nodeId'];
		const portId = portElement?.dataset['portId'];
		if (portNodeId && portId && !energyFlow) {
			const found = findPort(doc, portNodeId, portId);
			if (found && event.altKey) {
				if (found.node.data.locked !== true) {
					gestureRef.current = { kind: 'port', node: found.node, portId, last: null };
					setIsGesturing(true);
				}
				return;
			}
			if (!found) return;
			const tapped = { nodeId: portNodeId, portId, portType: found.port.type };
			const source = pending && !(pending.nodeId === portNodeId && pending.portId === portId) ? pending : tapped;
			setWireDraft({ ...source, to: pointer, startX: event.clientX, startY: event.clientY, moved: false });
			return;
		}

		const cornerIndex = target.closest<SVGElement>('[data-corner-index]')?.dataset['cornerIndex'];
		if (cornerIndex !== undefined && selectedWireHandles) {
			gestureRef.current = { kind: 'corner', wireId: selectedWireHandles.wireId, index: Number(cornerIndex), last: null };
			return;
		}

		const bundleElement = target.closest<SVGElement>('[data-bundle-id]');
		const bundle = bundleElement ? bundles.get(bundleElement.dataset['bundleId'] as string) : undefined;
		if (bundle && !energyFlow) {
			const { bundleHandle, bundleSegment, bundleChip } = bundleElement?.dataset ?? {};
			if (bundleHandle) {
				gestureRef.current = { kind: 'bundleSpan', bundleId: bundle.id, end: bundleHandle as 'start' | 'end', corridor: bundleCorridor(doc, bundle.id), last: null };
				return;
			}
			if (bundleSegment !== undefined) {
				const index = Number(bundleSegment);
				const start = bundle.spec.spine[index] as Point;
				const end = bundle.spec.spine[index + 1] as Point;
				gestureRef.current = { kind: 'bundleSegment', bundleId: bundle.id, segmentIndex: index, isHorizontal: Math.abs(end.x - start.x) >= Math.abs(end.y - start.y), last: null };
				return;
			}
			if (bundleChip !== undefined && selection.wireIds.length === bundle.wireIds.length && bundle.wireIds.every((id) => selection.wireIds.includes(id))) {
				gestureRef.current = { kind: 'bundleLabel', bundleId: bundle.id, spine: bundle.spec.spine, last: null };
				return;
			}
			setSelection(selectWires(bundle.wireIds));
			return;
		}

		const handleIndex = target.closest<SVGElement>('[data-handle-index]')?.dataset['handleIndex'];
		if (handleIndex !== undefined && selectedWireHandles) {
			const handle = selectedWireHandles.handles.find((candidate) => String(candidate.index) === handleIndex);
			if (handle) {
				gestureRef.current = { kind: 'segment', wireId: selectedWireHandles.wireId, handle, path: selectedWireHandles.path, last: null };
				return;
			}
		}

		const wireId = target.closest<SVGElement>('[data-wire-id]')?.dataset['wireId'];
		if (wireId) {
			if (event.shiftKey) {
				setSelection(selectWires(toggled(selection.wireIds, wireId)));
				return;
			}
			if (event.altKey && !energyFlow) {
				if (target.closest('[data-wire-label]')) {
					gestureRef.current = { kind: 'wireLabel', wireId, start: doc, last: null };
					return;
				}
				const next = addWireBend(doc, wireId, pointer);
				if (next) apply(() => next);
				return;
			}
			if ((event.metaKey || event.ctrlKey) && !energyFlow) {
				setSelection(selectWires([wireId]));
				onSpliceWire(wireId, pointer);
				return;
			}
			setSelection(selectWires([wireId]));
			return;
		}

		const nodeId = target.closest<SVGElement>('[data-node-id]')?.dataset['nodeId'];
		if (nodeId && energyFlow) {
			// While simulating, clicking a part works its switch instead of selecting it.
			onToggleNode(nodeId);
			return;
		}
		const node = doc.nodes.find((candidate) => candidate.id === nodeId);
		if (node) {
			const edge = shapeEdgeAt(node, pointer);
			if (edge) {
				gestureRef.current = { kind: 'resize', node, handle: edge, startPointer: pointer, aspect: nodeAspect(node), last: null };
				setSelection(selectNodes([node.id]));
				setIsGesturing(true);
				return;
			}
			if (event.altKey && target.closest('[data-node-label]') && node.data.locked !== true) {
				gestureRef.current = { kind: 'label', node, last: null };
				return;
			}
			pressNode(event, node);
			return;
		}

		focusedGroupRef.current = null;
		if (event.shiftKey || isSelectMode) {
			if (!event.shiftKey) setSelection(EMPTY_SELECTION);
			gestureRef.current = { kind: 'box', start: pointer, additive: event.shiftKey };
			return;
		}
		startPan(event, true);
	};

	const handlePointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
		const svg = svgRef.current;
		if (placing && ghostRef.current) {
			const pointer = screenToWorld(event.clientX, event.clientY);
			ghostRef.current.setAttribute('x', String(snapToGrid(pointer.x - placing.width / 2)));
			ghostRef.current.setAttribute('y', String(snapToGrid(pointer.y - placing.height / 2)));
		}
		if (gestureRef.current || wireDraft || !svg) return;
		const target = event.target as Element;
		const portElement = target.closest<SVGElement>('[data-port-id]');
		const nodeId = portElement?.dataset['nodeId'] ?? target.closest<SVGElement>('[data-node-id]')?.dataset['nodeId'] ?? null;
		const portId = portElement?.dataset['portId'] ?? null;
		const wireId = nodeId ? null : (target.closest<SVGElement>('[data-wire-id]')?.dataset['wireId'] ?? null);
		const pointer = screenToWorld(event.clientX, event.clientY);
		setHover((current) => {
			const samePlace =
				current.nodeId === nodeId && current.portId === portId && current.wireId === wireId;
			if (samePlace && (!wireId || (current.point && Math.hypot(current.point.x - pointer.x, current.point.y - pointer.y) * viewport.scale < PICKER_MOVE_PX))) {
				return current;
			}
			return { nodeId, portId, wireId, point: wireId ? pointer : null };
		});
		const node = nodeId && !portId ? doc.nodes.find((candidate) => candidate.id === nodeId) : undefined;
		const edge = node ? shapeEdgeAt(node, pointer) : null;
		if (edge) svg.style.cursor = RESIZE_CURSORS[edge];
		else if (event.altKey && target.closest('[data-node-label]')) svg.style.cursor = 'move';
		else if (event.altKey && portId) svg.style.cursor = 'move';
		else svg.style.removeProperty('cursor');
	};

	const openContextMenu = (target: Element, clientX: number, clientY: number) => {
		if (energyFlow) return;
		const point = screenToWorld(clientX, clientY);
		const current = latestRef.current.selection;
		const nodeId = target.closest<SVGElement>('[data-node-id]')?.dataset['nodeId'];
		if (nodeId) {
			if (!current.nodeIds.includes(nodeId)) setSelection(selectNodes([nodeId]));
			onContextMenu({ type: 'node', nodeId, clientX, clientY, point });
			const menuHint = firstUseHint('first-right-click');
			if (menuHint) onNotice(menuHint);
			return;
		}
		// A selected wire's drag handles sit on top of it, and they're part of the wire.
		const handleWireId = target.closest('[data-handle-index]') ? current.wireIds[0] : undefined;
		const wireId = target.closest<SVGElement>('[data-wire-id]')?.dataset['wireId'] ?? handleWireId;
		if (wireId) {
			setSelection(selectWires(current.wireIds.includes(wireId) ? current.wireIds : [...current.wireIds, wireId]));
			onContextMenu({ type: 'wire', wireId, clientX, clientY, point });
			return;
		}
		onContextMenu({ type: 'canvas', clientX, clientY, point });
	};

	const handleContextMenu = (event: React.MouseEvent<SVGSVGElement>) => {
		event.preventDefault();
		// A finger's long press has its own timer, so the browser's own menu event is ignored.
		if ((event.nativeEvent as PointerEvent).pointerType === 'touch') return;
		openContextMenu(event.target as Element, event.clientX, event.clientY);
	};

	const handleDrop = (event: React.DragEvent<SVGSVGElement>) => {
		event.preventDefault();
		const point = screenToWorld(event.clientX, event.clientY);
		const image = [...event.dataTransfer.files].find((file) => file.type.startsWith('image/'));
		if (image) {
			const reader = new FileReader();
			reader.onload = () => {
				if (typeof reader.result === 'string') onDropImage(reader.result, { x: snapToGrid(point.x), y: snapToGrid(point.y) });
			};
			reader.readAsDataURL(image);
			return;
		}
		const componentId = event.dataTransfer.getData(COMPONENT_DRAG_TYPE);
		const entry = palette.find((candidate) => candidate.id === componentId);
		if (!entry) return;
		const node = createNode(entry, point);
		apply((current) => addPlacedPart(current, node));
		settlePlacedPlug(node, editor.amend);
		setSelection(selectNodes([node.id]));
	};

	const paths = React.useMemo(() => wirePaths(doc), [doc]);

	const wireLabels = React.useMemo(() => {
		const measured = new Set<string>();
		if (view.showWireLabels && doc.wires.some(hasOwnLength)) {
			try {
				for (const run of traceCircuits(doc)) {
					if (run.wireIds.some((id) => doc.wires.some((wire) => wire.id === id && hasOwnLength(wire)))) for (const id of run.wireIds) measured.add(id);
				}
			} catch {
				// Labels fall back to each cable's own length.
			}
		}
		return new Map(doc.wires.map((wire) => [wire.id, wireLabelText(wire, view.wireLengthLabel, measured.has(wire.id))]));
	}, [doc, view.showWireLabels, view.wireLengthLabel]);

	const bundles = React.useMemo(() => bundlesOf(doc), [doc]);

	const wires = React.useMemo(() => {
		return doc.wires.flatMap((wire, index) => {
			const points = paths.get(wire.id);
			const source = findPort(doc, wire.sourceNodeId, wire.sourcePortId);
			return points && source ? [{ wire, points, index, color: wireColour(doc, wire), thickness: wireThickness(doc, wire), layers: wireLayers(doc, wire) }] : [];
		});
	}, [doc, paths]);

	// A drag draws straight on the DOM. Once the committed diagram has rendered, hand back to React.
	React.useLayoutEffect(() => {
		const pending = resyncRef.current;
		if (!pending) return;
		resyncRef.current = null;
		if (pending.preview) clearPreview(pending.preview);
		const svg = svgRef.current;
		if (!svg) return;
		for (const id of pending.wireIds) {
			const points = paths.get(id);
			if (!points) continue;
			const line = polylinePoints(points);
			svg.querySelectorAll(`[data-wire-id="${id}"] [data-wire-line]`).forEach((element) => element.setAttribute('points', line));
		}
	}, [paths, resyncTick, svgRef]);

	const bundleColourOf = React.useCallback(
		(wireId: string) => {
			const wire = doc.wires.find((candidate) => candidate.id === wireId);
			return wire ? wireColour(doc, wire) : 'hsl(215 25% 25%)';
		},
		[doc]
	);

	const selectedWireHandles = React.useMemo(() => {
		if (selection.wireIds.length !== 1 || energyFlow) return null;
		const wire = doc.wires.find((candidate) => candidate.id === selection.wireIds[0]);
		if (!wire || wire.bundleId) return null;
		const path = wirePath(doc, wire);
		return path ? { wireId: wire.id, path, handles: wireHandles(path), corners: wireCorners(path) } : null;
	}, [doc, energyFlow, selection.wireIds]);

	const wireFlow = React.useMemo(() => {
		const flows = new Map<string, WireFlow>();
		for (const edge of energyFlow?.edges ?? []) {
			let current = edge.fromNodeId;
			for (const wireId of edge.wireIds) {
				const wire = doc.wires.find((candidate) => candidate.id === wireId);
				if (!wire) continue;
				const runsForward = wire.sourceNodeId === current;
				current = runsForward ? wire.targetNodeId : wire.sourceNodeId;
				const backwards = edge.flow === 'reverse' ? runsForward : !runsForward;
				flows.set(wireId, { live: edge.live, amps: edge.amps, backwards });
			}
		}
		return flows;
	}, [doc.wires, energyFlow]);

	const nodeFlow = React.useMemo(() => new Map(energyFlow?.nodes.map((node) => [node.id, node])), [energyFlow]);

	const wayFaces = React.useMemo(() => new Map([...wayFacesOf(doc)].map(([id, face]) => [id, JSON.stringify(face)])), [doc]);
	const wiredPorts = React.useMemo(() => {
		const ports = new Map<string, Set<string>>();
		const add = (nodeId: string, portId: string) => {
			const set = ports.get(nodeId) ?? new Set<string>();
			set.add(portId);
			ports.set(nodeId, set);
		};
		for (const wire of doc.wires) {
			add(wire.sourceNodeId, wire.sourcePortId);
			add(wire.targetNodeId, wire.targetPortId);
		}
		return new Map([...ports].map(([id, set]) => [id, [...set].sort().join(',')]));
	}, [doc.wires]);

	const { background, foreground } = React.useMemo(() => {
		const ordered = drawOrder(doc.nodes);
		return {
			background: ordered.filter(isBackgroundNode),
			foreground: ordered.filter((node) => !isBackgroundNode(node))
		};
	}, [doc.nodes]);

	const draftPath = React.useMemo(() => {
		if (!wireDraft) return null;
		const source = findPort(doc, wireDraft.nodeId, wireDraft.portId);
		if (!source) return null;
		return orthogonalPath([portAnchor(source.node, source.port).point, wireDraft.to]);
	}, [doc, wireDraft]);

	const selectedSet = React.useMemo(() => new Set(selection.nodeIds), [selection.nodeIds]);
	// Parallel conductors act as one, so they light up as one.
	const selectedWireSet = React.useMemo(() => {
		const keys = new Set(doc.wires.filter((wire) => selection.wireIds.includes(wire.id)).map(parallelKey));
		return new Set([...selection.wireIds, ...highlightedWires, ...doc.wires.filter((wire) => keys.has(parallelKey(wire))).map((wire) => wire.id)]);
	}, [doc.wires, highlightedWires, selection.wireIds]);

	// Panning, guides and the box redraw the canvas on every pointer move. These lists only change with what they show.
	const pendingAnchor = React.useMemo(() => {
		if (!pendingPort) return null;
		const source = findPort(doc, pendingPort.nodeId, pendingPort.portId);
		return source ? portAnchor(source.node, source.port).point : null;
	}, [doc, pendingPort]);
	const draftPortType = wireDraft?.portType ?? pendingPort?.portType ?? null;
	const [backgroundViews, foregroundViews] = React.useMemo(() => {
	const renderNode = (stored: DiagramNode) => {
		const node = overrides?.get(stored.id) ?? stored;
		const isSelected = selectedSet.has(node.id);
		const isHovered = hover.nodeId === node.id;
		return (
			<NodeView
				key={node.id}
				node={node.id === editingTextId ? { ...node, label: '' } : node}
				isSelected={isSelected}
				isNameVisible={isLabelVisible(view.componentNameMode, isHovered, isSelected)}
				isSpecsVisible={isLabelVisible(view.componentSpecsMode, isHovered, isSelected)}
				draftPortType={draftPortType}
				power={nodeFlow.get(node.id)?.power ?? null}
				amps={nodeFlow.get(node.id)?.amps ?? null}
				state={nodeFlow.get(node.id)?.state ?? null}
				portRadius={view.portRadius}
				portLabelStyle={view.portLabelStyle}
				showWiredPortLabels={view.showWiredPortLabels}
				wiredPorts={wiredPorts.get(node.id) ?? ''}
				wayFace={wayFaces.get(node.id)}
			/>
		);
	};
		return [background.map(renderNode), foreground.map(renderNode)];
	}, [background, draftPortType, editingTextId, foreground, hover.nodeId, nodeFlow, overrides, selectedSet, view.componentNameMode, view.componentSpecsMode, view.portLabelStyle, view.portRadius, view.showWiredPortLabels, wiredPorts]);

	const wireViews = React.useMemo(
		() =>
			wires.map(({ wire, points, color, thickness, layers, index }) => {
						const flow = wireFlow.get(wire.id);
						const isFlowing = !!flow?.live && (flow.amps ?? 0) > 0;
						const label = energyFlow
							? isFlowing
								? `${(flow?.amps ?? 0).toFixed(1)} A`
								: ''
							: view.showWireLabels && !isLabelledByBundle(wire, bundles)
								? (wireLabels.get(wire.id) ?? '')
								: '';
						return (
							<WireView
								key={wire.id}
								wire={wire}
								points={points}
								color={color}
								thickness={thickness}
								layers={layers}
								index={index}
								label={label}
								fontSize={wireLabelSize(wire, view.wireLabelFontSize)}
								cableNumber={!energyFlow && (view.showWireNumbers || doc.settings?.showCableTags) ? (wire.cableTag ?? null) : null}
								isSelected={selectedWireSet.has(wire.id)}
								isHovered={hover.wireId === wire.id}
								isSimulating={!!energyFlow}
								flow={flow}
							/>
						);
					}),
		[bundles, doc.settings?.showCableTags, energyFlow, hover.wireId, selectedWireSet, view.showWireLabels, view.showWireNumbers, view.wireLabelFontSize, wireFlow, wireLabels, wires]
	);

	const singleSelected = selection.nodeIds.length === 1 ? doc.nodes.find((node) => node.id === selection.nodeIds[0]) : undefined;
	const handleNode = singleSelected && !energyFlow ? (overrides?.get(singleSelected.id) ?? singleSelected) : undefined;
	const showHandles = !!handleNode && !(isGesturing && !overrides);

	const hoveredNode = hover.nodeId ? doc.nodes.find((node) => node.id === hover.nodeId) : undefined;
	// The pills sit a little way off the node, so they outlast the hover long enough to reach them.
	React.useEffect(() => {
		if (hover.nodeId) {
			setPillNodeId(hover.nodeId);
			return;
		}
		const timer = window.setTimeout(() => {
			if (!isOverPillRef.current) setPillNodeId(null);
		}, PILL_LINGER_MS);
		return () => window.clearTimeout(timer);
	}, [hover.nodeId]);
	const pillHovered = pillNodeId ? doc.nodes.find((node) => node.id === pillNodeId) : undefined;
	const pillNode = !isGesturing && !energyFlow ? ((view.hoverShowsActions ? pillHovered : undefined) ?? singleSelected) : undefined;
	const pills = pillNode ? nodePills(pillNode) : [];
	const toScreen = (point: Point): Point => ({ x: point.x * viewport.scale + viewport.x, y: point.y * viewport.scale + viewport.y });
	const editingNode = editingTextId ? doc.nodes.find((node) => node.id === editingTextId) : undefined;

	const hoveredPort = hover.nodeId && hover.portId && !wireDraft && !isGesturing ? findPort(doc, hover.nodeId, hover.portId) : null;
	const moveHint = hoveredPort ? portMoveHint() : null;

	const pickerWire = !isGesturing && !wireDraft && !energyFlow && !placing && hover.wireId && hover.point ? hover.wireId : null;
	const pickerPoint = React.useMemo(() => {
		if (!pickerWire || !hover.point) return null;
		const path = paths.get(pickerWire);
		return path ? (closestOnPath(path, hover.point)?.point ?? null) : null;
	}, [hover.point, paths, pickerWire]);

	const sheet = view.sheetGuide.visible ? sheetRect(view.sheetGuide) : null;

	const [hoverDescription, setHoverDescription] = React.useState<{ id: string; title: string; description: string } | null>(null);
	const describedComponent = view.showComponentTooltips && !isGesturing ? (hoveredNode?.componentId ?? null) : null;
	React.useEffect(() => {
		if (!describedComponent) return;
		let cancelled = false;
		loadComponentLibrary(describedComponent)
			.then((library) => {
				if (!cancelled) setHoverDescription({ id: describedComponent, title: library.title, description: library.description });
			})
			.catch(() => {
				if (!cancelled) setHoverDescription(null);
			});
		return () => {
			cancelled = true;
		};
	}, [describedComponent]);

	const cursorClass = placing
		? 'cursor-crosshair'
		: isSpaceHeld
			? 'cursor-grab active:cursor-grabbing'
			: isSelectMode
				? 'cursor-default'
				: 'cursor-grab active:cursor-grabbing';

	return (
		<div className="relative h-full w-full overflow-hidden">
			<svg
				ref={svgRef}
				role="application"
				aria-label="Diagram canvas"
				className={`bg-background h-full w-full touch-none select-none ${cursorClass}`}
				onPointerDown={handlePointerDown}
				onPointerMove={handlePointerMove}
				onPointerLeave={() => setHover((current) => (current === NO_HOVER ? current : current.wireId ? current : NO_HOVER))}
				onContextMenu={handleContextMenu}
				onDragOver={(event) => {
					event.preventDefault();
					event.dataTransfer.dropEffect = 'copy';
				}}
				onDrop={handleDrop}
			>
				<defs>
					<pattern
						id="canvas-grid"
						width={25 * viewport.scale}
						height={25 * viewport.scale}
						x={viewport.x}
						y={viewport.y}
						patternUnits="userSpaceOnUse"
					>
						<circle cx={1} cy={1} r={1} fill="hsl(214 20% 82%)" />
					</pattern>
				</defs>
				<rect width="100%" height="100%" fill="url(#canvas-grid)" />

				<g transform={`translate(${viewport.x} ${viewport.y}) scale(${viewport.scale})`}>
					{sheet ? (
						<g pointerEvents="none">
							<rect {...{ x: sheet.x, y: sheet.y, width: sheet.width, height: sheet.height }} fill="hsl(0 0% 100% / 0.6)" stroke="hsl(214 12% 62%)" strokeWidth={1.5 / viewport.scale} />
							<rect
								x={sheet.x + sheet.margin}
								y={sheet.y + sheet.margin}
								width={sheet.width - sheet.margin * 2}
								height={sheet.height - sheet.margin * 2}
								fill="none"
								stroke="hsl(214 12% 75%)"
								strokeDasharray={`${6 / viewport.scale} ${6 / viewport.scale}`}
								strokeWidth={1 / viewport.scale}
							/>
							<rect
								data-sheet-handle
								pointerEvents="all"
								x={sheet.x + sheet.width - 7 / viewport.scale}
								y={sheet.y + sheet.height - 7 / viewport.scale}
								width={14 / viewport.scale}
								height={14 / viewport.scale}
								fill="white"
								stroke="hsl(214 12% 62%)"
								strokeWidth={1 / viewport.scale}
								className="cursor-nwse-resize"
							/>
						</g>
					) : null}

					{backgroundViews}

					{wireViews}

					{!energyFlow
						? [...bundles.values()].map((bundle: Bundle) => (
								<BundleOverlay
									key={bundle.id}
									bundle={bundle}
									spine={bundleDrag?.bundleId === bundle.id ? bundleDrag.spine : (liveSpines?.get(bundle.id) ?? bundle.spec.spine)}
									isSelected={bundle.wireIds.length > 0 && bundle.wireIds.every((id) => selection.wireIds.includes(id))}
									scale={viewport.scale}
									fontSize={bundle.spec.labelFontSize ?? view.wireLabelFontSize}
									colourOf={bundleColourOf}
								/>
							))
						: null}

					{!isGesturing
						? selectedWireHandles?.corners.map((corner) => (
								<circle
									key={corner.index}
									data-corner-index={corner.index}
									cx={corner.x}
									cy={corner.y}
									r={4}
									fill="white"
									stroke={SELECTION_COLOR}
									strokeWidth={1.5}
									className="cursor-move"
								/>
							))
						: null}

					{!isGesturing
						? selectedWireHandles?.handles.map((handle) => (
								<rect
									key={handle.index}
									data-handle-index={handle.index}
									x={handle.x - 5}
									y={handle.y - 5}
									width={10}
									height={10}
									rx={2}
									fill="white"
									stroke={SELECTION_COLOR}
									strokeWidth={2}
									className={handle.orientation === 'horizontal' ? 'cursor-ns-resize' : 'cursor-ew-resize'}
								>
									{view.hoverShowsTooltips ? <title>Drag to move this stretch of wire</title> : null}
								</rect>
							))
						: null}

					{foregroundViews}

					{showHandles && handleNode ? <NodeHandles node={handleNode} scale={viewport.scale} /> : null}

					{!isGesturing && isWholeGroupSelected(doc.nodes, selection.nodeIds) ? (
						<GroupOutline nodes={doc.nodes} ids={selection.nodeIds} scale={viewport.scale} />
					) : null}

					{guides.map((guide) => (
						<line
							key={`${guide.axis}-${guide.position}`}
							pointerEvents="none"
							stroke="hsl(320 80% 50%)"
							strokeWidth={1 / viewport.scale}
							strokeDasharray={`${4 / viewport.scale} ${3 / viewport.scale}`}
							{...(guide.axis === 'x'
								? { x1: guide.position, x2: guide.position, y1: -100000, y2: 100000 }
								: { y1: guide.position, y2: guide.position, x1: -100000, x2: 100000 })}
						/>
					))}

					{highlight ? <CanvasHighlightMarks highlight={highlight} nodes={doc.nodes} paths={paths} scale={viewport.scale} /> : null}

					{pendingAnchor ? <circle data-pending-port cx={pendingAnchor.x} cy={pendingAnchor.y} r={9 / viewport.scale} fill="none" stroke={portColor(pendingPort?.portType ?? '')} strokeWidth={2 / viewport.scale} pointerEvents="none" /> : null}

					{draftPath ? (
						<polyline
							points={polylinePoints(draftPath)}
							fill="none"
							stroke={portColor(wireDraft?.portType ?? '')}
							strokeWidth={2}
							strokeDasharray="6 4"
							pointerEvents="none"
						/>
					) : null}

					{placing && !drawnBox ? (
						<rect
							ref={ghostRef}
							x={-10000}
							y={-10000}
							width={placing.width}
							height={placing.height}
							rx={6}
							fill="hsl(39 100% 49% / 0.12)"
							stroke={SELECTION_COLOR}
							strokeDasharray="6 4"
							pointerEvents="none"
						/>
					) : null}

					{drawnBox ? (
						drawnBox.type === 'line' ? (
							<line
								x1={drawnBox.start.x}
								y1={drawnBox.start.y}
								x2={drawnBox.current.x}
								y2={drawnBox.current.y}
								stroke={SELECTION_COLOR}
								strokeWidth={2}
								pointerEvents="none"
							/>
						) : (
							<rect
								{...rectFromPoints(drawnBox.start, drawnBox.current)}
								fill="hsl(39 100% 49% / 0.1)"
								stroke={SELECTION_COLOR}
								strokeWidth={1 / viewport.scale}
								pointerEvents="none"
							/>
						)
					) : null}

					{marquee ? (
						<rect {...marquee} fill="hsl(39 100% 49% / 0.1)" stroke={SELECTION_COLOR} strokeWidth={1 / viewport.scale} pointerEvents="none" />
					) : null}
					{ring ? <ChangedRings key={ring.id} nodeIds={ring.nodeIds} nodes={doc.nodes} scale={viewport.scale} /> : null}
					{spotlight ? (
						<g aria-hidden pointerEvents="none" data-tour-spotlight>
							{spotlight.wireIds.flatMap((id) => {
								const wire = doc.wires.find((candidate) => candidate.id === id);
								const points = wire ? wirePath(doc, wire) : null;
								return points ? [<polyline key={id} points={polylinePoints(points)} fill="none" stroke="var(--color-primary)" strokeWidth={6} strokeOpacity={0.55} vectorEffect="non-scaling-stroke" className="animate-pulse" />] : [];
							})}
							{spotlight.nodeIds.flatMap((id) => {
								const node = doc.nodes.find((candidate) => candidate.id === id);
								if (!node) return [];
								const box = nodeBounds(node);
								return [<rect key={id} x={box.x - 8} y={box.y - 8} width={box.width + 16} height={box.height + 16} rx={8} fill="none" stroke="var(--color-primary)" strokeWidth={3} vectorEffect="non-scaling-stroke" className="animate-pulse" />];
							})}
						</g>
					) : null}
				</g>
			</svg>

			{view.showValidationPins && !energyFlow && !isGesturing && issueActions ? (
				<ValidationPins
					issues={issues}
					nodes={doc.nodes}
					scale={viewport.scale}
					toScreen={toScreen}
					containerWidth={svgRef.current?.clientWidth ?? Number.POSITIVE_INFINITY}
					actions={issueActions}
					onSelectNode={(nodeId) => setSelection(selectNodes([nodeId]))}
				/>
			) : null}
			{editingNode ? (
				<InlineTextEditor
					key={editingNode.id}
					node={editingNode}
					scale={viewport.scale}
					toScreen={toScreen}
					onSave={(label) => apply((current) => updateNode(current, editingNode.id, { label }))}
					onClose={() => setEditingTextId(null)}
				/>
			) : null}
			{pillNode && pills.length > 0 ? (
				<NodePills
					node={pillNode}
					pills={pills}
					toScreen={toScreen}
					onRun={onRunPill}
					onHoverChange={(isOver) => {
						isOverPillRef.current = isOver;
						if (!isOver) setHover((current) => ({ ...current }));
					}}
				/>
			) : null}

			{pickerPoint && pickerWire && !selectedWireSet.has(pickerWire) ? (
				<button
					type="button"
					aria-label="Wire actions"
					title={view.hoverShowsTooltips ? 'Add a bend, or shift-click to add to the selection' : undefined}
					className="border-primary bg-background text-primary absolute flex h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 items-center justify-center border text-[10px] leading-none"
					style={{ left: toScreen(pickerPoint).x, top: toScreen(pickerPoint).y }}
					onPointerLeave={() => setHover(NO_HOVER)}
					onClick={(event) => {
						if (event.shiftKey) {
							setSelection(selectWires(toggled(selection.wireIds, pickerWire)));
							setHover(NO_HOVER);
							return;
						}
						if (event.altKey) {
							const next = addWireBend(doc, pickerWire, pickerPoint);
							if (next) apply(() => next);
							setHover(NO_HOVER);
							return;
						}
						setSelection(selectWires([pickerWire]));
						onContextMenu({ type: 'wire-picker', wireId: pickerWire, clientX: event.clientX, clientY: event.clientY + 10, point: pickerPoint });
					}}
				>
					+
				</button>
			) : null}

			{jointPrompt ? (
				<ConfirmDialog
					title={jointPrompt.kind === 'comb' ? combOfferWords(jointPrompt.offer).title : jointPrompt.plan.title}
					body={jointPrompt.kind === 'comb' ? combOfferWords(jointPrompt.offer).body : jointPrompt.plan.body}
					onClose={() => setJointPrompt(null)}
					actions={[
						{ label: 'Run a cable', variant: 'secondary', run: () => finishWireRef.current(jointPrompt.from, jointPrompt.to, true) },
						{
							label: jointPrompt.kind === 'comb' ? combOfferWords(jointPrompt.offer).action : 'Bolt together',
							run: () => {
								if (jointPrompt.kind === 'comb') {
									loadPalette()
										.then((palette) => {
											const fitted = applyCombOffer(latestRef.current.doc, jointPrompt.offer, palette);
											if (fitted) apply(() => fitted);
										})
										.catch((cause: Error) => onNotice(cause.message));
									return;
								}
								const { plan } = jointPrompt;
								const latest = latestRef.current.doc;
								const moved = latest.nodes.find((node) => node.id === plan.moverId);
								const target = latest.nodes.find((node) => node.id === plan.targetId);
								const mate = moved && target && mateFaces(moved, plan.moverSide, target, plan.targetSide, latest.wires, { mover: plan.moverPortId, target: plan.targetPortId });
								const joined = moved && target && mate ? attachNodes(latest, { moved, target, family: plan.family, mate }) : null;
								if (!joined) return;
								apply(() => joined.doc);
								setSelection(selectNodes([plan.moverId]));
								onNotice(joined.message);
							}
						}
					]}
				/>
			) : null}

			{view.hoverShowsTooltips && hoveredPort ? (
				<div
					role="tooltip"
					className="bg-foreground text-background pointer-events-none absolute z-10 max-w-56 -translate-x-1/2 rounded px-2 py-1 text-xs shadow"
					style={{
						left: toScreen(portAnchor(hoveredPort.node, hoveredPort.port).point).x,
						top: toScreen(portAnchor(hoveredPort.node, hoveredPort.port).point).y - 44
					}}
				>
					<span className="font-medium">{hoveredPort.port.marking ?? hoveredPort.port.type}</span>
					{hoveredPort.port.marking ? ` (${hoveredPort.port.type})` : ''}
					<span className="block">{portTooltipText(hoveredPort.node.componentId, hoveredPort.port, hoveredPort.node.ports)}</span>
					{moveHint ? <span className="block opacity-75">{moveHint}</span> : null}
				</div>
			) : null}

			{describedComponent && hoverDescription?.id === describedComponent && hoveredNode ? (
				<div
					role="tooltip"
					className="border-border bg-card pointer-events-none absolute z-10 w-64 rounded-md border p-3 text-xs shadow-lg"
					style={{
						left: toScreen({ x: nodeBounds(hoveredNode).x + nodeBounds(hoveredNode).width, y: nodeBounds(hoveredNode).y }).x + 12,
						top: toScreen({ x: 0, y: nodeBounds(hoveredNode).y }).y
					}}
				>
					<p className="mb-1 font-medium">{hoverDescription.title}</p>
					<p className="text-muted-foreground">{hoverDescription.description}</p>
				</div>
			) : null}

		</div>
	);
}

const wireIdsOf = (doc: DiagramDoc, nodeId: string): string[] =>
	doc.wires.filter((wire) => wire.sourceNodeId === nodeId || wire.targetNodeId === nodeId).map((wire) => wire.id);
