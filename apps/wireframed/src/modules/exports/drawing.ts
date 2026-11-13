import { drawOrder, isBackgroundNode } from '@/modules/diagram/arrange';
import { boardArtwork, hasLiveBoardArt, type ArtPrimitive } from '@/modules/diagram/board';
import { nodeLabelPoint, nodeTransform, wireLabelPosition } from '@/modules/diagram/geometry';
import { labelLineY, labelRotationOf, nodeLabelLines } from '@/modules/diagram/nodeText';
import { portColor } from '@/modules/diagram/ports';
import { diagramBounds, findPort, wirePaths } from '@/modules/diagram/routing';
import { wireLabelSize, wireLabelText, wireLayers } from '@/modules/diagram/wire-labels';
import { placedWayFace, WAY_FACE_INK, wayFacesOf, type WayFace } from '@/modules/diagram/way-face';
import { wireColour } from '@/modules/diagram/wire-labels';
import { autoTracerColour, bandSpans, portMark } from '@/modules/diagram/wire-style';
import { bundleChipLayout, bundleChipRows, bundleChipSpot, bundleChipText, bundleHalfWidth, bundlesOf, bundleTies, isLabelledByBundle, pointAlong } from '@/modules/diagram/wire-ops';
import type { DiagramDoc, DiagramNode, Point, Rect } from '@/modules/diagram/types';
import { hasOwnLength, portAnchor, traceCircuits } from '@/modules/engine';
import { ANNOTATION_DRAWERS } from './annotations';
import {
	HIDDEN_WHEN_DRAWN,
	LAYERS,
	multiply,
	rectPath,
	rotation,
	scaling,
	translation,
	wrapText,
	type ImageItem,
	type Matrix,
	type Scene,
	type SceneItem
} from './scene';

export const DRAWING_PADDING = 40;
const CANVAS_BACKGROUND = 'hsl(210 20% 98%)';
const GRID = { spacing: 25, radius: 1, color: 'hsl(214 20% 82%)' };
const PART_LABEL_LINE = 15;

function toBase64(text: string): string {
	let binary = '';
	for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
	return btoa(binary);
}

export const svgDataUrl = (svg: string): string => `data:image/svg+xml;base64,${toBase64(svg)}`;

/** The layer name part for a cable size: 2_5mm2, 10AWG. */
export function wireSizeTag(size: number | undefined, unit: string | undefined): string | null {
	if (size === undefined || !(size > 0)) return null;
	const number = Number.isInteger(size) ? String(size) : String(size).replace('.', '_');
	return unit === 'AWG' ? `${number}AWG` : `${number}mm2`;
}

function bodyMatrix(node: DiagramNode): Matrix | undefined {
	const turn = nodeTransform(node);
	if (turn.rotation === 0 && !turn.flipHorizontal && !turn.flipVertical) return undefined;
	const cx = node.x + node.width / 2;
	const cy = node.y + node.height / 2;
	let matrix: Matrix = translation(cx, cy);
	if (turn.rotation) matrix = multiply(matrix, rotation(turn.rotation));
	if (turn.flipHorizontal || turn.flipVertical) {
		matrix = multiply(matrix, scaling(turn.flipHorizontal ? -1 : 1, turn.flipVertical ? -1 : 1));
	}
	return multiply(matrix, translation(-cx, -cy));
}

/** A board's enclosure and modules: the same list the canvas draws. */
function boardItems(node: DiagramNode, transform: Matrix | undefined): SceneItem[] {
	const turned = transform ? { transform } : {};
	const ellipse = (item: Extract<ArtPrimitive, { kind: 'circle' }>): SceneItem => ({
		kind: 'ellipse',
		layer: LAYERS.componentArt,
		cx: node.x + item.cx,
		cy: node.y + item.cy,
		rx: item.r,
		ry: item.r,
		...(item.fill ? { fill: item.fill } : {}),
		...(item.stroke ? { stroke: { color: item.stroke, width: item.strokeWidth ?? 1 } } : {}),
		...turned
	});
	return boardArtwork(node).flatMap((item): SceneItem[] => {
		switch (item.kind) {
			case 'rect':
				return [
					rectPath(LAYERS.componentArt, { x: node.x + item.x, y: node.y + item.y, width: Math.max(item.width, 0), height: Math.max(item.height, 0) }, {
						fill: item.fill,
						...(item.radius ? { radius: item.radius } : {}),
						...(item.opacity === undefined ? {} : { opacity: item.opacity }),
						...turned
					})
				];
			case 'circle':
				return [ellipse(item)];
			case 'lines':
				return item.points.map((line) => ({
					kind: 'path',
					layer: LAYERS.componentArt,
					subpaths: [{ points: line.map(([x, y]) => ({ x: node.x + x, y: node.y + y })), closed: false }],
					stroke: { color: item.stroke, width: item.strokeWidth },
					...turned
				}));
		}
	});
}

function genericBody(node: DiagramNode, transform: Matrix | undefined): SceneItem[] {
	const { x, y, width, label, brandColor } = node;
	const accent = brandColor ?? 'hsl(214 12% 62%)';
	const turned = transform ? { transform } : {};
	const lines = wrapText(label, Math.max(width - 16, 0), 12);
	return [
		rectPath(LAYERS.componentArt, node, {
			fill: 'hsl(0 0% 100%)',
			stroke: { color: accent, width: 1.5 },
			radius: 8,
			...turned
		}),
		rectPath(LAYERS.componentArt, { x, y, width, height: 6 }, { fill: accent, radius: 3, ...turned }),
		...lines.map(
			(line, index): SceneItem => ({
				kind: 'text',
				layer: LAYERS.componentLabels,
				x: x + width / 2,
				y: y + 24 + index * PART_LABEL_LINE,
				text: line,
				size: 12,
				weight: 500,
				anchor: 'middle',
				color: 'hsl(215 25% 15%)',
				...turned
			})
		)
	];
}

function nodeBody(node: DiagramNode, artwork: Map<string, string>): SceneItem[] {
	const transform = bodyMatrix(node);
	const turned = transform ? { transform } : {};
	const box = { x: node.x, y: node.y, width: node.width, height: node.height };
	if (hasLiveBoardArt(node)) return [...boardItems(node, transform), rectPath(LAYERS.componentOutline, box, { stroke: { color: 'hsl(215 15% 45%)', width: 1 }, ...turned })];
	const customImage = node.data['customImage'];
	if (typeof customImage === 'string') return [{ kind: 'image', layer: LAYERS.images, href: customImage, ...box, fit: 'meet', ...turned }];
	if (node.shape) {
		const source = artwork.get(node.shape);
		const art: ImageItem = {
			kind: 'image',
			layer: LAYERS.componentArt,
			href: source ? svgDataUrl(source) : '',
			...box,
			fit: 'fill',
			shape: node.shape,
			...turned
		};
		return [art, rectPath(LAYERS.componentOutline, box, { stroke: { color: 'hsl(215 15% 45%)', width: 1 }, ...turned })];
	}
	const picture = node.data['imageData'];
	if (typeof picture === 'string') {
		return [{ kind: 'image', layer: LAYERS.images, href: picture, ...box, fit: 'meet', ...turned }];
	}
	const drawer = ANNOTATION_DRAWERS[node.type];
	return drawer ? drawer(node, transform ? { transform } : {}) : genericBody(node, transform);
}

/** What the View menu says to show, which applies to exports as it does to the canvas. */
export interface DrawingView {
	showNames: boolean;
	showSpecs: boolean;
	showWireLabels: boolean;
	showWireNumbers: boolean;
	wireLabelSize: number;
	wireLengthLabel: 'both' | 'run' | 'segment';
	portRadius: number;
	portLabelStyle: 'markings' | 'standard';
	showWiredPortLabels: boolean;
}

export const DEFAULT_DRAWING_VIEW: DrawingView = {
	showNames: true,
	showSpecs: false,
	showWireLabels: true,
	showWireNumbers: false,
	wireLabelSize: 10,
	wireLengthLabel: 'both',
	portRadius: 7,
	portLabelStyle: 'markings',
	showWiredPortLabels: true
};

const FIT_PORT_RADIUS = 0;
const MAX_FIT_RADIUS = 24;
const PORT_LABEL_GAP = 4;
const NUMBER_OFFSET = 18;

function fittedPortRadius(points: Point[], chosen: number): number {
	let closest = Infinity;
	points.forEach((point, index) => {
		for (const other of points.slice(index + 1)) closest = Math.min(closest, Math.hypot(point.x - other.x, point.y - other.y));
	});
	const room = Math.max(2, closest / 2 - 1);
	return chosen === FIT_PORT_RADIUS ? Math.min(MAX_FIT_RADIUS, room) : Math.min(chosen, room);
}

function wayFaceItems(node: DiagramNode, face: WayFace): SceneItem[] {
	const transform = bodyMatrix(node);
	const turned = transform ? { transform } : {};
	return placedWayFace(node, face).flatMap((box): SceneItem[] => [
		rectPath(LAYERS.componentArt, { x: box.cx - box.w / 2, y: box.cy - box.h / 2, width: box.w, height: box.h }, { fill: WAY_FACE_INK.fill, stroke: { color: WAY_FACE_INK.stroke, width: 0.5 }, radius: 2, ...turned }),
		...box.lines.map((line, index): SceneItem => ({ kind: 'text', layer: LAYERS.componentArt, x: box.cx, y: box.lineYs[index] as number, text: line, size: box.size, weight: 500, anchor: 'middle', color: WAY_FACE_INK.text, ...turned }))
	]);
}

function nodeItems(node: DiagramNode, artwork: Map<string, string>, wiredPorts: Set<string>, view: DrawingView, face: WayFace | undefined): SceneItem[] {
	const items = [...nodeBody(node, artwork), ...(face ? wayFaceItems(node, face) : [])];
	const lines = nodeLabelLines(node, { names: view.showNames, specs: view.showSpecs, faceCarriesName: !!face && !face.alone });
	if (lines.length > 0) {
		const label = nodeLabelPoint(node);
		const angle = labelRotationOf(node);
		const turned = angle ? { transform: multiply(multiply(translation(label.x, label.y), rotation(angle)), translation(-label.x, -label.y)) } : {};
		lines.forEach((line, index) => {
			items.push({
				kind: 'text',
				layer: LAYERS.componentLabels,
				x: label.x,
				y: labelLineY(lines, index, label.y),
				text: line.text,
				size: line.size,
				...(line.weight ? { weight: line.weight } : {}),
				anchor: 'middle',
				color: line.isSecondary ? 'hsl(215 15% 45%)' : 'hsl(215 25% 20%)',
				...turned
			});
		});
	}
	const anchors = node.ports.map((port) => ({ port, ...portAnchor(node, port) }));
	const radius = fittedPortRadius(anchors.map((anchor) => anchor.point), view.portRadius);
	for (const { port, point, normal } of anchors) {
		items.push({
			kind: 'ellipse',
			layer: LAYERS.ports,
			cx: point.x,
			cy: point.y,
			rx: radius,
			ry: radius,
			fill: port.custom?.color ?? portColor(port.type),
			stroke: { color: 'white', width: 2 }
		});
		const mark = port.custom ? null : portMark(port.type, false, port.side, point.x, point.y, radius, 2);
		if (mark) {
			items.push({
				kind: 'path',
				layer: LAYERS.ports,
				subpaths: [{ points: [{ x: mark.x1, y: mark.y1 }, { x: mark.x2, y: mark.y2 }], closed: false }],
				stroke: { color: mark.color ?? autoTracerColour(portColor(port.type)), width: mark.width }
			});
		}
		const isWired = wiredPorts.has(`${node.id}|${port.id}`);
		if (isWired && !view.showWiredPortLabels) continue;
		const text = port.label ?? port.custom?.name ?? (view.portLabelStyle === 'standard' ? port.type : (port.marking ?? null));
		if (!text) continue;
		const inset = radius + PORT_LABEL_GAP;
		items.push({
			kind: 'text',
			layer: LAYERS.portLabels,
			x: point.x - normal.x * inset,
			// The canvas centres this on the dot. A baseline here sits a third of the height lower.
			y: point.y - normal.y * inset + 3,
			text,
			size: 9,
			anchor: normal.x > 0.5 ? 'end' : normal.x < -0.5 ? 'start' : 'middle',
			color: 'hsl(215 15% 45%)',
			halo: { color: 'hsl(0 0% 100% / 0.85)', width: 2 }
		});
	}
	return items;
}

function measuredRuns(doc: DiagramDoc, view: DrawingView): Set<string> {
	const measured = new Set<string>();
	if (!view.showWireLabels || !doc.wires.some(hasOwnLength)) return measured;
	try {
		for (const run of traceCircuits(doc)) {
			if (run.wireIds.some((id) => doc.wires.some((wire) => wire.id === id && hasOwnLength(wire)))) for (const id of run.wireIds) measured.add(id);
		}
	} catch {
		// Labels fall back to each cable's own length.
	}
	return measured;
}

function numberSpots(points: Point[]): [Point, Point] | null {
	const first = points[0];
	const second = points[1];
	const last = points[points.length - 1];
	const beforeLast = points[points.length - 2];
	if (!first || !second || !last || !beforeLast) return null;
	const along = (from: Point, to: Point): Point => {
		const length = Math.hypot(to.x - from.x, to.y - from.y) || 1;
		const reach = Math.min(NUMBER_OFFSET, length / 2);
		return { x: from.x + ((to.x - from.x) / length) * reach, y: from.y + ((to.y - from.y) / length) * reach };
	};
	return [along(first, second), along(last, beforeLast)];
}

function wireItems(doc: DiagramDoc, view: DrawingView): SceneItem[] {
	const paths = wirePaths(doc);
	const measured = measuredRuns(doc, view);
	const halo = { color: CANVAS_BACKGROUND, width: 3 };
	const bundles = bundlesOf(doc);
	const looms = [...bundles.values()].flatMap((bundle): SceneItem[] => {
		const { spine } = bundle.spec;
		const ties: SceneItem[] = bundleTies(spine, bundle.tieSpacing, bundleHalfWidth(bundle)).map(([from, to]) => ({
			kind: 'path',
			layer: LAYERS.wire(wireSizeTag(bundle.members[0]?.lead.wireSize, bundle.members[0]?.lead.wireSizeUnit)),
			subpaths: [{ points: [from, to], closed: false }],
			stroke: { color: 'hsl(215 15% 35%)', width: 1.5, join: 'round' }
		}));
		const chip = view.showWireLabels ? bundleChipRows(bundle) : null;
		if (!chip || !bundleChipText(bundle)) return ties;
		const spot = bundleChipSpot(spine, bundle.spec.labelPosition);
		if (!spot) return ties;
		const size = bundle.spec.labelFontSize ?? view.wireLabelSize;
		const layout = bundleChipLayout(chip, size);
		const turned = spot.vertical ? { transform: multiply(multiply(translation(spot.x, spot.y), rotation(-90)), translation(-spot.x, -spot.y)) } : {};
		const ink = 'hsl(215 25% 25%)';
		return [
			...ties,
			rectPath(LAYERS.wireLabels, { x: spot.x - layout.width / 2, y: spot.y - layout.height / 2, width: layout.width, height: layout.height }, { fill: 'hsl(210 20% 98%)', stroke: { color: 'hsl(215 15% 55%)', width: 1 }, radius: 4, ...turned }),
			...(chip.label ? [{ kind: 'text', layer: LAYERS.wireLabels, x: spot.x, y: spot.y + layout.titleY, text: chip.label, size: layout.titleSize, weight: 700, anchor: 'middle', color: ink, ...turned } as SceneItem] : []),
			...layout.rows.flatMap((row): SceneItem[] => {
				const wire = row.wireId ? doc.wires.find((candidate) => candidate.id === row.wireId) : undefined;
				return [
					...(wire ? [rectPath(LAYERS.wireLabels, { x: spot.x + row.swatchX, y: spot.y + row.y - layout.swatch.height / 2, width: layout.swatch.width, height: layout.swatch.height }, { fill: wireColour(doc, wire), stroke: { color: 'hsl(215 15% 35%)', width: 0.75 }, radius: layout.swatch.radius, ...turned })] : []),
					{ kind: 'text', layer: LAYERS.wireLabels, x: spot.x + row.textX, y: spot.y + row.y, text: row.text, size, weight: 600, anchor: 'start', color: ink, ...turned } as SceneItem
				];
			})
		];
	});
	return [...doc.wires.flatMap((wire, wireIndex): SceneItem[] => {
		const points = paths.get(wire.id);
		const source = findPort(doc, wire.sourceNodeId, wire.sourcePortId);
		if (!points || !source) return [];
		const wireLayer = LAYERS.wire(wireSizeTag(wire.wireSize, wire.wireSizeUnit));
		const items: SceneItem[] = wireLayers(doc, wire).flatMap((layer): SceneItem[] => {
			const subpaths = layer.band ? bandSpans(points, layer.band).map((span) => ({ points: span, closed: false })) : [{ points, closed: false }];
			return subpaths.length > 0 ? [{ kind: 'path', layer: wireLayer, subpaths, stroke: { color: layer.color, width: layer.width, join: 'round' } }] : [];
		});
		if (view.showWireLabels && !isLabelledByBundle(wire, bundles)) {
			const text = wireLabelText(wire, view.wireLengthLabel, measured.has(wire.id));
			const spot = !text ? null : wire.labelPosition != null ? pointAlong(points, wire.labelPosition) : wireLabelPosition(points, wireIndex);
			if (spot) {
				items.push({
					kind: 'text',
					layer: LAYERS.wireLabels,
					x: spot.x,
					y: spot.y - 6,
					text,
					size: wireLabelSize(wire, view.wireLabelSize),
					anchor: 'middle',
					color: 'hsl(215 25% 25%)',
					halo
				});
			}
		}
		if ((view.showWireNumbers || doc.settings?.showCableTags) && wire.cableTag) {
			for (const end of numberSpots(points) ?? []) {
				items.push({
					kind: 'text',
					layer: LAYERS.wireNumbers,
					x: end.x,
					y: end.y - 4,
					text: wire.cableTag,
					size: Math.max(view.wireLabelSize - 1, 7),
					weight: 600,
					anchor: 'middle',
					color: 'hsl(215 25% 25%)',
					halo
				});
			}
		}
		return items;
	}), ...looms];
}

export type ArtworkLoader = (shape: string) => Promise<string>;

export async function fetchArtwork(shape: string): Promise<string> {
	const response = await fetch(`/shapes/${shape}.svg`);
	if (!response.ok) throw new Error(`HTTP ${response.status}`);
	return response.text();
}

async function loadArtwork(doc: DiagramDoc, load: ArtworkLoader): Promise<Map<string, string>> {
	const shapes = [...new Set(doc.nodes.flatMap((node) => (node.shape ? [node.shape] : [])))];
	const missing: string[] = [];
	const loaded = await Promise.all(
		shapes.map(async (shape): Promise<[string, string][]> => {
			try {
				return [[shape, await load(shape)]];
			} catch {
				missing.push(shape);
				return [];
			}
		})
	);
	if (missing.length > 0) {
		throw new Error(`Component artwork could not be loaded (${missing.join(', ')}), so the export would have blank parts.`);
	}
	return new Map(loaded.flat());
}

export interface DrawingOptions {
	/** The part of the drawing to export. Defaults to all of it, with a margin. */
	bounds?: Rect;
	/** Adds the canvas grid and its background colour. */
	includeGrid?: boolean;
	loadArtwork?: ArtworkLoader;
	view?: Partial<DrawingView>;
}

export function drawingBounds(doc: DiagramDoc): Rect {
	const box = diagramBounds(doc) ?? { x: 0, y: 0, width: 320, height: 220 };
	return {
		x: box.x - DRAWING_PADDING,
		y: box.y - DRAWING_PADDING,
		width: Math.ceil(box.width + DRAWING_PADDING * 2),
		height: Math.ceil(box.height + DRAWING_PADDING * 2)
	};
}

export async function buildDiagramScene(doc: DiagramDoc, options: DrawingOptions = {}): Promise<Scene> {
	const bounds = options.bounds ?? drawingBounds(doc);
	const artwork = await loadArtwork(doc, options.loadArtwork ?? fetchArtwork);
	const items: SceneItem[] = [
		rectPath(LAYERS.background, bounds, { fill: options.includeGrid ? CANVAS_BACKGROUND : 'white' })
	];
	if (options.includeGrid) items.push({ kind: 'grid', layer: LAYERS.grid, ...GRID });
	const view = { ...DEFAULT_DRAWING_VIEW, ...options.view };
	const wiredPorts = new Set(doc.wires.flatMap((wire) => [`${wire.sourceNodeId}|${wire.sourcePortId}`, `${wire.targetNodeId}|${wire.targetPortId}`]));
	const ordered = drawOrder(doc.nodes);
	const faces = wayFacesOf(doc);
	const drawn = (nodes: DiagramNode[]) => nodes.flatMap((node) => nodeItems(node, artwork, wiredPorts, view, faces.get(node.id)));
	items.push(...drawn(ordered.filter(isBackgroundNode)), ...wireItems(doc, view), ...drawn(ordered.filter((node) => !isBackgroundNode(node))));
	return { bounds, items, artwork };
}

/** Everything that shows on the page, leaving out CAD-only layers. */
export const drawnItems = (scene: Scene): SceneItem[] => scene.items.filter((item) => !HIDDEN_WHEN_DRAWN.has(item.layer));
