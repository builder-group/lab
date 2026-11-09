import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { HitboxPaths } from '@/modules/canvas';
import type { DraftPreviewCx } from './DraftPreviewCx';

/**
 * What a marble touches, over the film frame: the selected piece's hitbox as a thin outline, and with the Hitboxes overlay
 * every piece's, like Unity's collider gizmos. It lies above the Draft Preview and Blender's preview frames, which follow
 * the same camera, so a skin that looks bigger than its hitbox shows on either.
 */
export const HitboxOverlay: React.FC<{ draft: DraftPreviewCx }> = (props) => {
	const { draft } = props;
	const studio = draft.studio;
	useFeatureState(draft.$frame);
	const selection = useFeatureState(studio.$selection);
	const { hitboxes } = useFeatureState(studio.$overlays);
	const pieces = hitboxes ? draft.shownPieces() : draft.pieces().filter((piece) => selection.includes(piece.pieceId));
	if (!pieces.length) return null;

	return (
		<svg className="mm-scene pointer-events-none absolute inset-0 h-full w-full overflow-visible" aria-hidden data-hitboxes>
			<HitboxPaths outlines={pieces.map((piece) => ({ key: piece.pieceId, outlines: draft.hitboxOutline(piece) }))} />
		</svg>
	);
};
