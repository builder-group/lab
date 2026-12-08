import { Select as SelectPrimitive } from '@base-ui/react/select';
import React from 'react';
import { PopUpChevronsIcon } from '../display/icons';
import { cn } from '../lib';
import { OVERLAY_LIST, OVERLAY_MOTION, OVERLAY_SURFACE } from '../overlay/classes';
import { usePortalContainer } from '../overlay/portal-container';
import { Row, RowCheck, RowTrailing } from '../overlay/Row';
import { buttonVariants } from './Button';

/**
 * Picks one of a few options, macOS's pop-up button: the value and the ⌃⌄ glyph at its end, whose list opens over it
 * with the chosen row on the value, under the pointer, as NSPopUpButton's does, with a check at the chosen row's end.
 * `solid` is the push button's fill, for a form; `ghost` has no bezel, its glyph on a 20px round plate as macOS 27's
 * grouped forms draw it, and fills as a whole under the pointer, for a Settings row or a line of text such as a
 * filter's condition. Every choice of one value in a row, a panel or a form is a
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
					'group/select min-w-0 justify-between gap-1.5 font-normal',
					// The ghost one fills as a whole under the pointer and while open with its glyph plate's color, so the plate
					// merges into it, as macOS 27's form pop-up does; the plate sits 2px in from its end and 12px after the text
					variant === 'ghost'
						? 'hover:bg-fill-control data-popup-open:bg-fill-control active:bg-fill-selected gap-3 pr-0.5 pl-2.75 [--intent-text:var(--base-content)]'
						: 'pr-1',
					className
				)}
			>
				<SelectPrimitive.Value
					placeholder={placeholder}
					className="data-placeholder:text-faint min-w-0 flex-1 truncate text-left"
				/>
				<SelectPrimitive.Icon
					className={cn(
						'flex shrink-0 items-center justify-center rounded-full',
						// macOS 27's form pop-up: SF's semibold glyph on a 20px round plate of the control fill
						variant === 'ghost'
							? 'bg-fill-control text-base-content size-5 [--icon-stroke:2.5] group-hover/select:bg-transparent group-active/select:bg-transparent group-data-popup-open/select:bg-transparent'
							: 'text-muted size-4 [--icon-stroke:var(--icon-stroke-control)]'
					)}
				>
					<PopUpChevronsIcon
						className={variant === 'ghost' ? 'size-(--icon-sm)' : 'size-(--icon-xs)'}
					/>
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
