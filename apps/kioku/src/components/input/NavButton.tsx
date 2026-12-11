import type { Button as ButtonPrimitive } from '@base-ui/react/button';
import React from 'react';
import { ArrowLeftIcon, ArrowRightIcon } from '../display/icons';
import type { TWithIsDisabled } from '../internal';
import { Button, IconButton } from './Button';

/**
 * The one way back or forward: an arrow, ← or →, never a chevron, since chevrons, › and ⌄, open or expand something
 * and a "‹" back beside "›" rows would read as one shape with two meanings. Alone it is an `IconButton` named by
 * `label`, as the window's back and forward in their capsule. With `title` it is a ghost `Button`, the arrow and the
 * place it leads to, as a Mac's navigation back button carries a title: a popover page's
 * "← Layout", a template's "← Back", so its hover covers the arrow and the words. It takes its place's size.
 */
export const NavButton: React.FC<TNavButtonProps> = (props) => {
	const { direction = 'back', title, label, shortcut, className, ...rest } = props;
	const Arrow = direction === 'back' ? ArrowLeftIcon : ArrowRightIcon;
	if (title == null) {
		return (
			<IconButton
				data-nav={direction}
				label={label}
				shortcut={shortcut}
				className={className}
				{...rest}
			>
				<Arrow />
			</IconButton>
		);
	}
	return (
		<Button data-nav={direction} variant="ghost" aria-label={label} className={className} {...rest}>
			{direction === 'back' ? <Arrow /> : null}
			<span className="min-w-0 truncate">{title}</span>
			{direction === 'forward' ? <Arrow /> : null}
		</Button>
	);
};

export type TNavButtonProps = TWithIsDisabled<
	Omit<ButtonPrimitive.Props, 'aria-label' | 'title' | 'className'>
> & {
	/** ← goes back, → forward */
	direction?: TNavDirection;
	/** Where it leads, shown beside the arrow; left out for the arrow alone */
	title?: React.ReactNode;
	/** Its accessible name, and its tooltip when it is the arrow alone */
	label: string;
	/** Shown in the arrow alone's tooltip */
	shortcut?: string;
	className?: string;
};

// The axis, which Settings › Components shows each of
export const NAV_DIRECTIONS = ['back', 'forward'] as const;
export type TNavDirection = (typeof NAV_DIRECTIONS)[number];
