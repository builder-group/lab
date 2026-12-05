import { Combobox as ComboboxPrimitive } from '@base-ui/react/combobox';
import React from 'react';
import { cn } from '@/lib';
import { CheckIcon, XIcon } from '../display/icons';
import {
	OVERLAY_BUTTON_ROW,
	OVERLAY_MOTION,
	OVERLAY_ROW,
	OVERLAY_SEARCH_BAR,
	OVERLAY_SEARCH_INPUT,
	OVERLAY_SEPARATOR,
	OVERLAY_SURFACE
} from './classes';
import { usePortalContainer } from './portal-container';

/**
 * A searchable list of options opened from any trigger, such as a select or multi-select table cell, like Notion's
 * option picker. Typing filters the options; Enter picks the highlighted one.
 */
export const Picker: React.FC<TPickerProps> = (props) => {
	const { trigger, options, placeholder = 'Search options…', disabled, className } = props;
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
			<ComboboxPrimitive.Portal container={usePortalContainer()}>
				<ComboboxPrimitive.Positioner
					align="start"
					sideOffset={4}
					className="z-(--z-overlay-content) outline-none"
				>
					<ComboboxPrimitive.Popup
						className={cn(
							OVERLAY_SURFACE,
							OVERLAY_MOTION,
							'flex max-h-[min(20rem,var(--available-height))] w-(--w-menu) flex-col overflow-hidden',
							className
						)}
					>
						<div className={OVERLAY_SEARCH_BAR}>
							<ComboboxPrimitive.Input placeholder={placeholder} className={OVERLAY_SEARCH_INPUT} />
						</div>
						<ComboboxPrimitive.Empty className="text-subtle px-2 py-6 text-center text-sm empty:hidden">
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
										<CheckIcon className="text-base-content" />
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
									className={cn(OVERLAY_ROW, OVERLAY_BUTTON_ROW, 'text-muted')}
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
