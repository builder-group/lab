import React from 'react';
import type { THitResult, TPieceStatus } from '@/modules/simulation';

// Hit status colors always come with a glyph, so they stay readable without color

/** A hit's status, or a warning about the piece itself: a `problem`, such as another marble's hit, or a `tip` */
export type TBadgeStatus = Exclude<THitResult['status'], 'open'> | 'problem' | 'tip';

export const badgeStyles: Record<TBadgeStatus, { color: string; glyph: string; label: string; isTriangle?: boolean }> = {
	onTime: { color: 'var(--good)', glyph: 'M -2.6 0.2 L -0.8 2 L 2.6 -1.8', label: 'On Time' },
	drifting: { color: 'var(--warn)', glyph: 'M -2.8 0.8 C -1.6 -1.4 -0.4 -1.2 0 0 C 0.4 1.2 1.6 1.4 2.8 -0.8', label: 'Early or Late' },
	missed: { color: 'var(--bad)', glyph: 'M -2.2 -2.2 L 2.2 2.2 M 2.2 -2.2 L -2.2 2.2', label: 'Missed' },
	blocked: { color: 'var(--bad)', glyph: 'M 0 -2.8 L 0 0.8 M 0 2.6 L 0 2.7', label: 'Blocked' },
	// Three dots, like a pause in the run
	waiting: { color: 'var(--text-tertiary)', glyph: 'M -2.4 0 L -2.3 0 M 0 0 L 0.1 0 M 2.4 0 L 2.5 0', label: 'Waiting' },
	// A Problem with the piece rather than its note, red with ! as a Blocked note is
	problem: { color: 'var(--bad)', glyph: 'M 0 -2.8 L 0 0.8 M 0 2.6 L 0 2.7', label: 'Problem' },
	// Xcode's warning: an amber triangle with !, set low where the triangle is widest
	tip: { color: 'var(--warn)', glyph: 'M 0 -1.6 L 0 1.2 M 0 3.1 L 0 3.2', label: 'Tip', isTriangle: true }
};

/** How bad a badge is, so a row that stands for several pieces shows its worst */
const BADGE_RANK: Record<TBadgeStatus, number> = { onTime: 0, waiting: 1, tip: 2, drifting: 3, problem: 4, missed: 5, blocked: 5 };

/** The worst of several badges, or null when none needs one */
export function worstBadge(statuses: readonly (TBadgeStatus | null)[]): TBadgeStatus | null {
	return statuses.reduce<TBadgeStatus | null>((worst, status) => (status != null && (worst == null || BADGE_RANK[status] > BADGE_RANK[worst]) ? status : worst), null);
}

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

/**
 * Whether a badge is a lesser one, drawn as a tint so the worst stands out: amber and gray, and a Problem with the piece
 * rather than its note, red but quieter than a note that's Blocked or Missed
 */
export function isQuietBadge(status: TBadgeStatus): boolean {
	return badgeStyles[status].color !== 'var(--bad)' || status === 'problem';
}

/** A rounded triangle in the badge's 12 px box, for a warning */
const TRIANGLE = 'M 0 -5.4 L 5.7 4.7 L -5.7 4.7 Z';

/** Badge glyph centered on the origin, for use inside an SVG */
export const StatusBadge: React.FC<{ status: TBadgeStatus; radius?: number }> = (props) => {
	const { status, radius = 6 } = props;
	const style = badgeStyles[status];
	const scale = radius / 6;
	return (
		<>
			{style.isTriangle === true ? <path d={TRIANGLE} transform={`scale(${scale})`} fill={style.color} stroke="var(--canvas)" strokeWidth={1.5 / scale} strokeLinejoin="round" /> : <circle r={radius} fill={style.color} stroke="var(--canvas)" strokeWidth={1.5} />}
			<path d={style.glyph} transform={`scale(${scale})`} fill="none" stroke="white" strokeWidth={1.4 / scale} strokeLinecap="round" strokeLinejoin="round" />
		</>
	);
};

/**
 * A quiet red Problem is a red ring round a light tint, with its glyph in red: the ring gives it an edge on the dark
 * sidebar, where a tint alone sank into the gray, and it stays hollow beside a Blocked note's solid red
 */
const QUIET_RING: Partial<Record<TBadgeStatus, boolean>> = { problem: true };

/** Standalone status icon for lists and the inspector. `isQuiet` draws it as a tint with the glyph in its color, for a lesser badge beside a worse one */
export const StatusIcon: React.FC<{ status: TBadgeStatus | null; size?: number; isQuiet?: boolean; label?: string | undefined }> = (props) => {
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
		<svg width={size} height={size} viewBox="-6 -6 12 12" role="img" aria-label={props.label ?? style.label}>
			<title>{props.label ?? style.label}</title>
			{style.isTriangle === true ? <path d={TRIANGLE} fill={style.color} fillOpacity={isQuiet ? 0.25 : 1} stroke={style.color} strokeWidth={1} strokeLinejoin="round" /> : isQuiet && QUIET_RING[status] === true ? <circle r={5.35} fill={style.color} fillOpacity={0.16} stroke={style.color} strokeWidth={1.3} /> : <circle r={6} fill={style.color} fillOpacity={isQuiet ? 0.2 : 1} />}
			<path d={style.glyph} fill="none" stroke={isQuiet ? style.color : 'white'} strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round" />
		</svg>
	);
};
