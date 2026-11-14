import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { HitboxPaths } from '@/modules/canvas';
import type { AppLookPreviewCx } from './AppLookPreviewCx';

/**
 * What a marble touches, over the film frame: with the Selection overlay the selected piece's hitbox as a thin outline,
 * and with the Hitboxes overlay every piece's, like Unity's collider gizmos. It lies above the app's look and Blender's preview frames, which follow
 * the same camera, so a skin that looks bigger than its hitbox shows on either.
 */
export const HitboxOverlay: React.FC<{ look: AppLookPreviewCx }> = (props) => {
	const { look } = props;
	const studio = look.studio;
	useFeatureState(look.$frame);
	const selection = useFeatureState(studio.$selection);
	const overlays = useFeatureState(studio.$overlays);
	const pieces = overlays.hitboxes ? look.shownPieces() : overlays.selection ? look.pieces().filter((piece) => selection.includes(piece.pieceId)) : [];
	if (!pieces.length) return null;

	return (
		<svg className="mm-scene pointer-events-none absolute inset-0 h-full w-full overflow-visible" aria-hidden data-hitboxes>
			<HitboxPaths outlines={pieces.map((piece) => ({ key: piece.pieceId, outlines: look.hitboxOutline(piece) }))} />
		</svg>
	);
};
