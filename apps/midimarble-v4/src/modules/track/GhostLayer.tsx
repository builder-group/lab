import React from 'react';
import type { TResolvedPiece } from '@/modules/simulation';
import type { TrackCx } from './TrackCx';
import { PieceBody, toPoints } from '@/modules/canvas';

/**
 * A hint's piece, dashed and see-through in its marble's color, like Figma's drop preview in one neutral color: a hint
 * never reads as an error. Red only when it doesn't fit, with its reason beside it or in the bar. Every hint stays dashed
 * at every zoom, red ones too, so none reads as a built piece; one short on screen takes finer dashes, so it still reads
 * as one piece, not as scraps
 */
/** How long a hint's piece has to be on screen, in CSS pixels, for its usual dashes to read as one piece */
const DASHED_FROM_PX = 30;

export const GhostPiece: React.FC<{ trackCx: TrackCx; piece: TResolvedPiece; scale: number; isOk: boolean; color: string }> = (props) => {
	const { trackCx, piece, scale, isOk, color } = props;
	const tint = isOk ? color : 'var(--bad)';
	const drawSolid = (): React.ReactNode => {
		const outline = trackCx.screenOutline(piece);
		const longest = longestSide(outline);
		// Colors come in as variables so dark mode can lighten the outline and raise the fill (styles.css)
		const style = { '--ghost-fill': tint, '--ghost-stroke': tint } as React.CSSProperties;
		return <polygon className="mm-ghost-piece" data-ok={isOk} points={toPoints(outline)} style={style} strokeWidth={1.25} strokeDasharray={longest >= DASHED_FROM_PX ? '4 3' : '2.5 2'} strokeLinejoin="round" />;
	};
	return <PieceBody projection={trackCx} piece={piece} scale={scale} opacity={0.75} dashed tint={tint} solid={drawSolid} />;
};

/** The longest side of an outline on screen, in CSS pixels */
export function longestSide(outline: readonly { x: number; y: number }[]): number {
	return Math.max(
		0,
		...outline.map((point, index) => {
			const next = outline[(index + 1) % outline.length] ?? point;
			return Math.hypot(next.x - point.x, next.y - point.y);
		})
	);
}
