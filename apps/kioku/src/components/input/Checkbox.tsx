import { Checkbox as CheckboxPrimitive } from '@base-ui/react/checkbox';
import React from 'react';
import { CheckIcon, MinusIcon } from '../display/icons';
import { CHECKBOX_BOX, type TWithIsDisabled } from '../internal';
import { cn } from '../lib';

/**
 * A check box, macOS's: `regular`, 16px, on its own and in content; `small`, 14px, in a Settings row or a menu's,
 * as AppKit's small control. Its edge is the strong separator on the field's fill, the accent when checked or mixed.
 */
export const Checkbox: React.FC<TCheckboxProps> = (props) => {
	const { size = 'regular', isDisabled, className, ...rest } = props;
	return (
		<CheckboxPrimitive.Root
			disabled={isDisabled}
			data-slot="checkbox"
			className={cn(
				CHECKBOX_BOX,
				size === 'small' && 'size-3.5',
				'focus-visible:outline-ring outline-none data-disabled:opacity-50',
				className
			)}
			{...rest}
		>
			<CheckboxPrimitive.Indicator className="flex items-center justify-center">
				{rest.indeterminate === true ? (
					<MinusIcon className={cn(CHECK, size === 'small' && 'size-2.5')} />
				) : (
					<CheckIcon className={cn(CHECK, size === 'small' && 'size-2.5')} />
				)}
			</CheckboxPrimitive.Indicator>
		</CheckboxPrimitive.Root>
	);
};

export type TCheckboxProps = TWithIsDisabled<CheckboxPrimitive.Root.Props> & {
	size?: TCheckboxSize;
};

export const CHECKBOX_SIZES = ['small', 'regular'] as const;
export type TCheckboxSize = (typeof CHECKBOX_SIZES)[number];

const CHECK = 'size-(--icon-xs) [--icon-stroke:var(--icon-stroke-check)]';
