import React from 'react';
import type { THitResult, TPieceStatus } from '@/modules/simulation';

// Hit status colors always come with a glyph, so they stay readable without color

/** A hit's status, or `struck` for a piece another marble hits outside a note */
export type TBadgeStatus = Exclude<THitResult['status'], 'open'> | 'struck';

export const badgeStyles: Record<TBadgeStatus, { color: string; glyph: string; label: string }> = {
	onTime: { color: 'var(--good)', glyph: 'M -2.6 0.2 L -0.8 2 L 2.6 -1.8', label: 'On Time' },
	drifting: { color: 'var(--warn)', glyph: 'M -2.8 0.8 C -1.6 -1.4 -0.4 -1.2 0 0 C 0.4 1.2 1.6 1.4 2.8 -0.8', label: 'Early or Late' },
	missed: { color: 'var(--bad)', glyph: 'M -2.2 -2.2 L 2.2 2.2 M 2.2 -2.2 L -2.2 2.2', label: 'Missed' },
	blocked: { color: 'var(--bad)', glyph: 'M 0 -2.8 L 0 0.8 M 0 2.6 L 0 2.7', label: 'Blocked' },
	// Three dots, like a pause in the run
	waiting: { color: 'var(--text-tertiary)', glyph: 'M -2.4 0 L -2.3 0 M 0 0 L 0.1 0 M 2.4 0 L 2.5 0', label: 'Waiting' },
	// Two strokes meeting, an impact
	struck: { color: 'var(--warn)', glyph: 'M -2.6 -2.2 L 0 0.6 L 2.6 -2.2 M 0 0.6 L 0 2.8', label: 'Hit by Another Marble' }
};

/** The badge beside a piece: what its hit's dot can't say. A hit with a dot carries its own status, scenery has none. */
export function badgeStatus(pieceStatus: TPieceStatus | undefined, hit: THitResult | undefined): TBadgeStatus | null {
	if (hit?.dot != null) return null;
	if (pieceStatus === 'blocked') return 'blocked';
	if (pieceStatus === 'unreached') return 'missed';
	if (hit == null || hit.status === 'open') return null;
	return hit.status;
}

/**
 * The badge on a piece's row in Layers, which has no dot beside it to carry the status: the note's own, or the piece's
 * when the run never plays it. On time and open stay quiet
 */
export function layerStatus(pieceStatus: TPieceStatus | undefined, hit: THitResult | undefined): TBadgeStatus | null {
	if (pieceStatus === 'blocked') return 'blocked';
	if (pieceStatus === 'unreached') return 'missed';
	if (hit == null || hit.status === 'open' || hit.status === 'onTime') return null;
	return hit.status;
}

/** Whether a badge is a lesser one, drawn quieter so the worst stands out: amber and gray, against red */
export function isQuietBadge(status: TBadgeStatus): boolean {
	return badgeStyles[status].color !== 'var(--bad)';
}

/** Badge glyph centered on the origin, for use inside an SVG */
export const StatusBadge: React.FC<{ status: TBadgeStatus; radius?: number }> = (props) => {
	const { status, radius = 6 } = props;
	const style = badgeStyles[status];
	const scale = radius / 6;
	return (
		<>
			<circle r={radius} fill={style.color} stroke="var(--canvas)" strokeWidth={1.5} />
			<path d={style.glyph} transform={`scale(${scale})`} fill="none" stroke="white" strokeWidth={1.4 / scale} strokeLinecap="round" strokeLinejoin="round" />
		</>
	);
};

/** Standalone status icon for lists and the inspector. `isQuiet` draws it as a tint with the glyph in its color, for a lesser badge beside a worse one */
export const StatusIcon: React.FC<{ status: TBadgeStatus | null; size?: number; isQuiet?: boolean }> = (props) => {
	const { status, size = 12, isQuiet = false } = props;
	if (status == null) {
		return (
			<svg width={size} height={size} viewBox="-6 -6 12 12" aria-label="Open">
				<circle r={4} fill="none" stroke="var(--text-tertiary)" strokeWidth={1.2} />
			</svg>
		);
	}
	const style = badgeStyles[status];
	return (
		<svg width={size} height={size} viewBox="-6 -6 12 12" role="img" aria-label={style.label}>
			<circle r={6} fill={style.color} fillOpacity={isQuiet ? 0.2 : 1} />
			<path d={style.glyph} fill="none" stroke={isQuiet ? style.color : 'white'} strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round" />
		</svg>
	);
};
