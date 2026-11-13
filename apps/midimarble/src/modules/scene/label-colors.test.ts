import { describe, expect, it } from 'vitest';
import type { TPiece, TProject } from '@/modules/project';
import { PLAIN_PIECE_COLOR, themePlatformColor } from './display-colors';
import { pieceMarbleColor, trackPieceColors } from './label-colors';

const MARBLE = '#3478f6';
const OWN = '#e0622e';

function project(pieces: Partial<TPiece>[]): TProject {
	return { track: { pieces, groups: [] }, marbles: [{ id: 'marble', labelColor: MARBLE, hits: [] }] } as unknown as TProject;
}

const played: TPiece = { id: 'a', type: 'platform', params: {}, angle: 0, place: { kind: 'plays', marbleId: 'marble', hitId: 'h', contactAt: 0.5 } };
const free: TPiece = { id: 'b', type: 'platform', params: {}, angle: 0, place: { kind: 'free', position: { x: 0, y: 0 } } };

describe('pieceMarbleColor function', () => {
	// One color per object (owner, 8 Nov): a piece's own label color is only on its Layers icon, so it no longer wins here
	it("should take its marble's color, never its own label color, and none without a marble", () => {
		expect(pieceMarbleColor(project([played]), played)).toBe(MARBLE);
		expect(pieceMarbleColor(project([{ ...played, labelColor: OWN }]), { ...played, labelColor: OWN })).toBe(MARBLE);
		expect(pieceMarbleColor(project([{ ...free, labelColor: OWN }]), { ...free, labelColor: OWN })).toBeNull();
	});
});

describe('trackPieceColors function', () => {
	it('should read a recolored marble from the new project state', () => {
		// Prepare: with two marbles a piece wears its marble's own swatch, which a new color changes
		const one = project([played]);
		const before = { ...one, marbles: [...one.marbles, { id: 'other', labelColor: '#ff9f0a', hits: [] }] } as TProject;
		const after = { ...before, marbles: [{ ...before.marbles[0], labelColor: '#00ff00' }, ...before.marbles.slice(1)] } as TProject;

		// Act
		const first = trackPieceColors(before, played.id, 'platform');
		const second = trackPieceColors(after, played.id, 'platform');

		// Assert
		expect(first.bar).not.toBe(second.bar);
		expect(trackPieceColors(before, played.id, 'platform')).toBe(first);
	});

	it('should draw a piece with no color as plain Pegboard wood, whatever the theme', () => {
		expect(trackPieceColors(project([free]), 'b', 'platform').bar).toBe(PLAIN_PIECE_COLOR);
	});

	it('should give the same object for the same color, so memoized shapes stay put', () => {
		const shown = project([played]);
		expect(trackPieceColors(shown, 'a', 'platform')).toBe(trackPieceColors(shown, 'a', 'platform'));
	});
});

describe('the skin None', () => {
	it('should draw in its color in every theme, and no other skin takes the label color', () => {
		for (const theme of ['pegboard', 'studio', 'neon']) {
			expect(themePlatformColor(theme, { color: OWN, skin: { assetId: 'platform:none' } })).toBe(OWN);
		}
	});
});
