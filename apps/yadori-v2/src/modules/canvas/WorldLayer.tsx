import { useFeatureState } from 'feature-react/state';
import React from 'react';
import type { TCore } from '@/environment/core';
import { artKey } from './art';
import { useCanvasCx } from './CanvasProvider';
import { placementTransform, type TPartShape } from './geometry';
import { autoRoute, routePath } from './routes';
import { anchorOf, type TSceneRun } from './scene';
import { SimulateFlows } from './Simulate';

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
					return art != null ? (
						<symbol
							dangerouslySetInnerHTML={{ __html: art.symbolMarkup }}
							id={art.symbolId}
							key={key}
							overflow="visible"
							viewBox={art.viewBox}
						/>
					) : null;
				})}
			</defs>
			<g
				data-testid="canvas-world"
				ref={(element) => {
					cx.dom.world = element;
					if (element != null) {
						element.style.setProperty('--z', String(cx.$zoom.value));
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
							d={routePath(run.route)}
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
								href={art.url ?? undefined}
								preserveAspectRatio="none"
								width={width}
							/>
							<g data-live="" />
						</>
					) : (
						<PlainBox definition={definition} height={height} width={width} />
					)
				) : (
					<DashedBox artUrl={art?.url ?? null} artKeyName={art?.key ?? null} definition={definition} size={width} />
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

/** Not to scale, at a glance: dashed, with "size unknown". Its units are what `shapeScale` says. */
const DashedBox: React.FC<{ definition: TCore.PartDefinition; size: number; artUrl: string | null; artKeyName: string | null }> = (props) => {
	const { definition, size, artUrl, artKeyName } = props;
	const inner = size - 28;

	return (
		<>
			<rect className="canvas-dashed-box" height={size - 1} rx={9} width={size - 1} x={0.5} y={0.5} />
			{artKeyName != null ? (
				<image data-art={artKeyName} height={inner - 18} href={artUrl ?? undefined} preserveAspectRatio="xMidYMid meet" width={inner} x={14} y={10} />
			) : definition.image != null ? (
				<image height={inner - 18} href={definition.image} preserveAspectRatio="xMidYMid meet" width={inner} x={14} y={10} />
			) : (
				<foreignObject height={inner - 12} width={size - 16} x={8} y={10}>
					<div className="text-label text-ink line-clamp-4 font-medium">{definition.name}</div>
				</foreignObject>
			)}
			<text className="canvas-size-unknown" x={size / 2} y={size - 10}>
				size unknown
			</text>
		</>
	);
};

const RunView = React.memo<{ run: TSceneRun; d: string; isSettling: boolean }>((props) => {
	const { run, d, isSettling } = props;
	const { look, isUndecided, width, id } = { ...run, id: run.id };
	const style = { '--line': look.color, '--w': width != null ? `${width}px` : '0px' } as React.CSSProperties;
	const pattern = isUndecided ? 'undecided' : look.pattern;

	return (
		<g className={isSettling ? 'canvas-run-settle' : undefined} data-pattern={pattern} data-run={id} style={style}>
			<path className="canvas-run" d={d} />
			{pattern === 'hollow' ? <path className="canvas-run-bore" d={d} /> : null}
			{pattern === 'multi' || look.stripes.length > 1 ? (
				<path className="canvas-run-stripe" d={d} style={{ '--stripe': look.stripes[1] ?? 'var(--color-canvas)' } as React.CSSProperties} />
			) : null}
		</g>
	);
}, (previous, next) => previous.d === next.d && previous.isSettling === next.isSettling && previous.run.look.color === next.run.look.color && previous.run.look.pattern === next.run.look.pattern && previous.run.isUndecided === next.run.isUndecided && previous.run.width === next.run.width && previous.run.look.stripes[1] === next.run.look.stripes[1]);

const JointMark: React.FC<{ id: string; joint: TCore.Joint }> = (props) => {
	const { id, joint } = props;
	const cx = useCanvasCx();
	const point = cx.scene != null ? anchorOf(cx.scene, joint.a) : null;
	const other = cx.scene != null ? anchorOf(cx.scene, joint.b) : null;
	if (point == null) {
		return null;
	}
	// Two joined parts drawn apart still read as joined
	const isApart = other != null && Math.hypot(point.x - other.x, point.y - other.y) > 1;

	return (
		<>
			{isApart ? <path className="canvas-joint-line" d={routePath(autoRoute(point, other))} /> : null}
			<circle className="canvas-joint" cx={point.x} cy={point.y} data-joint={id} />
		</>
	);
};
