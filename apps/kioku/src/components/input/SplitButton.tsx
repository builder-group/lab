import { cva } from 'class-variance-authority';
import React from 'react';
import { ChevronDownIcon } from '../display/icons';
import { cn } from '../lib';
import { Menu, MenuContent, MenuTrigger } from '../overlay/Menu';
import { Button, type TButtonIntent, type TButtonProps } from './Button';

/**
 * An action with a ▾ beside it that opens its other ways, such as a database's New and its templates, or Save version
 * and Save with a name…: two targets on one plate, each a `Button` with its own accessible name, the action's and
 * `menuLabel`, split by a divider, their outer corners the plate's. It takes its place's size, as every control does.
 * `intent="primary"`, the default, is the accent, for the one action of its view; `neutral` is the push button's
 * control fill. `isFullWidth`
 * stretches it across its column with the action's label centered, as VS Code's Commit. Modules build a split from
 * this part only, never from two buttons of their own.
 */
export const SplitButton: React.FC<TSplitButtonProps> = (props) => {
	const {
		intent = 'primary',
		isFullWidth = false,
		size,
		isDisabled,
		menuLabel,
		menu,
		menuClassName,
		isMenuOpen,
		onMenuOpenChange,
		ref,
		className,
		children,
		...rest
	} = props;
	return (
		<div
			ref={ref}
			role="group"
			data-slot="split-button"
			className={splitButtonVariants({ isFullWidth, className })}
		>
			<Button
				intent={intent}
				size={size}
				isDisabled={isDisabled}
				className={cn(SPLIT_ACTION, isFullWidth && 'flex-1')}
				{...rest}
			>
				{children}
			</Button>
			<Menu open={isMenuOpen} opener="trigger" onOpenChange={onMenuOpenChange}>
				<MenuTrigger
					isDisabled={isDisabled}
					render={
						<Button intent={intent} size={size} aria-label={menuLabel} className={SPLIT_TOGGLE} />
					}
				>
					<ChevronDownIcon />
				</MenuTrigger>
				<MenuContent align="end" className={menuClassName}>
					{menu}
				</MenuContent>
			</Menu>
		</div>
	);
};

export type TSplitButtonProps = Omit<TButtonProps, 'variant' | 'intent' | 'className' | 'ref'> & {
	/** `primary` for the one action of its view, the default, or `neutral` */
	intent?: TSplitButtonIntent;
	/** Across its column, the action taking the room the ▾ leaves */
	isFullWidth?: boolean;
	/** The ▾'s accessible name and tooltip-less label, such as "Choose a template" */
	menuLabel: string;
	/** The rows of the ▾'s menu */
	menu: React.ReactNode;
	menuClassName?: string;
	/** The ▾'s menu's open state, for a caller that closes it itself */
	isMenuOpen?: boolean;
	onMenuOpenChange?: (isOpen: boolean) => void;
	ref?: React.Ref<HTMLDivElement>;
	className?: string;
};

// The axis, which Settings › Components shows each of: a `Button`'s intents that a split takes
export const SPLIT_BUTTON_INTENTS = [
	'primary',
	'neutral'
] as const satisfies readonly TButtonIntent[];
export type TSplitButtonIntent = (typeof SPLIT_BUTTON_INTENTS)[number];

const splitButtonVariants = cva('inline-flex shrink-0 items-stretch', {
	variants: {
		isFullWidth: { true: 'w-full', false: 'w-fit' }
	},
	defaultVariants: { isFullWidth: false }
});

/*
 * The action keeps the plate's corners on its start, with Notion's tight 8px around its label; the ▾ keeps them on its
 * end, a narrow square a little less than the control's height, the arrow in its middle, without the pull a button's
 * leading icon has toward its edge, and draws the divider on its start
 * in the label's color at a quarter, so it reads on the accent and on the control fill alike
 */
const SPLIT_ACTION = 'rounded-r-none px-2';
const SPLIT_TOGGLE =
	'w-[calc(var(--control-h)-4px)] rounded-l-none border-l border-l-[color-mix(in_oklab,currentColor_25%,transparent)] px-0 [&>svg:first-child]:ml-0';
