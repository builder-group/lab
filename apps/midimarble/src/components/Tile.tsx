import React from 'react';

/**
 * One choice as a picture, after Paper's Shaders panel: the picture is the tile and its name sits under it on one line.
 * Every tile grid uses it: Insert in both workspaces, the skin and theme pickers, and Packs. Put tiles in `.mm-tile-grid`.
 */
export const Tile = <T extends 'button' | 'div' = 'button'>(props: TTileProps<T>): React.ReactElement => {
	const { as, picture, name, shortcut, detail, isCurrent = false, isAdd = false, overlay, className, children, ...rest } = props;
	const Element = (as ?? 'button') as React.ElementType;
	return (
		<Element className={className != null ? `mm-tile ${className}` : 'mm-tile'} data-current={isCurrent} {...(Element === 'button' ? { type: 'button' } : {})} {...rest}>
			<span className="mm-tile-picture" data-add={isAdd}>
				{picture}
				{overlay}
			</span>
			<span className="mm-tile-name">
				{typeof name === 'string' ? <span className="min-w-0 truncate">{name}</span> : name}
				{shortcut != null ? <kbd>{shortcut}</kbd> : null}
			</span>
			{detail != null && detail !== '' ? <span className="mm-tile-detail">{detail}</span> : null}
			{children}
		</Element>
	);
};

type TTileProps<T extends 'button' | 'div'> = {
	/** A button by default; a div for a tile that is only shown, such as one in Packs */
	as?: T;
	/** A rendered preview, or a drawing on the same backdrop */
	picture: React.ReactNode;
	name: React.ReactNode;
	/** The key that arms it, after the name */
	shortcut?: string;
	/** A quiet second line, only for what the tooltip can't say, such as "Can't be read" */
	detail?: string;
	/** Ringed in the accent, as the selection is */
	isCurrent?: boolean;
	/** An empty dashed picture, for a tile that adds to the grid */
	isAdd?: boolean;
	/** Drawn over the picture's corner, such as a hover ⋯ */
	overlay?: React.ReactNode;
} & Omit<React.ComponentPropsWithoutRef<T>, 'children'> & { children?: React.ReactNode };
