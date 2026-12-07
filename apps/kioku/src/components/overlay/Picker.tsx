import { Combobox as ComboboxPrimitive } from '@base-ui/react/combobox';
import React from 'react';
import { XIcon } from '../display/icons';
import { cn } from '../lib';
import { useLibrary } from '../provider/LibraryProvider';
import { OVERLAY_MOTION, OVERLAY_SEPARATOR, OVERLAY_SURFACE } from './classes';
import { MENU_SEARCH_FIELD, MENU_SEARCH_INPUT } from './MenuSearch';
import { usePortalContainer } from './portal-container';
import { Row, RowCheck } from './Row';

/**
 * A searchable list of options opened from any trigger, such as a select or multi-select table cell, like Notion's
 * option picker. Typing filters the options; Enter picks the highlighted one.
 */
export const Picker: React.FC<TPickerProps> = (props) => {
	const { trigger, options, placeholder, disabled, className } = props;
	const { labels } = useLibrary();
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
						<div className={cn(MENU_SEARCH_FIELD, 'mx-(--menu-inset) mt-(--menu-inset)')}>
							<ComboboxPrimitive.Input
								placeholder={placeholder ?? labels.search}
								className={MENU_SEARCH_INPUT}
							/>
						</div>
						<ComboboxPrimitive.Empty className="text-subtle px-2 py-6 text-center text-sm empty:hidden">
							{labels.noOptions}
						</ComboboxPrimitive.Empty>
						<ComboboxPrimitive.List className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-(--menu-inset) empty:hidden">
							{(option: string) => (
								<Row
									key={option}
									size="picker"
									className="pr-7"
									render={<ComboboxPrimitive.Item value={option} />}
								>
									<span className="truncate">{option}</span>
									<ComboboxPrimitive.ItemIndicator className="absolute right-2 flex">
										<RowCheck />
									</ComboboxPrimitive.ItemIndicator>
								</Row>
							)}
						</ComboboxPrimitive.List>
						{hasValue ? (
							<div className="shrink-0 px-1 pb-1">
								<div className={OVERLAY_SEPARATOR} />
								<Row
									size="picker"
									className="list-row-hover text-muted"
									render={<button type="button" onClick={clear} />}
								>
									<XIcon />
									{labels.clear}
								</Row>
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
