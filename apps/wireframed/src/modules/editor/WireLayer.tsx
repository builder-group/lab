import React from 'react';
import type { CableLayer } from '@/modules/diagram/wire-style';
import { bundleChipLayout, bundleChipRows, bundleChipSpot, bundleChipText, bundleHalfWidth, bundleSegmentHandle, bundleTies, pointAlong, polylinePoints, wireLabelPosition, type Bundle, type DiagramWire, type Point } from '@/modules/diagram';

const SELECTION_COLOR = 'hsl(39 100% 49%)';
const WIRE_HIT_WIDTH = 12;
const NUMBER_OFFSET = 14;

export interface WireFlow {
	live: boolean;
	amps: number | null;
	backwards: boolean;
}

/** Spots a little way along each end of a wire, for its cable number. */
function endPoints(points: Point[]): [Point, Point] | null {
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

export const WireView = React.memo(function WireView(props: {
	wire: DiagramWire;
	points: Point[];
	color: string;
	thickness: number;
	layers: CableLayer[];
	index: number;
	label: string;
	fontSize: number;
	cableNumber: string | null;
	isSelected: boolean;
	isHovered: boolean;
	isSimulating: boolean;
	flow: WireFlow | undefined;
}) {
	const { wire, points, color, thickness, layers, index, label, fontSize, cableNumber, isSelected, isHovered, isSimulating, flow } = props;
	const middle = wire.labelPosition != null ? pointAlong(points, wire.labelPosition) : wireLabelPosition(points, index);
	const isDead = isSimulating && !flow?.live;
	const isFlowing = !!flow?.live && (flow.amps ?? 0) > 0;
	const line = polylinePoints(points);
	const ends = cableNumber ? endPoints(points) : null;
	return (
		<g data-wire-id={wire.id} className="cursor-pointer">
			<polyline data-wire-line points={line} fill="none" stroke="transparent" strokeWidth={WIRE_HIT_WIDTH} />
			{isSelected || isHovered ? (
				<polyline
					data-wire-line
					points={line}
					fill="none"
					stroke={SELECTION_COLOR}
					strokeOpacity={isSelected ? 0.45 : 0.25}
					strokeWidth={thickness + 5}
					strokeLinejoin="round"
				/>
			) : null}
			{isSimulating ? (
				<polyline
					data-wire-line
					points={line}
					fill="none"
					stroke={isDead ? 'hsl(214 12% 75%)' : color}
					strokeWidth={thickness}
					strokeLinejoin="round"
					{...(isFlowing ? { strokeDasharray: '8 6', className: flow?.backwards ? 'wire-flow-backwards' : 'wire-flow' } : {})}
				/>
			) : (
				layers.map((layer, layerIndex) => (
					<polyline
						key={layerIndex}
						data-wire-line
						points={line}
						fill="none"
						stroke={layer.color}
						strokeWidth={layer.width}
						strokeLinejoin="round"
						{...(layer.band ? { strokeDasharray: `${layer.band} ${layer.band}`, strokeDashoffset: layer.band } : {})}
					/>
				))
			)}
			{label && middle ? (
				<text
					data-wire-label
					x={middle.x}
					y={middle.y - 6}
					textAnchor="middle"
					fontSize={fontSize}
					fill="hsl(215 25% 25%)"
					stroke="hsl(210 20% 98%)"
					strokeWidth={3}
					paintOrder="stroke"
				>
					{label}
				</text>
			) : null}
			{ends?.map((end, endIndex) => (
				<text
					key={endIndex}
					data-wire-label
					x={end.x}
					y={end.y - 4}
					textAnchor="middle"
					fontSize={Math.max(fontSize - 1, 7)}
					fontWeight={600}
					fill="hsl(215 25% 25%)"
					stroke="hsl(210 20% 98%)"
					strokeWidth={3}
					paintOrder="stroke"
				>
					{cableNumber}
				</text>
			))}
		</g>
	);
});

const TIE_WIDTH = 2;
const SEGMENT_REACH = 8;
const END_REACH = 14;

/** A bundle on the canvas: its ties and chip, plus handles for its span and stretches once selected. */
export const BundleOverlay = React.memo(function BundleOverlay(props: { bundle: Bundle; spine: Point[]; isSelected: boolean; scale: number; fontSize: number; colourOf: (wireId: string) => string }) {
	const { bundle, spine, isSelected, scale, fontSize, colourOf } = props;
	const halfWidth = bundleHalfWidth(bundle);
	const line = polylinePoints(spine);
	const chipText = bundleChipText(bundle);
	const chip = chipText ? bundleChipSpot(spine, bundle.spec.labelPosition) : null;
	const first = spine[0] as Point;
	const last = spine[spine.length - 1] as Point;
	const chipLayout = bundleChipLayout(bundleChipRows(bundle), fontSize);
	const chipWidth = chipLayout.width;
	const reach = (distance: number): number => distance * Math.min(1 / Math.max(scale, 0.01), 4);
	const stretches = spine.slice(0, -1).map((point, index) => {
		const next = spine[index + 1] as Point;
		return { point, next, index, isHorizontal: Math.abs(next.x - point.x) >= Math.abs(next.y - point.y) };
	});
	return (
		<g data-bundle-overlay={bundle.id}>
			<polyline data-bundle-id={bundle.id} points={line} fill="none" stroke="transparent" strokeWidth={halfWidth * 2} className="cursor-pointer" />
			{isSelected ? <polyline points={line} pointerEvents="none" fill="none" stroke={SELECTION_COLOR} strokeOpacity={0.3} strokeWidth={halfWidth * 2} strokeLinejoin="round" /> : null}
			<g pointerEvents="none" stroke="hsl(215 15% 35%)" strokeWidth={TIE_WIDTH / Math.max(scale, 0.5)} strokeLinecap="round">
				{bundleTies(spine, bundle.tieSpacing, halfWidth).map(([from, to]) => (
					<line key={`${from.x},${from.y}`} x1={from.x} y1={from.y} x2={to.x} y2={to.y} />
				))}
			</g>
			{isSelected
				? stretches.map(({ point, next, index, isHorizontal }) => (
						<line
							key={index}
							data-bundle-id={bundle.id}
							data-bundle-segment={index}
							x1={point.x}
							y1={point.y}
							x2={next.x}
							y2={next.y}
							stroke="transparent"
							strokeWidth={reach(SEGMENT_REACH) * 2}
							className={isHorizontal ? 'cursor-ns-resize' : 'cursor-ew-resize'}
						/>
					))
				: null}
			{chip ? (
				<g data-bundle-id={bundle.id} data-bundle-chip="" className="cursor-grab" transform={chip.vertical ? `rotate(-90 ${chip.x} ${chip.y})` : undefined}>
					<rect x={chip.x - chipWidth / 2} y={chip.y - chipLayout.height / 2} width={chipWidth} height={chipLayout.height} rx={4} fill="hsl(210 20% 98%)" stroke="hsl(215 15% 55%)" />
					{bundleChipRows(bundle).label ? (
						<text x={chip.x} y={chip.y + chipLayout.titleY} textAnchor="middle" dominantBaseline="central" fontSize={chipLayout.titleSize} fontWeight={700} fill="hsl(215 25% 25%)" pointerEvents="none">
							{bundleChipRows(bundle).label}
						</text>
					) : null}
					{chipLayout.rows.map((row) => (
						<React.Fragment key={row.wireId ?? 'all'}>
							{row.wireId ? <rect data-bundle-swatch={row.wireId} x={chip.x + row.swatchX} y={chip.y + row.y - chipLayout.swatch.height / 2} width={chipLayout.swatch.width} height={chipLayout.swatch.height} rx={chipLayout.swatch.radius} fill={colourOf(row.wireId)} stroke="hsl(215 15% 35%)" strokeOpacity={0.4} strokeWidth={0.75} pointerEvents="none" /> : null}
							<text x={chip.x + row.textX} y={chip.y + row.y} dominantBaseline="central" fontSize={fontSize} fontWeight={600} fill="hsl(215 25% 25%)" pointerEvents="none">
								{row.text}
							</text>
						</React.Fragment>
					))}
				</g>
			) : null}
			{isSelected ? (
				<>
					{stretches.map(({ point, next, index }) => {
						const handle = bundleSegmentHandle(point, next, chip ? { x: chip.x, y: chip.y, length: chipWidth } : null);
						if (!handle) return null;
						return <rect key={index} data-bundle-handle-mark={index} pointerEvents="none" x={handle.x - 5} y={handle.y - 5} width={10} height={10} rx={2} fill="white" stroke={SELECTION_COLOR} strokeWidth={2} />;
					})}
					{(['start', 'end'] as const).map((end) => {
						const point = end === 'start' ? first : last;
						return (
							<g key={end}>
								<circle data-bundle-id={bundle.id} data-bundle-handle={end} cx={point.x} cy={point.y} r={reach(END_REACH)} fill="transparent" className="cursor-grab" />
								<circle pointerEvents="none" cx={point.x} cy={point.y} r={7} fill="white" stroke={SELECTION_COLOR} strokeWidth={2} />
							</g>
						);
					})}
				</>
			) : null}
		</g>
	);
});
