import React from 'react';
import { boardArtwork, boardDevicesOf, hasLiveBoardArt, type ArtPrimitive, type DiagramNode } from '@/modules/diagram';

export const boardDevices = boardDevicesOf;

function Primitive(props: { item: ArtPrimitive }) {
	const { item } = props;
	switch (item.kind) {
		case 'rect':
			return <rect x={item.x} y={item.y} width={Math.max(item.width, 0)} height={Math.max(item.height, 0)} rx={item.radius} fill={item.fill} opacity={item.opacity} />;
		case 'circle':
			return <circle cx={item.cx} cy={item.cy} r={item.r} fill={item.fill ?? 'none'} stroke={item.stroke} strokeWidth={item.strokeWidth} />;
		case 'lines':
			return <path d={item.points.map((line) => `M${line.map(([x, y]) => `${x} ${y}`).join('L')}`).join('')} fill="none" stroke={item.stroke} strokeWidth={item.strokeWidth} />;
	}
}

/** A distribution board's enclosure and live modules, drawn from its device list. */
export const BoardDevices = React.memo(function BoardDevices(props: { node: DiagramNode; deviceStates?: Record<string, string> | undefined }) {
	const { node, deviceStates } = props;
	if (!hasLiveBoardArt(node)) return null;
	const items = boardArtwork(node, deviceStates);
	return (
		<g pointerEvents="none" transform={`translate(${node.x} ${node.y})`}>
			{items.map((item, index) => (
				<Primitive key={index} item={item} />
			))}
		</g>
	);
});
