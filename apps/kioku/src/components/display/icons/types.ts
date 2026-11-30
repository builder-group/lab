import type React from 'react';

/** What every icon takes, Lucide's and Kioku's own alike: SVG attributes plus `size` and `strokeWidth` */
export interface TIconProps extends React.SVGProps<SVGSVGElement> {
	/** Width and height in px, 24 by default as Lucide's; a `size-*` class or `--icon-*` size wins over it */
	size?: number | string;
	absoluteStrokeWidth?: boolean;
}

/** An icon a component takes as a prop, such as a menu item's, from Lucide or Kioku's own */
export type TIcon = React.FC<TIconProps>;
