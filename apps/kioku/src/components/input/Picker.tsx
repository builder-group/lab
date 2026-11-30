import { Combobox as ComboboxPrimitive } from '@base-ui/react/combobox';
import React from 'react';
import { cn } from '@/lib';
import { CheckIcon, XIcon } from '../display/icons';
import { OVERLAY_MOTION, OVERLAY_ROW, OVERLAY_SEPARATOR, OVERLAY_SURFACE } from '../overlay';

/**
 * A searchable list of options opened from any trigger, such as a select or multi-select table cell, like Notion's
 * option picker. Typing filters the options; Enter picks the highlighted one.
 */
export const Picker: React.FC<TPickerProps> = (props) => {
	const { trigger, options, placeholder = 'Search options', disabled, className } = props;
	const [isOpen, setIsOpen] = React.useState(false);
	const hasValue = props.multiple === true ? props.value.length > 0 : props.value != null;

	const clear = (): void => {
		if (props.multiple === true) {
			props.onValueChange([]);
		} else {
			props.onValueChange(null);
		}
		setIsOpen(false);
	};

	return (
		<ComboboxPrimitive.Root
			items={options}
			multiple={props.multiple}
			value={props.value as never}
			onValueChange={(next: unknown) => {
				if (props.multiple === true) {
					props.onValueChange(Array.isArray(next) ? (next as string[]) : []);
				} else {
					props.onValueChange(typeof next === 'string' ? next : null);
					setIsOpen(false);
				}
			}}
			open={isOpen}
			onOpenChange={setIsOpen}
			disabled={disabled}
		>
			<ComboboxPrimitive.Trigger render={trigger} />
			<ComboboxPrimitive.Portal>
				<ComboboxPrimitive.Positioner
					align="start"
					sideOffset={4}
					className="z-(--z-overlay-content) outline-none"
				>
					<ComboboxPrimitive.Popup
						className={cn(
							OVERLAY_SURFACE,
							OVERLAY_MOTION,
							'flex max-h-[min(20rem,var(--available-height))] w-60 flex-col overflow-hidden',
							className
						)}
					>
						<ComboboxPrimitive.Input
							placeholder={placeholder}
							className="text-foreground placeholder:text-muted-foreground-3 border-border-1 h-8 w-full shrink-0 border-b-[0.5px] bg-transparent px-3 text-sm outline-none"
						/>
						<ComboboxPrimitive.Empty className="text-muted-foreground-2 px-2 py-6 text-center text-sm empty:hidden">
							No options
						</ComboboxPrimitive.Empty>
						<ComboboxPrimitive.List className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1 empty:hidden">
							{(option: string) => (
								<ComboboxPrimitive.Item
									key={option}
									value={option}
									className={cn(OVERLAY_ROW, 'pr-7')}
								>
									<span className="truncate">{option}</span>
									<ComboboxPrimitive.ItemIndicator className="absolute right-2 flex">
										<CheckIcon className="text-foreground" />
									</ComboboxPrimitive.ItemIndicator>
								</ComboboxPrimitive.Item>
							)}
						</ComboboxPrimitive.List>
						{hasValue ? (
							<div className="shrink-0 px-1 pb-1">
								<div className={OVERLAY_SEPARATOR} />
								<button
									type="button"
									onClick={clear}
									className={cn(OVERLAY_ROW, 'text-muted-foreground-1 hover:bg-popover-hover')}
								>
									<XIcon />
									Clear
								</button>
							</div>
						) : null}
					</ComboboxPrimitive.Popup>
				</ComboboxPrimitive.Positioner>
			</ComboboxPrimitive.Portal>
		</ComboboxPrimitive.Root>
	);
};

export type TPickerProps = TPickerBaseProps &
	(
		| { multiple?: false; value: string | null; onValueChange: (value: string | null) => void }
		| { multiple: true; value: string[]; onValueChange: (value: string[]) => void }
	);

interface TPickerBaseProps {
	/** The element that opens the picker. It must forward its ref and props. */
	trigger: React.ReactElement;
	options: readonly string[];
	placeholder?: string;
	disabled?: boolean;
	className?: string;
}
