import React from 'react';
import type { TAppLookDecor } from './AppLookPreviewCx';

// A decoration in Film's preview in the app's look, plainly: its simple shape in one neutral color, or an asset's
// outline, drawn in the item's own meters (x right, y down, centered) through a matrix that keeps it flat on the wall. Blender's frames
// show the real look.

/** Reads on Track's pale board without standing for any theme's color */
const FILL = '#9a9187';
const LINE = '#5f5850';

export const AppLookDecorShape: React.FC<{ decor: TAppLookDecor }> = (props) => {
	const { decor } = props;
	return (
		<g transform={decor.matrix} opacity={decor.opacity * (decor.item?.opacity ?? 1)}>
			<Shape decor={decor} />
		</g>
	);
};

const Shape: React.FC<{ decor: TAppLookDecor }> = (props) => {
	const { item, extent } = props.decor;
	// A Burst or a Color Wash has no place on the wall: Blender draws it where the marbles hit or over the whole frame
	if (item?.effect != null) return null;
	switch (item?.id) {
		case 'decor:bauble-red':
		case 'decor:bauble-gold':
		case 'decor:sphere':
			return <circle cx={0} cy={0} r={0.013} fill={FILL} stroke={LINE} strokeWidth={0.0008} />;
		case 'decor:ring':
			return <circle cx={0} cy={0} r={0.012} fill="none" stroke={FILL} strokeWidth={0.006} />;
		case 'decor:snowflake-gold':
			return (
				<g stroke={LINE} strokeWidth={0.0018} strokeLinecap="round">
					{[0, 60, 120].map((angle) => (
						<line key={angle} x1={0} y1={-0.016} x2={0} y2={0.016} transform={`rotate(${angle})`} />
					))}
				</g>
			);
		case 'decor:fairy-light':
			return (
				<>
					<path d="M -0.033 -0.004 Q 0 0.012 0.033 -0.004" fill="none" stroke={LINE} strokeWidth={0.0006} />
					{[-0.03, -0.02, -0.01, 0, 0.01, 0.02, 0.03].map((x) => (
						<circle key={x} cx={x} cy={0.004 - (x * x) / 0.11 + 0.002} r={0.0022} fill={FILL} />
					))}
				</>
			);
		case 'decor:star':
			return <polygon points={starPoints(0.016, 0.0068)} fill={FILL} stroke={LINE} strokeWidth={0.0008} strokeLinejoin="round" />;
		default:
			// An asset from a Pack or the project, whose shape the app can't know, see-through fog among them: its box as a
			// light tint with an outline, as Figma draws a placeholder, so it reads as a thing yet never covers the track.
			// Stacked items stay light, as four Fog Banks overlapping do
			if (item == null) return <rect x={-extent.x} y={-extent.y} width={extent.x * 2} height={extent.y * 2} fill={FILL} fillOpacity={0.12} stroke={LINE} strokeOpacity={0.7} strokeWidth={0.0008} />;
			// A gift or a cube: its box
			return <rect x={-extent.x} y={-extent.y} width={extent.x * 2} height={extent.y * 2} rx={Math.min(extent.x, extent.y) * 0.1} fill={FILL} stroke={LINE} strokeWidth={Math.min(extent.x, extent.y) * 0.06} />;
	}
};

function starPoints(outer: number, inner: number): string {
	return Array.from({ length: 10 }, (_, index) => {
		const radius = index % 2 === 0 ? outer : inner;
		const angle = (index / 10) * Math.PI * 2 - Math.PI / 2;
		return `${radius * Math.cos(angle)},${radius * Math.sin(angle)}`;
	}).join(' ');
}
