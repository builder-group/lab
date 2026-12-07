import { Select as SelectPrimitive } from '@base-ui/react/select';
import React from 'react';
import { cn } from '@/lib';
import { CheckIcon, ChevronDownIcon } from '../display/icons';
import {
	OVERLAY_ICON_SLOT,
	OVERLAY_LIST,
	OVERLAY_MOTION,
	OVERLAY_ROW,
	OVERLAY_SURFACE
} from '../overlay/classes';
import { usePortalContainer } from '../overlay/portal-container';
import { buttonVariants } from './Button';

/**
 * Picks one of a few options, Notion's `⌄` choice: a button with the value and `⌄`, whose list drops down under it,
 * over what is below, with a check at the chosen row's end. Every choice of one value in a row, a panel or a form is a
 * `Select`, such as a sort's direction or a status option's group, as docs/components.md's nested choices say.
 */
export const Select = <GValue extends string>(props: TSelectProps<GValue>): React.ReactElement => {
	const {
		value,
		onValueChange,
		options,
		placeholder,
		variant = 'solid',
		size = 'sm',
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
					'min-w-0 justify-between pr-1.5 font-normal',
					variant === 'ghost' && '[--intent-text:var(--base-content)]',
					size === 'xs' ? 'text-xs' : 'text-sm',
					className
				)}
			>
				<SelectPrimitive.Value
					placeholder={placeholder}
					className="data-placeholder:text-faint min-w-0 flex-1 truncate text-left"
				/>
				<SelectPrimitive.Icon className="text-faint flex">
					<ChevronDownIcon className="size-(--icon-sm)" />
				</SelectPrimitive.Icon>
			</SelectPrimitive.Trigger>
			<SelectPrimitive.Portal container={usePortalContainer()}>
				<SelectPrimitive.Positioner
					alignItemWithTrigger={false}
					align="start"
					sideOffset={4}
					collisionPadding={12}
					className="z-(--z-overlay-content) outline-none"
				>
					<SelectPrimitive.Popup
						className={cn(
							OVERLAY_SURFACE,
							OVERLAY_MOTION,
							'max-h-[min(60dvh,var(--available-height))] min-w-(--anchor-width) overflow-y-auto p-1'
						)}
					>
						<SelectPrimitive.List className={cn(OVERLAY_LIST, 'm-0 p-0')}>
							{options.map((option) => (
								<SelectPrimitive.Item
									key={option.value}
									value={option.value}
									className={OVERLAY_ROW}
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
									<span className={OVERLAY_ICON_SLOT}>
										<SelectPrimitive.ItemIndicator className="text-base-content flex">
											<CheckIcon strokeWidth={2.25} />
										</SelectPrimitive.ItemIndicator>
									</span>
								</SelectPrimitive.Item>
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
	size?: 'xs' | 'sm' | 'base';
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
