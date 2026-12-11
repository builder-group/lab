import React from 'react';
import type { TIconProps } from '@/components';

/**
 * Kioku's mark, a K of an open book's two pages and a foot, in the text color. The app's icon is the same mark on
 * its red tile, generated from `src-tauri/icons/app-icon.png` by `pnpm icons`.
 */
export const LogoIcon: React.FC<TIconProps> = (props) => {
	const { size = 24, absoluteStrokeWidth: _, ...rest } = props;
	return (
		<svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden {...rest}>
			<path d="M2.88 3L10.68 7.2V19.8L2.88 15.6V3Z" />
			<path d="M11.88 7.2L19.68 3V8.7L11.88 12.9V7.2Z" />
			<path d="M11.88 14.1L17.58 14.1L21.18 21L15.48 21L11.88 14.1Z" />
		</svg>
	);
};
