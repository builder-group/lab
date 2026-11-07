import React from 'react';
import type { TVec2 } from '@/modules/project';
import { toPoints } from './PieceShapes';

/** Unity's collider green reads on every theme and wall; the dark halo keeps it visible on pale walls */
const HITBOX_COLOR = '#35e06b';
const HITBOX_HALO = 'rgb(0 0 0 / 0.45)';

/** Pieces' hitboxes as thin green outlines in screen space, in Film over the frame and in Track over the wall */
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
