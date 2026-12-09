import { Select as SelectPrimitive } from '@base-ui/react/select';
import React from 'react';
import { ChevronDownIcon, PopUpChevronsIcon } from '../display/icons';
import {
	OVERLAY_ICON_SLOT,
	OVERLAY_LIST,
	OVERLAY_MOTION,
	OVERLAY_SURFACE,
	renderPlainButton
} from '../internal';
import { cn, useWholeRowLists } from '../lib';
import { useFocusReturn } from '../overlay/focus-return';
import { usePortalContainer } from '../overlay/portal-container';
import { Row, RowCheck, RowTrailing } from '../overlay/Row';
import { buttonVariants } from './Button';

/**
 * Picks one value of a few, in one of two kinds by where it sits, as docs/components.md's nested choices say:
 *
 * - `popup`, macOS's pop-up button, for Settings and a dialog's form: the value and the ⌃⌄ glyph at its end, whose
 *   list opens over it with the chosen row on the value, under the pointer, as NSPopUpButton's does. `solid` is the
 *   push button's fill; `ghost` has no bezel, its glyph on a 20px round plate as macOS 27's grouped forms draw it, and
 *   fills as a whole under the pointer, for a Settings row.
 * - `dropdown`, Notion's choice inside a popover: the value with a small ⌄, whose list drops down under it. `solid` is
 *   a field's fill, such as an advanced filter's property; `ghost` quiet text, such as a filter's "Is ⌄"; `bare` only
 *   its content, no glyph, for a chip's segment, whose words the trigger's `children` give.
 *
 * A pop-up's list has the check before the chosen row's label, in a column of its own, as an NSPopUpButton's menu does,
 * and a dropdown's at the chosen row's end, as Notion's. Either list closes as a value is picked and fits its rows, at
 * least the control's width and a menu's least width, at most `--w-menu-max`, where a label truncates.
 */
export const Select = <GValue extends string>(props: TSelectProps<GValue>): React.ReactElement => {
	const {
		value,
		onValueChange,
		options,
		placeholder,
		kind = 'popup',
		variant = 'default',
		size,
		isDisabled,
		label,
		className,
		children
	} = props;
	const isPopup = kind === 'popup';
	// A dropdown opened by the pointer rests with nothing highlighted, as a menu does, since the pointer is on the
	// control rather than on a row; Base UI highlights the chosen row, which a pop-up's pointer is over
	const [isResting, setIsResting] = React.useState(false);
	const wake = (): void => setIsResting(false);
	// Closing gives focus back to what had it, with a ring only when the list was opened from the keyboard, as a
	// menu does, see `useFocusReturn`. Base UI keeps a select's list mounted once it has opened, so what had focus is
	// remembered as it opens rather than as the list mounts.
	const focusReturn = useFocusReturn();
	const wholeRows = useWholeRowLists();
	return (
		<SelectPrimitive.Root
			items={options}
			value={value}
			disabled={isDisabled}
			onOpenChange={(isOpen, details) => {
				const { event } = details;
				if (isOpen) {
					focusReturn.remember();
				}
				setIsResting(
					isOpen && !isPopup && event instanceof MouseEvent && !(event instanceof KeyboardEvent)
				);
			}}
			onValueChange={(next) => {
				if (next != null && next !== value) {
					onValueChange(next);
				}
			}}
		>
			{/* A click doesn't focus the trigger, as a Mac's pop-up button, see `renderPlainButton` */}
			<SelectPrimitive.Trigger
				render={renderPlainButton}
				aria-label={label}
				data-kind={kind}
				className={cn(
					variant === 'bare'
						? buttonVariants({ variant: 'bare', size: 'auto' })
						: buttonVariants({ variant, size }),
					'group/select min-w-0 justify-between font-normal',
					triggerClasses(kind, variant),
					className
				)}
			>
				{children ?? (
					<SelectPrimitive.Value
						placeholder={placeholder}
						className="data-placeholder:text-faint min-w-0 flex-1 truncate text-left"
					/>
				)}
				{variant === 'bare' ? null : isPopup ? (
					<SelectPrimitive.Icon
						className={cn(
							'flex shrink-0 items-center justify-center rounded-full',
							// macOS 27's form pop-up: SF's semibold glyph on a round plate of the control fill, a plate in a group, inset
							// `--group-inset` in the control, 20 on a regular one
							variant === 'ghost'
								? 'bg-fill-control text-base-content size-[calc(var(--control-h)-2*var(--group-inset))] [--icon-stroke:2.5] group-hover/select:bg-transparent group-active/select:bg-transparent group-data-popup-open/select:bg-transparent'
								: 'text-muted size-(--icon-base) [--icon-stroke:var(--icon-stroke-control)]'
						)}
					>
						<PopUpChevronsIcon
							className={variant === 'ghost' ? 'size-(--icon-sm)' : 'size-(--icon-xs)'}
						/>
					</SelectPrimitive.Icon>
				) : (
					// Notion's small ⌄ after the value, in the faint tone of a control's mark
					<SelectPrimitive.Icon className="flex shrink-0 items-center">
						<ChevronDownIcon className="text-faint size-(--icon-xs) [--icon-stroke:var(--icon-stroke-control)]" />
					</SelectPrimitive.Icon>
				)}
			</SelectPrimitive.Trigger>
			<SelectPrimitive.Portal container={usePortalContainer()}>
				{/* A pop-up opens over the trigger with the chosen row on its value, as NSPopUpButton opens under the pointer,
				    and Base UI drops it under the trigger instead where the window has no room; a dropdown always drops */}
				<SelectPrimitive.Positioner
					alignItemWithTrigger={isPopup}
					align="start"
					sideOffset={4}
					collisionPadding={12}
					className="z-(--z-overlay-content) outline-none"
				>
					<SelectPrimitive.Popup
						ref={wholeRows}
						data-slot="select-popup"
						finalFocus={focusReturn.finalFocus}
						data-resting={isResting ? '' : undefined}
						onPointerMove={isResting ? wake : undefined}
						onKeyDown={isResting ? wake : undefined}
						className={cn(
							OVERLAY_SURFACE,
							OVERLAY_MOTION,
							'max-h-[min(60dvh,var(--available-height))] w-max max-w-(--w-menu-max) min-w-[max(var(--anchor-width),var(--w-menu-min))] overflow-y-auto p-(--menu-inset)',
							'data-resting:[&_[data-highlighted]]:bg-transparent!'
						)}
					>
						<SelectPrimitive.List className={cn(OVERLAY_LIST, 'm-0 p-0')}>
							{options.map((option) => (
								<Row
									key={option.value}
									data-slot="select-item"
									render={<SelectPrimitive.Item value={option.value} />}
								>
									{isPopup ? (
										<span className={OVERLAY_ICON_SLOT}>
											<SelectPrimitive.ItemIndicator className="flex">
												<RowCheck />
											</SelectPrimitive.ItemIndicator>
										</span>
									) : null}
									{option.icon}
									<SelectPrimitive.ItemText className="min-w-0 flex-1 truncate">
										{option.label}
									</SelectPrimitive.ItemText>
									{option.detail != null ? (
										<span className="text-subtle max-w-[50%] shrink-0 truncate pl-2 text-xs">
											{option.detail}
										</span>
									) : null}
									{/* A dropdown's check at the row's end, as in every menu and picker of Notion's */}
									{isPopup ? null : (
										<RowTrailing className="w-(--icon-xs)">
											<SelectPrimitive.ItemIndicator className="flex">
												<RowCheck />
											</SelectPrimitive.ItemIndicator>
										</RowTrailing>
									)}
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
	/** `popup` in Settings and a dialog's form, `dropdown` inside a popover */
	kind?: TSelectKind;
	/** `default` as a field, `ghost` as a Settings row's pop-up or a popover line's quiet text, `bare` for a chip's segment */
	variant?: TSelectVariant;
	/** Another size than the place's, for a different role */
	size?: 'small' | 'regular' | 'large';
	isDisabled?: boolean;
	/** Names the field for screen readers when no visible label does */
	label?: string;
	className?: string;
	/** What the trigger shows in place of the chosen value's label, such as a chip's lowercase condition */
	children?: React.ReactNode;
}

// The axes, which Settings › Components shows each of
export const SELECT_KINDS = ['popup', 'dropdown'] as const;
export const SELECT_VARIANTS = ['default', 'ghost', 'bare'] as const;
export type TSelectKind = (typeof SELECT_KINDS)[number];
export type TSelectVariant = (typeof SELECT_VARIANTS)[number];

function triggerClasses(kind: TSelectKind, variant: TSelectVariant): string {
	if (variant === 'bare') {
		return 'gap-1';
	}
	if (kind === 'dropdown') {
		// The ⌄ sits a control's inset from the end, as a button's trailing icon does
		return 'gap-1 pr-1.5';
	}
	// The ghost pop-up fills as a whole under the pointer and while open with its glyph plate's color, so the plate
	// merges into it, as macOS 27's form pop-up does; the plate sits 2px in from its end and 12px after the text
	return variant === 'ghost'
		? 'hover:bg-fill-control data-popup-open:bg-fill-control active:bg-fill-selected gap-3 pr-0.5 pl-2.75 [--intent-text:var(--base-content)]'
		: 'gap-1.5 pr-1';
}

export interface TSelectOption<GValue extends string> {
	value: GValue;
	label: string;
	/** Before the label in the list, such as a database's icon */
	icon?: React.ReactNode;
	/** Quiet text after the label in the list, such as a folder that tells two of one name apart */
	detail?: string;
}
