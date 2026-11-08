import React from 'react';
import type { TVec2 } from '@/modules/project';
import { toPoints } from './PieceShapes';

/**
 * Neutral like Blender's wireframe overlay, dark in light and pale in dark, so a hitbox never reads as the green of a
 * note on time; the opposite halo keeps it visible over any piece or frame
 */
const HITBOX_COLOR = 'var(--hitbox-line)';
const HITBOX_HALO = 'var(--hitbox-halo)';

/** Pieces' hitboxes as thin neutral outlines in screen space, in Film over the frame and in Track over the wall */
export const HitboxPaths: React.FC<{ outlines: readonly { key: string; outlines: TVec2[][] }[] }> = (props) => (
	<>
		{props.outlines.map((item) => {
			const d = item.outlines
				.filter((outline) => outline.every((corner) => Number.isFinite(corner.x) && Number.isFinite(corner.y)))
				.map((outline) => `M${toPoints(outline)}Z`)
				.join(' ');
			return (
				<g key={item.key} data-hitbox>
					<path d={d} fill="none" stroke={HITBOX_HALO} strokeWidth={2.5} strokeLinejoin="round" />
					<path d={d} fill="none" stroke={HITBOX_COLOR} strokeWidth={1} strokeLinejoin="round" />
				</g>
			);
		})}
	</>
);
