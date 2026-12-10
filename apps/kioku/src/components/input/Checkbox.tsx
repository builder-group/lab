import { Checkbox as CheckboxPrimitive } from '@base-ui/react/checkbox';
import React from 'react';
import { CheckIcon, MinusIcon } from '../display/icons';
import { CHECKBOX_BOX, type TWithIsDisabled } from '../internal';
import { cn } from '../lib';

/**
 * A check box, macOS's: `regular`, 16px, on its own and in content; `small`, 14px, in a Settings row or a menu's,
 * as AppKit's small control. Its edge is the strong separator on the field's fill, the accent when checked or mixed.
 * `isReadOnly` shows a value that can't change here, such as a formula's, drawn as an enabled box with its tick and
 * left to the pointer's target below, where `isDisabled` grays a control that could act but can't now.
 */
export const Checkbox: React.FC<TCheckboxProps> = (props) => {
	const { size = 'regular', isDisabled, isReadOnly, className, ...rest } = props;
	return (
		<CheckboxPrimitive.Root
			disabled={isDisabled}
			readOnly={isReadOnly}
			data-slot="checkbox"
			className={cn(
				CHECKBOX_BOX,
				size === 'small' && 'size-3.5',
				'focus-visible:outline-ring outline-none data-disabled:opacity-50 data-readonly:pointer-events-none',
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

export type TCheckboxProps = TWithIsDisabled<Omit<CheckboxPrimitive.Root.Props, 'readOnly'>> & {
	size?: TCheckboxSize;
	isReadOnly?: boolean;
};

export const CHECKBOX_SIZES = ['small', 'regular'] as const;
export type TCheckboxSize = (typeof CHECKBOX_SIZES)[number];

const CHECK = 'size-(--icon-xs) [--icon-stroke:var(--icon-stroke-check)]';
