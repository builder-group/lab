import React from 'react';
import type { THitResult, TPieceStatus } from '@/modules/simulation';
import { StatusGlyph, StatusGlyphShape } from './StatusMark';
import type { TTimingStatus } from './timing-status';

// Hit status colors always come with a glyph, so they stay readable without color: the status mark's own, the same
// in Layers, on the wall and in the bar (`StatusMark.tsx`)

/** A hit's status, or a warning about the piece itself: a `problem`, such as another marble's hit, or a `tip` */
export type TBadgeStatus = Exclude<THitResult['status'], 'open'> | 'problem' | 'tip';

/**
 * Each badge as the status mark draws it, two tiers like Xcode's errors and warnings: a Problem, red with !, breaks a note
 * or the film, Early or Late too, since Fix mends it; a tip is the amber triangle and can be ignored
 */
export const badgeStyles: Record<TBadgeStatus, { color: string; tone: TTimingStatus['tone']; label: string }> = {
	onTime: { color: 'var(--good)', tone: 'good', label: 'On Time' },
	drifting: { color: 'var(--bad)', tone: 'bad', label: 'Early or Late' },
	missed: { color: 'var(--bad)', tone: 'bad', label: 'Missed' },
	blocked: { color: 'var(--bad)', tone: 'bad', label: 'Blocked' },
	waiting: { color: 'var(--text-tertiary)', tone: 'neutral', label: 'Waiting' },
	problem: { color: 'var(--bad)', tone: 'bad', label: 'Problem' },
	tip: { color: 'var(--warn)', tone: 'warn', label: 'Tip' }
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

/** Badge glyph centered on the origin, for use inside an SVG: the status mark's, ringed in the wall's color */
export const StatusBadge: React.FC<{ status: TBadgeStatus; radius?: number }> = (props) => {
	const { status, radius = 6 } = props;
	return (
		<g transform={`scale(${radius / 6})`}>
			<StatusGlyphShape tone={badgeStyles[status].tone} isTip={status === 'tip'} outline="var(--canvas)" />
		</g>
	);
};

/** Standalone status icon for lists and the inspector: the status mark, small; an open note's hollow ring without a status */
export const StatusIcon: React.FC<{ status: TBadgeStatus | null; size?: number; label?: string | undefined }> = (props) => {
	const { status, size = 12 } = props;
	const label = status == null ? 'Open' : (props.label ?? badgeStyles[status].label);
	return (
		<span className="inline-flex shrink-0" role="img" aria-label={label} title={label}>
			<StatusGlyph tone={status == null ? 'neutral' : badgeStyles[status].tone} isTip={status === 'tip'} size={size} />
		</span>
	);
};
