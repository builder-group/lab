import { Select as SelectPrimitive } from '@base-ui/react/select';
import React from 'react';
import { ChevronsUpDownIcon } from '../display/icons';
import { cn } from '../lib';
import { OVERLAY_LIST, OVERLAY_MOTION, OVERLAY_SURFACE } from '../overlay/classes';
import { usePortalContainer } from '../overlay/portal-container';
import { Row, RowCheck, RowTrailing } from '../overlay/Row';
import { buttonVariants } from './Button';

/**
 * Picks one of a few options, macOS's pop-up button: the value and the ⌃⌄ glyph at its end, whose list opens over it
 * with the chosen row on the value, under the pointer, as NSPopUpButton's does, with a check at the chosen row's end. `solid` is the push button's plate, for a form;
 * `ghost` has no bezel, its glyph on a small round fill, for a Settings row or a line of text such as a filter's
 * condition. Every choice of one value in a row, a panel or a form is a
 * `Select`, such as a sort's direction or a status option's group, as docs/components.md's nested choices say.
 */
export const Select = <GValue extends string>(props: TSelectProps<GValue>): React.ReactElement => {
	const {
		value,
		onValueChange,
		options,
		placeholder,
		variant = 'solid',
		size = 'regular',
		disabled,
		label,
		className
	} = props;
	return (
		<SelectPrimitive.Root
			items={options}
			value={value}
			disabled={disabled}
			onValueChange={(next) => {
				if (next != null) {
					onValueChange(next);
				}
			}}
		>
			<SelectPrimitive.Trigger
				aria-label={label}
				className={cn(
					buttonVariants({ variant, size }),
					'group/select min-w-0 justify-between gap-1 pr-1 font-normal',
					variant === 'ghost' &&
						'[--intent-text:var(--base-content)] hover:bg-transparent active:bg-transparent data-popup-open:bg-transparent',
					className
				)}
			>
				<SelectPrimitive.Value
					placeholder={placeholder}
					className="data-placeholder:text-faint min-w-0 flex-1 truncate text-left"
				/>
				<SelectPrimitive.Icon
					className={cn(
						'text-muted flex size-4 shrink-0 items-center justify-center rounded-full [--icon-stroke:var(--icon-stroke-control)]',
						variant === 'ghost' &&
							'bg-fill-hover group-hover/select:bg-fill-pressed group-data-popup-open/select:bg-fill-pressed'
					)}
				>
					<ChevronsUpDownIcon className="size-(--icon-xs)" />
				</SelectPrimitive.Icon>
			</SelectPrimitive.Trigger>
			<SelectPrimitive.Portal container={usePortalContainer()}>
				{/* Over the trigger with the chosen row on its value, as NSPopUpButton opens under the pointer; Base UI drops
				    it under the trigger instead where the window has no room */}
				<SelectPrimitive.Positioner
					align="start"
					sideOffset={4}
					collisionPadding={12}
					className="z-(--z-overlay-content) outline-none"
				>
					<SelectPrimitive.Popup
						className={cn(
							OVERLAY_SURFACE,
							OVERLAY_MOTION,
							'max-h-[min(60dvh,var(--available-height))] min-w-(--anchor-width) overflow-y-auto p-(--menu-inset)'
						)}
					>
						<SelectPrimitive.List className={cn(OVERLAY_LIST, 'm-0 p-0')}>
							{options.map((option) => (
								<Row
									key={option.value}
									data-slot="select-item"
									render={<SelectPrimitive.Item value={option.value} />}
								>
									{option.icon}
									<SelectPrimitive.ItemText className="min-w-0 flex-1 truncate">
										{option.label}
									</SelectPrimitive.ItemText>
									{option.detail != null ? (
										<span className="text-subtle max-w-[50%] shrink-0 truncate pl-2 text-xs">
											{option.detail}
										</span>
									) : null}
									{/* The check at the row's end, as in every menu and picker */}
									<RowTrailing className="w-(--icon-xs)">
										<SelectPrimitive.ItemIndicator className="flex">
											<RowCheck />
										</SelectPrimitive.ItemIndicator>
									</RowTrailing>
								</Row>
							))}
						</SelectPrimitive.List>
					</SelectPrimitive.Popup>
				</SelectPrimitive.Positioner>
			</SelectPrimitive.Portal>
		</SelectPrimitive.Root>
	);
};

export interface TSelectProps<GValue extends string> {
	value: GValue | null;
	onValueChange: (value: GValue) => void;
	options: readonly TSelectOption<GValue>[];
	placeholder?: string;
	/** `solid` as a form field, `ghost` inside a row of text such as a filter */
	variant?: 'solid' | 'ghost';
	size?: 'small' | 'regular' | 'large';
	disabled?: boolean;
	/** Names the field for screen readers when no visible label does */
	label?: string;
	className?: string;
}

export interface TSelectOption<GValue extends string> {
	value: GValue;
	label: string;
	/** Before the label in the list, such as a database's icon */
	icon?: React.ReactNode;
	/** Quiet text after the label in the list, such as a folder that tells two of one name apart */
	detail?: string;
}
