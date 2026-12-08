import { mergeProps } from '@base-ui/react/merge-props';
import { useRender } from '@base-ui/react/use-render';
import React from 'react';
import { cn } from './cn';

/**
 * The places that set how big what they hold is, see "Sizes by place" in tokens.css: each is a `density-*` utility,
 * set by the part that frames it. `pane` is `:root`'s.
 */
export const DENSITIES = [
	'pane',
	'page',
	'bar',
	'sidebar',
	'panel',
	'popup',
	'dialog',
	'palette'
] as const;
export type TDensity = (typeof DENSITIES)[number];

// Written out whole, so Tailwind finds every class in the source
const DENSITY_CLASS = {
	pane: 'density-pane',
	page: 'density-page',
	bar: 'density-bar',
	sidebar: 'density-sidebar',
	panel: 'density-panel',
	popup: 'density-popup',
	dialog: 'density-dialog',
	palette: 'density-palette'
} as const satisfies Record<TDensity, string>;

/** The class that makes an element the region `density` */
export function densityClass(density: TDensity): string {
	return DENSITY_CLASS[density];
}

/**
 * A place with no frame of the library's around it, such as a page panel's list: what it holds takes the sizes of
 * `density`. Renders a div unless `render` says otherwise.
 */
export const Region: React.FC<TRegionProps> = (props) => {
	const { density, render, className, ...rest } = props;
	return useRender({
		defaultTagName: 'div',
		render,
		props: mergeProps<'div'>(
			{
				'data-density': density,
				'className': cn(densityClass(density), className)
			} as React.ComponentProps<'div'>,
			rest
		)
	});
};

export type TRegionProps = useRender.ComponentProps<'div'> & { density: TDensity };
