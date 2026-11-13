import type React from 'react';

/** A status's tone: on time, a tip, a Problem, or open */
export type TStatusTone = 'good' | 'warn' | 'bad' | 'neutral';

export function toneColor(tone: TStatusTone): string {
	return tone === 'good' ? 'var(--good)' : tone === 'warn' ? 'var(--warn)' : tone === 'bad' ? 'var(--bad)' : 'var(--text-tertiary)';
}

/**
 * A filled circle in the status color, with "!" for a Problem, like a macOS status light, so a red one never reads as
 * Stop or Record above the transport; Xcode's amber triangle for a tip; a hollow ring for what's open. Two tiers, like
 * Xcode's errors and warnings: a Problem breaks a note or the film, a tip can be ignored. The timeline keeps its
 * keyframe shapes
 */
export const StatusGlyph: React.FC<{ tone: TStatusTone; isTip?: boolean; size?: number }> = (props) => {
	const { tone, isTip = false, size = 14 } = props;
	return (
		<svg width={size} height={size} viewBox="-7 -7 14 14" aria-hidden>
			<StatusGlyphShape tone={tone} isTip={isTip} />
		</svg>
	);
};

/**
 * The status glyph's shapes centered on the origin in a 14 unit box, for an SVG of its own or the wall's. `outline` rings
 * it in that color, so it stands apart from the pieces under it
 */
export const StatusGlyphShape: React.FC<{ tone: TStatusTone; isTip?: boolean; outline?: string }> = (props) => {
	const { tone, outline } = props;
	// Amber only ever means a tip, so nothing amber reads as a Problem
	const isTip = props.isTip === true || tone === 'warn';
	const color = toneColor(isTip ? 'warn' : tone);
	if (isTip) {
		// An amber triangle with !, set low where it is widest
		return (
			<>
				<path d="M 0 -5.6 L 6.2 5 L -6.2 5 Z" fill={color} stroke={outline ?? color} strokeWidth={outline != null ? 1.5 : 1} strokeLinejoin="round" />
				<path d="M 0 -1.6 L 0 1.3 M 0 3.2 L 0 3.3" stroke="white" strokeWidth={1.6} strokeLinecap="round" />
			</>
		);
	}
	return (
		<>
			{tone === 'neutral' ? <circle r={4.4} fill="none" stroke={color} strokeWidth={1.3} /> : <circle r={tone === 'good' ? 4.5 : 6} fill={color} stroke={outline} strokeWidth={outline != null ? 1.5 : undefined} />}
			{tone === 'bad' ? <path d="M 0 -3.3 L 0 0.9 M 0 3.1 L 0 3.2" stroke="white" strokeWidth={1.7} strokeLinecap="round" /> : null}
		</>
	);
};
