import { useFeatureState } from 'feature-react/state';
import React from 'react';
import type { TCore } from '@/environment/core';
import { artKey, type TArt } from './art';
import { useCanvasCx } from './CanvasProvider';
import { distanceOf } from './distance';
import { placementTransform, type TPartShape } from './geometry';
import { autoRoute, routePath } from './routes';
import { RunLines } from './RunLines';
import { portLook } from './looks';
import { anchorOf, portOf, type TSceneRun } from './scene';
import { SimulateFlows } from './Simulate';

/** A drawing to reuse. Its nodes are copied in as they are, as markup would be read again by the page's HTML parser. */
const ArtSymbol: React.FC<{ art: TArt }> = ({ art }) => {
	const ref = React.useRef<SVGSymbolElement>(null);
	React.useLayoutEffect(() => {
		ref.current?.replaceChildren(...document.importNode(art.symbolContent, true).childNodes);
	}, [art.symbolContent]);
	return <symbol id={art.symbolId} overflow="visible" ref={ref} viewBox={art.viewBox} />;
};

/**
 * The drawing, in millimetres, under one transformed group. Parts and connections are memoised by their immutable data, so
 * an edit renders only what it changed. Pointer events go to the stage, which hit tests by geometry.
 */
export const WorldLayer: React.FC = () => {
	const cx = useCanvasCx();
	const scene = useFeatureState(cx.$scene);
	const liveSymbols = useFeatureState(cx.$liveSymbols);
	const landed = useFeatureState(cx.$landed);
	const settled = useFeatureState(cx.$settledRun);

	const withArt = scene?.placements ?? [];
	const artOf = (partId: string): string | null => {
		const part = scene?.project.parts[partId];
		const key = part != null ? artKey(part) : null;
		return key != null && cx.art.get(key) != null ? key : null;
	};

	return (
		<>
			<defs>
				{liveSymbols.map((key) => {
					const art = cx.art.get(key);
					return art != null ? <ArtSymbol art={art} key={key} /> : null;
				})}
			</defs>
			<g
				data-testid="canvas-world"
				ref={(element) => {
					cx.dom.world = element;
					if (element != null) {
						element.style.setProperty('--z', String(cx.$zoom.value));
						element.setAttribute('data-distance', distanceOf(cx.$zoom.value));
						cx.dom.applyCamera(cx.$camera.value, true);
					}
				}}
			>
				<g className="canvas-frames">
					{scene?.frames.map(({ id, frame }) => (
						<FrameRect frame={frame} id={id} key={id} />
					))}
				</g>
				<g className="canvas-plain">
					{withArt.map(({ id, placement, definition, shape }) => (
						<PlacementView
							artKeyName={artOf(placement.partId)}
							definition={definition}
							id={id}
							isLanding={landed === id}
							key={id}
							placement={placement}
							shape={shape}
						/>
					))}
				</g>
				<g className="canvas-runs">
					{scene?.runs.map((run) => (
						<RunView
							d={routePath(run.drawn)}
							isSettling={settled === run.id}
							key={run.id}
							run={run}
						/>
					))}
					{scene?.joints.map(({ id, joint }) => (
						<JointMark id={id} joint={joint} key={id} />
					))}
				</g>
				<SimulateFlows />
			</g>
		</>
	);
};

const FrameRect = React.memo<{ id: string; frame: TCore.Frame }>((props) => {
	const { id, frame } = props;

	return (
		<rect
			className="canvas-frame"
			data-frame={id}
			height={frame.height}
			width={frame.width}
			x={frame.x}
			y={frame.y}
		/>
	);
});

const PlacementView = React.memo<TPlacementViewProps>((props) => {
	const { id, placement, shape, definition, artKeyName, isLanding } = props;
	const cx = useCanvasCx();
	const art = artKeyName != null ? cx.art.get(artKeyName) : null;
	const { width, height } = shape;

	return (
		<g
			aria-label={placement.label ?? definition.name}
			data-placement={id}
			role="img"
			transform={placementTransform(placement, shape, cx.$zoom.value)}
		>
			<g className={isLanding ? 'canvas-part-land' : undefined}>
				{shape.isTrueScale ? (
					art != null ? (
						<>
							<image
								data-art={art.key}
								height={height}
								href={art.url}
								preserveAspectRatio="none"
								width={width}
							/>
							<g data-live="" />
						</>
					) : (
						<PlainBox definition={definition} height={height} width={width} />
					)
				) : (
					<DashedBox artUrl={art?.url ?? null} artKeyName={art?.key ?? null} definition={definition} shape={shape} />
				)}
			</g>
		</g>
	);
});

interface TPlacementViewProps {
	id: string;
	placement: TCore.Placement;
	shape: TPartShape;
	definition: TCore.PartDefinition;
	artKeyName: string | null;
	isLanding: boolean;
}

/** A plain box at true size. The image sits inside it when there is one. */
const PlainBox: React.FC<{ definition: TCore.PartDefinition; width: number; height: number }> = (props) => {
	const { definition, width, height } = props;

	return (
		<>
			<rect className="canvas-plain-box" height={height} rx={Math.min(3, width / 8, height / 8)} width={width} />
			{definition.image != null ? <image height={height} href={definition.image} preserveAspectRatio="xMidYMid meet" width={width} /> : null}
		</>
	);
};

/** Not to scale, at a glance: the box is dashed, and its name sits above it like any part's. Its units are what `shapeScale` says. */
const DashedBox: React.FC<{ definition: TCore.PartDefinition; shape: TPartShape; artUrl: string | null; artKeyName: string | null }> = (props) => {
	const { definition, shape, artUrl, artKeyName } = props;
	const { width, height, inner } = shape;

	return (
		<>
			<rect className="canvas-dashed-box" height={height} rx={8} width={width} />
			{inner != null && artKeyName != null ? (
				<image data-art={artKeyName} height={inner.height} href={artUrl ?? undefined} preserveAspectRatio="xMidYMid meet" width={inner.width} x={inner.x} y={inner.y} />
			) : inner != null && definition.image != null ? (
				<image height={inner.height} href={definition.image} preserveAspectRatio="xMidYMid meet" width={inner.width} x={inner.x} y={inner.y} />
			) : null}
		</>
	);
};

const RunView = React.memo<{ run: TSceneRun; d: string; isSettling: boolean }>((props) => {
	const { run, d, isSettling } = props;

	return <RunLines className={isSettling ? 'canvas-run-settle' : undefined} d={d} data-run={run.id} run={run} />;
}, (previous, next) => previous.d === next.d && previous.isSettling === next.isSettling && previous.run.look.color === next.run.look.color && previous.run.look.pattern === next.run.look.pattern && previous.run.isUndecided === next.run.isUndecided && previous.run.width === next.run.width && previous.run.look.stripes[1] === next.run.look.stripes[1]);

const JointMark: React.FC<{ id: string; joint: TCore.Joint }> = (props) => {
	const { id, joint } = props;
	const cx = useCanvasCx();
	const scene = cx.scene;
	const point = scene != null ? anchorOf(scene, joint.a) : null;
	const other = scene != null ? anchorOf(scene, joint.b) : null;
	if (scene == null || point == null) {
		return null;
	}
	// Two joined parts drawn apart still read as joined, in the colour of what joins them
	const isApart = other != null && Math.hypot(point.x - other.x, point.y - other.y) > 1;
	const port = portOf(scene, joint.a)?.port;
	const color = port != null ? portLook(port, scene.kinds.get(port.kind)).color : 'var(--color-ink-2)';

	return (
		<>
			{isApart ? <path className="canvas-joint-line" d={routePath(autoRoute(point, other))} data-joint={id} style={{ stroke: color }} /> : null}
			<circle className="canvas-joint" cx={point.x} cy={point.y} data-joint={id} style={{ fill: color }} />
		</>
	);
};
