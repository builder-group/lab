import { useFeatureState } from 'feature-react/state';
import React from 'react';
import type { TCore } from '@/environment/core';
import { boxesTouch, unionBox, type TBox, type TPoint } from './camera';
import { useCanvasCx } from './CanvasProvider';
import { partShape, placementPoint, shapeScale } from './geometry';
import { frameHandles } from './gestures';
import { materialPortKinds, portLook } from './looks';
import { routePath } from './routes';
import { RunLines } from './RunLines';
import { boxOfFrame, boxOfItem, boxOfPlacement, groupOfItem, PORT_MIN_PART_PIXELS, portKey, pressBox, TINY_PART_PIXELS, topGroup, type TItemRef, type TScene, type TSceneRun } from './scene';

const CORNER = 8;

/**
 * What marks up the drawing, always one size on screen: hover, selection, handles, ports, guides and the connection being
 * drawn. It works in millimetres times zoom, so panning only moves one transform and never renders it.
 */
export const Overlay: React.FC = () => {
	const cx = useCanvasCx();

	return (
		<g
			ref={(element) => {
				cx.dom.overlay = element;
				if (element != null) {
					cx.dom.applyCamera(cx.$camera.value, true);
				}
			}}
		>
			<FrameTarget />
			<TinyLocators />
			<HoverOutline />
			<SelectionMarks />
			<SpliceMark />
			<Guides />
			<Drafts />
			<DropGhost />
			<ConnectLine />
			<Ports />
			<JointSnap />
		</g>
	);
};

function scaled(box: TBox, zoom: number): TBox {
	return { x: box.x * zoom, y: box.y * zoom, width: box.width * zoom, height: box.height * zoom };
}

/** How far a selection ring stands off the part, so the part's own edge stays in view */
const RING_GAP = 2;

/**
 * A part's selection: a core stroke on a casing of the opposite lightness, with a soft halo. The two strokes differ by 9:1 in
 * every theme, so whatever colour lies under the ring, brass included, one of them stands 3:1 off it.
 */
const Ring: React.FC<{ box: TBox; isDashed?: boolean; isQuiet?: boolean }> = (props) => {
	const { box, isDashed = false, isQuiet = false } = props;
	const ring = { fill: 'none', height: box.height + RING_GAP * 2, rx: RING_GAP, width: box.width + RING_GAP * 2, x: box.x - RING_GAP, y: box.y - RING_GAP };

	return (
		<>
			{isQuiet ? null : <rect {...ring} stroke="var(--color-selection-halo)" strokeWidth={7} />}
			<rect {...ring} data-testid="selection-casing" stroke="var(--color-selection-casing)" strokeWidth={isQuiet ? 2.25 : 3.25} />
			<rect {...ring} data-testid="selection-core" stroke="var(--color-selection)" strokeDasharray={isDashed ? '4 3' : undefined} strokeWidth={isQuiet ? 1.25 : 2} />
		</>
	);
};

const FrameTarget: React.FC = () => {
	const cx = useCanvasCx();
	const frameId = useFeatureState(cx.$frameTarget);
	const zoom = useFeatureState(cx.$zoom);
	const frame = frameId != null ? cx.scene?.project.frames[frameId] : null;
	if (frame == null) {
		return null;
	}
	const box = scaled(boxOfFrame(frame), zoom);

	return (
		<rect
			fill="var(--color-accent-tint)"
			fillOpacity={0.35}
			height={box.height}
			stroke="var(--color-accent-strong)"
			strokeWidth={1}
			width={box.width}
			x={box.x}
			y={box.y}
		/>
	);
};

/**
 * A part far smaller than its surroundings stays findable: its drawing keeps its real size, with a hairline ring of one size
 * on screen around it. So far out that every part is tiny, the rings would only be noise.
 */
const TinyLocators: React.FC = () => {
	const cx = useCanvasCx();
	const zoom = useFeatureState(cx.$zoom);
	const scene = useFeatureState(cx.$scene);
	const gesture = useFeatureState(cx.$gesture);
	if (scene == null || zoom < 0.12 || gesture === 'connect') {
		return null;
	}

	return (
		<g data-testid="tiny-locators" pointerEvents="none">
			{scene.placements.flatMap((item) => {
				const box = boxOfPlacement(scene, item);
				if (!item.shape.isTrueScale || Math.max(box.width, box.height) * zoom >= TINY_PART_PIXELS) {
					return [];
				}
				return [
					<circle
						cx={(box.x + box.width / 2) * zoom}
						cy={(box.y + box.height / 2) * zoom}
						fill="none"
						key={item.id}
						r={TINY_PART_PIXELS / 2 + 2}
						stroke="var(--color-ink-3)"
						strokeOpacity={0.55}
						strokeWidth={0.75}
					/>
				];
			})}
		</g>
	);
};

const HoverOutline: React.FC = () => {
	const cx = useCanvasCx();
	const hover = useFeatureState(cx.$hover);
	const gesture = useFeatureState(cx.$gesture);
	const zoom = useFeatureState(cx.$zoom);
	const scene = cx.scene;
	if (hover == null || scene == null || gesture != null) {
		return null;
	}
	if (hover.kind === 'run') {
		const run = scene.runById.get(hover.id);
		if (run == null || cx.isSelected({ kind: 'run', id: run.id })) {
			return null;
		}
		return <path d={routePath(run.route, zoom, 6)} fill="none" stroke="var(--color-selection-halo)" strokeLinejoin="round" strokeWidth={6} />;
	}
	if (hover.kind === 'placement' || hover.kind === 'note' || (hover.kind === 'frame' && hover.isEdge)) {
		const ref: TItemRef = { kind: hover.kind, id: hover.id };
		const box = boxOfItem(scene, ref);
		if (box == null || cx.isSelected(ref)) {
			return null;
		}
		const screen = scaled(hover.kind === 'placement' ? pressBox(box, zoom) : box, zoom);
		return <rect fill="none" height={screen.height} stroke="var(--color-accent-strong)" strokeOpacity={0.75} strokeWidth={1} width={screen.width} x={screen.x} y={screen.y} />;
	}
	return null;
};

const SelectionMarks: React.FC = () => {
	const cx = useCanvasCx();
	const selection = useFeatureState(cx.$selection);
	const zoom = useFeatureState(cx.$zoom);
	const offset = useFeatureState(cx.$moveOffset);
	const draft = useFeatureState(cx.$routeDraft);
	const frameResize = useFeatureState(cx.$frameResize);
	const gesture = useFeatureState(cx.$gesture);
	const scene = useFeatureState(cx.$scene);
	if (scene == null || selection.length === 0) {
		return null;
	}

	const translate = offset != null ? `translate(${offset.dx * zoom} ${offset.dy * zoom})` : undefined;
	const items = selection.flatMap((ref) => {
		const box = ref.kind === 'frame' && frameResize?.id === ref.id ? frameResize.box : boxOfItem(scene, ref);
		// However small a part is on screen, what marks it as selected can be seen
		return box != null ? [{ ref, box: scaled(ref.kind === 'placement' ? pressBox(box, zoom) : box, zoom) }] : [];
	});
	const isMany = items.length > 1;
	const single = selection.length === 1 ? selection[0] : null;
	const union = isMany ? unionBox(selection.flatMap((ref) => (ref.kind === 'run' ? [] : (boxOfItem(scene, ref) ?? [])))) : null;
	const group = selectedGroupBox(scene, selection);

	return (
		<g transform={translate}>
			{items.map(({ ref, box }) => {
				if (ref.kind === 'run') {
					const run = scene.runById.get(ref.id);
					return run != null ? <RunMark isHandled={single?.kind === 'run' && gesture == null} key={`run-${ref.id}`} route={draft?.runId === ref.id ? draft.route : run.route} run={run} zoom={zoom} /> : null;
				}
				if (ref.kind === 'joint') {
					return <circle cx={box.x} cy={box.y} fill="none" key={`joint-${ref.id}`} r={6} stroke="var(--color-accent-strong)" strokeWidth={1.5} />;
				}
				return <Ring box={box} isQuiet={isMany || ref.kind === 'frame'} key={`${ref.kind}-${ref.id}`} />;
			})}
			{group != null ? <Ring box={scaled(group, zoom)} isDashed isQuiet /> : null}
			{isMany && group == null && union != null ? <Ring box={scaled(union, zoom)} isQuiet /> : null}
			{single?.kind === 'frame' && gesture == null
				? frameHandles((items[0] as { box: TBox }).box).map((handle) => (
						<rect
							fill="var(--color-selection)"
							height={CORNER}
							key={handle.edge}
							rx={1.5}
							stroke="var(--color-selection-casing)"
							strokeWidth={1.25}
							width={CORNER}
							x={handle.x - CORNER / 2}
							y={handle.y - CORNER / 2}
						/>
					))
				: null}
		</g>
	);
};

function selectedGroupBox(scene: TScene, selection: TItemRef[]): TBox | null {
	const members = selection.filter((ref) => groupOfItem(scene, ref) != null);
	if (members.length < 2) {
		return null;
	}
	const tops = new Set(members.map((ref) => topGroup(scene.project, groupOfItem(scene, ref))));
	if (tops.size !== 1) {
		return null;
	}
	const box = unionBox(members.flatMap((ref) => boxOfItem(scene, ref) ?? []));
	if (box == null) {
		return null;
	}
	const pad = 6 / scene.zoom;
	return { x: box.x - pad, y: box.y - pad, width: box.width + pad * 2, height: box.height + pad * 2 };
}

/**
 * A selected connection: the same core and casing as a part's ring, wide enough to show either side of the line at any zoom,
 * with the line itself drawn again on top so its kind stays readable.
 */
const RunMark: React.FC<{ run: TSceneRun; route: TPoint[]; zoom: number; isHandled: boolean }> = (props) => {
	const { run, route, zoom, isHandled } = props;
	const d = routePath(route, zoom, 6);
	const line = Math.max(run.look.pattern === 'hollow' ? 3.5 : 2, (run.width ?? 0) * zoom - 6);

	return (
		<g>
			<path d={d} fill="none" stroke="var(--color-selection-halo)" strokeLinejoin="round" strokeWidth={line + 11} />
			<path d={d} data-testid="selection-casing" fill="none" stroke="var(--color-selection-casing)" strokeLinejoin="round" strokeWidth={line + 4.5} />
			<path d={d} data-testid="selection-core" fill="none" stroke="var(--color-selection)" strokeLinejoin="round" strokeWidth={line + 3.25} />
			<g style={{ '--z': zoom } as React.CSSProperties} transform={`scale(${zoom})`}>
				<RunLines d={routePath(route)} run={run} />
			</g>
			{isHandled
				? route.map((point, index) => {
						const isEnd = index === 0 || index === route.length - 1;
						return (
							<rect
								fill="var(--color-selection)"
								height={isEnd ? 9 : 8}
								key={`${String(index)}-${String(point.x)}-${String(point.y)}`}
								rx={isEnd ? 4.5 : 1.5}
								stroke="var(--color-selection-casing)"
								strokeWidth={1.25}
								width={isEnd ? 9 : 8}
								x={point.x * zoom - (isEnd ? 4.5 : 4)}
								y={point.y * zoom - (isEnd ? 4.5 : 4)}
							/>
						);
					})
				: null}
		</g>
	);
};

const SpliceMark: React.FC = () => {
	const cx = useCanvasCx();
	const splice = useFeatureState(cx.$splice);
	const zoom = useFeatureState(cx.$zoom);
	const run = splice != null ? cx.scene?.runById.get(splice.runId) : null;
	if (run == null) {
		return null;
	}

	return <path d={routePath(run.route, zoom, 6)} fill="none" stroke="var(--color-selection-halo)" strokeLinejoin="round" strokeWidth={7} />;
};

const Guides: React.FC = () => {
	const cx = useCanvasCx();
	const { guides, gaps } = useFeatureState(cx.$guides);
	const zoom = useFeatureState(cx.$zoom);

	return (
		<g pointerEvents="none">
			{guides.map((guide) =>
				guide.axis === 'x' ? (
					<line key={`x-${String(guide.at)}-${String(guide.from)}-${String(guide.to)}`} stroke="var(--color-guide)" strokeWidth={1} x1={guide.at * zoom} x2={guide.at * zoom} y1={guide.from * zoom} y2={guide.to * zoom} />
				) : (
					<line key={`y-${String(guide.at)}-${String(guide.from)}-${String(guide.to)}`} stroke="var(--color-guide)" strokeWidth={1} x1={guide.from * zoom} x2={guide.to * zoom} y1={guide.at * zoom} y2={guide.at * zoom} />
				)
			)}
			{gaps.map((gap) => {
				const isHorizontal = gap.axis === 'x';
				const from = gap.from * zoom;
				const to = gap.to * zoom;
				const at = gap.at * zoom;
				return (
					<g key={`${gap.axis}-${String(gap.at)}-${String(gap.from)}-${String(gap.to)}`} stroke="var(--color-guide)" strokeWidth={1}>
						{isHorizontal ? (
							<>
								<line x1={from} x2={to} y1={at} y2={at} />
								<line x1={from} x2={from} y1={at - 3} y2={at + 3} />
								<line x1={to} x2={to} y1={at - 3} y2={at + 3} />
								<text fill="var(--color-guide)" fontFamily="var(--font-mono)" fontSize={10} stroke="none" textAnchor="middle" x={(from + to) / 2} y={at - 5}>
									{Math.round(gap.size)}
								</text>
							</>
						) : (
							<>
								<line x1={at} x2={at} y1={from} y2={to} />
								<line x1={at - 3} x2={at + 3} y1={from} y2={from} />
								<line x1={at - 3} x2={at + 3} y1={to} y2={to} />
								<text fill="var(--color-guide)" fontFamily="var(--font-mono)" fontSize={10} stroke="none" x={at + 5} y={(from + to) / 2 + 3}>
									{Math.round(gap.size)}
								</text>
							</>
						)}
					</g>
				);
			})}
		</g>
	);
};

const Drafts: React.FC = () => {
	const cx = useCanvasCx();
	const marquee = useFeatureState(cx.$marquee);
	const frameDraft = useFeatureState(cx.$frameDraft);
	const zoom = useFeatureState(cx.$zoom);

	return (
		<>
			{marquee != null ? (
				<rect
					data-testid="marquee"
					fill="var(--color-selection-halo)"
					fillOpacity={0.45}
					height={marquee.height * zoom}
					stroke="var(--color-accent-strong)"
					strokeWidth={1}
					width={marquee.width * zoom}
					x={marquee.x * zoom}
					y={marquee.y * zoom}
				/>
			) : null}
			{frameDraft != null ? (
				<rect
					fill="none"
					height={frameDraft.height * zoom}
					stroke="var(--color-accent-strong)"
					strokeWidth={1.5}
					width={frameDraft.width * zoom}
					x={frameDraft.x * zoom}
					y={frameDraft.y * zoom}
				/>
			) : null}
		</>
	);
};

/** The part in hand, at true size, with its ports and a size chip */
const DropGhost: React.FC = () => {
	const cx = useCanvasCx();
	const ghost = useFeatureState(cx.$dropGhost);
	const zoom = useFeatureState(cx.$zoom);
	const scene = cx.scene;
	if (ghost == null || scene == null) {
		return null;
	}
	const { definition } = ghost;
	const shape = partShape(definition);
	const placement: TCore.Placement = { canvasId: scene.canvasId, partId: definition.id, x: ghost.x, y: ghost.y, rotation: 0, frameId: null, groupId: null, label: null };
	const scale = shapeScale(shape, zoom) * zoom;
	const width = shape.width * scale;
	const height = shape.height * scale;
	const art = definition.art != null ? (cx.art.all().find((one) => one.key.endsWith(`/${definition.art}`)) ?? null) : null;

	return (
		<g data-testid="drop-ghost" pointerEvents="none" transform={`translate(${ghost.x * zoom} ${ghost.y * zoom})`}>
			{art?.url != null ? (
				<image height={height} href={art.url} opacity={0.9} preserveAspectRatio="none" width={width} />
			) : (
				<rect fill="var(--art-plain-fill)" fillOpacity={0.9} height={height} rx={shape.isTrueScale ? 2 : 9} stroke="var(--color-ink-3)" strokeDasharray={shape.isTrueScale ? undefined : '5 4'} width={width} />
			)}
			{shape.ports.map((port) => {
				const point = placementPoint({ ...placement, x: 0, y: 0 }, shape, zoom, port);
				const look = portLook(port.port, scene.kinds.get(port.port.kind));
				return <circle cx={point.x * zoom} cy={point.y * zoom} fill="var(--color-canvas)" key={port.port.id} r={4} stroke={look.color} strokeWidth={1.5} />;
			})}
			<g transform={`translate(0 ${height + 6})`}>
				<rect fill="var(--color-ink)" height={16} rx={3} width={shape.isTrueScale ? 92 : 78} />
				<text fill="var(--color-on-ink)" fontFamily="var(--font-mono)" fontSize={10} x={6} y={11.5}>
					{shape.isTrueScale ? `${Math.round(shape.width)} × ${Math.round(shape.height)} mm` : 'size unknown'}
				</text>
			</g>
		</g>
	);
};

const ConnectLine: React.FC = () => {
	const cx = useCanvasCx();
	const connect = useFeatureState(cx.$connect);
	const zoom = useFeatureState(cx.$zoom);
	const scene = cx.scene;
	if (connect == null || scene == null) {
		return null;
	}
	const port = scene.placementById.get(connect.from.placementId)?.ports.get(connect.from.portId);
	const look = port != null ? portLook(port.port, scene.kinds.get(port.port.kind)) : null;
	const color = connect.roll?.materialId != null ? connect.roll.look.color : (look?.color ?? 'var(--kind-neutral-mid)');
	const isUndecided = connect.roll?.materialId == null;

	return (
		<path
			d={routePath(connect.route, zoom, 6)}
			data-testid="connect-line"
			fill="none"
			stroke={color}
			strokeDasharray={isUndecided ? '0.01 5' : undefined}
			strokeLinecap={isUndecided ? 'round' : undefined}
			strokeLinejoin="round"
			strokeWidth={isUndecided ? 1.75 : 2}
		/>
	);
};

/** Ports appear on hover and while drawing. While drawing, only those that can connect stay lit. */
const Ports: React.FC = () => {
	const cx = useCanvasCx();
	const connect = useFeatureState(cx.$connect);
	const hover = useFeatureState(cx.$hover);
	const heldMaterial = useFeatureState(cx.$heldMaterial);
	const zoom = useFeatureState(cx.$zoom);
	const scene = useFeatureState(cx.$scene);
	const gesture = useFeatureState(cx.$gesture);
	useFeatureState(cx.$viewport);
	if (scene == null) {
		return null;
	}

	const isHolding = heldMaterial !== undefined;
	const showsAll = connect != null || isHolding;
	const hoveredId = hover?.kind === 'port' ? hover.placementId : hover?.kind === 'placement' ? hover.id : null;
	if (!showsAll && (hoveredId == null || gesture != null)) {
		return null;
	}
	// A press on a part this small takes the part, so its ports aren't offered
	const items = showsAll ? scene.placements : scene.placements.filter((item) => item.id === hoveredId && Math.min(item.shape.width, item.shape.height) * (item.shape.isTrueScale ? zoom : 1) >= PORT_MIN_PART_PIXELS);
	const view = cx.visibleWorldBox();
	const margin = 40 / zoom;
	const padded = { x: view.x - margin, y: view.y - margin, width: view.width + margin * 2, height: view.height + margin * 2 };

	const roll = isHolding ? cx.heldRoll() : null;
	const fits = roll != null ? (connect?.roll === roll ? null : roll) : null;
	const target = connect?.target != null ? portKey(connect.target) : null;
	const fromKey = connect != null ? portKey(connect.from) : null;

	return (
		<g data-testid="ports">
			{items.flatMap((item) => {
				if (!boxesTouch(boxOfPlacement(scene, item), padded) || (showsAll && Math.min(item.shape.width, item.shape.height) * shapeScale(item.shape, zoom) * zoom < 8)) {
					return [];
				}
				return item.shape.ports.map((shapePort) => {
					const key = `${item.id}:${shapePort.port.id}`;
					const point = placementPoint(item.placement, item.shape, zoom, shapePort);
					const look = portLook(shapePort.port, scene.kinds.get(shapePort.port.kind));
					const isTarget = target === key;
					const isFrom = fromKey === key;
					const isHovered = hover?.kind === 'port' && hover.placementId === item.id && hover.portId === shapePort.port.id;
					const isLit = connect != null ? connect.lit.has(key) || isFrom : fits == null || portFitsHeld(fits, shapePort.port.kind);
					const isConnected = scene.connectedPorts.has(key);
					return (
						<PortDot
							color={look.color}
							isConnected={isConnected}
							isDimmed={!isLit}
							isLarge={isTarget || isHovered || isFrom}
							isSnapped={isTarget}
							key={key}
							tint={look.tint}
							x={point.x * zoom}
							y={point.y * zoom}
						/>
					);
				});
			})}
		</g>
	);
};

function portFitsHeld(roll: { definition: TCore.PartDefinition | null }, kind: string): boolean {
	const kinds = materialPortKinds(roll.definition);
	return kinds == null || kinds.includes(kind);
}

const PortDot: React.FC<TPortDotProps> = (props) => {
	const { x, y, color, tint, isDimmed, isLarge, isSnapped, isConnected } = props;
	const radius = isLarge ? 4.5 : 4;

	return (
		<g className="canvas-port" opacity={isDimmed ? 0.42 : 1} transform={`translate(${x} ${y})`}>
			{isSnapped ? <circle className="canvas-snap-halo" fill={tint} r={11} stroke={color} strokeOpacity={0.35} /> : null}
			{isDimmed ? (
				<path d="M-2.5 -2.5 2.5 2.5 M2.5 -2.5 -2.5 2.5" stroke="var(--color-ink-3)" strokeWidth={1.25} />
			) : (
				<>
					{/* A keyline in the canvas colour, so a port reads on any drawing it sits on */}
					<circle fill="var(--color-canvas)" r={radius + 1.75} />
					<circle fill={isConnected ? color : 'var(--color-canvas)'} r={radius} stroke={color} strokeWidth={1.5} />
				</>
			)}
		</g>
	);
};

interface TPortDotProps {
	x: number;
	y: number;
	color: string;
	tint: string;
	isDimmed: boolean;
	isLarge: boolean;
	isSnapped: boolean;
	isConnected: boolean;
}

const JointSnap: React.FC = () => {
	const cx = useCanvasCx();
	const point = useFeatureState(cx.$jointSnap);
	const zoom = useFeatureState(cx.$zoom);
	if (point == null) {
		return null;
	}

	return <circle className="canvas-snap-halo" cx={point.x * zoom} cy={point.y * zoom} fill="var(--color-selection-halo)" r={11} stroke="var(--color-accent-strong)" strokeWidth={1} />;
};
