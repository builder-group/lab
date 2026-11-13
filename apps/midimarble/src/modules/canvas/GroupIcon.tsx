import { Folder } from 'lucide-react';
import React from 'react';
import type { TPatternKind } from '@/modules/building';
import { PieceIcon } from './piece-icons';

/**
 * Each Pattern's shape, drawn as lucide draws its glyphs, so a live Pattern reads as what it makes. A Zigzag Array is
 * Track's Zigzag; a Line Array and a Scatter are dots in a line and dots strewn about, filled at 4 units across so they read at 14 px
 * as strongly as the line shapes, where stroked points would be specks
 */
const SHAPES: Record<TPatternKind | 'switchback' | 'line' | 'scatter', string | [number, number][]> = {
	zigzag: 'M5 4 19 9 5 14 19 19',
	line: [
		[5, 12],
		[12, 12],
		[19, 12]
	],
	scatter: [
		[6, 6],
		[17, 5],
		[12, 12],
		[5, 18],
		[18, 17]
	],
	staircase: 'M4 5h5v5h5v5h5v5',
	// A rail that goes out and comes back, as a Curved Rail holds the marble through a rest
	longRail: 'M17 4C5 5 5 19 17 20',
	// Straight runs one under another with round turns, as a Switchback holds the marble through a long rest
	switchback: 'M4 5h13a3 3 0 0 1 0 6H7a3 3 0 0 0 0 6h13'
};

const PatternShape: React.FC<{ kind: keyof typeof SHAPES; size: number }> = (props) => {
	const { kind, size } = props;
	const shape = SHAPES[kind];
	return (
		<svg className="mm-group-icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
			{typeof shape === 'string' ? <path d={shape} /> : shape.map(([x, y]) => <circle key={`${x},${y}`} cx={x} cy={y} r={2} fill="currentColor" stroke="none" />)}
		</svg>
	);
};

/**
 * What a kind in the bar's dropdown makes: a Pattern's shape, as in Layers and the strip, or the Platform's piece icon, so
 * Patterns read apart from the one piece. Null for a command
 */
export const KindIcon: React.FC<{ kind: string; size?: number }> = (props) => {
	const { kind, size = 14 } = props;
	if (kind === 'platform') return <PieceIcon type="platform" size={size} />;
	return kind in SHAPES ? <PatternShape kind={kind as keyof typeof SHAPES} size={size} /> : null;
};

/**
 * A Group's icon wherever it shows, in Layers, the strip, the bar and the inspector: a live Pattern's shape, a plain
 * Group's folder, so Flatten visibly turns one into the other
 */
export const GroupIcon: React.FC<{ group: { pattern?: { kind: string } | undefined }; size?: number }> = (props) => {
	const { group, size = 14 } = props;
	const kind = group.pattern?.kind;
	if (kind == null || !(kind in SHAPES)) return <Folder size={size} strokeWidth={1.75} aria-hidden />;
	return <PatternShape kind={kind as keyof typeof SHAPES} size={size} />;
};
