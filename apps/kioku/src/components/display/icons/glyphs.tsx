import React from 'react';
import type { TIconProps } from './types';

/*
 * Kioku's own glyphs, drawn for Kioku on Lucide's 24px grid with its 2px round strokes, so they sit beside Lucide's
 * icons without showing a seam
 */

/**
 * A change made outside Kioku, by another editor, a script or git: a page with a dashed edge, since Kioku didn't
 * write it, and a pen
 */
export const OutsideEditIcon: React.FC<TIconProps> = (props) => {
	const { size = 24, strokeWidth = 2, absoluteStrokeWidth: _, ...rest } = props;
	return (
		<svg
			width={size}
			height={size}
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth={strokeWidth}
			strokeLinecap="round"
			strokeLinejoin="round"
			aria-hidden
			{...rest}
		>
			<path d="M10 22H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8l6 6v2" strokeDasharray="3 3.2" />
			<path d="M14 2v6h6" />
			<path d="M19.4 12.6a1.9 1.9 0 0 1 2.7 2.7L16 21.4l-3.5 1 1-3.5z" />
		</svg>
	);
};
