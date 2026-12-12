import { Combobox as ComboboxPrimitive } from '@base-ui/react/combobox';
import React from 'react';
import { XIcon } from '../display/icons';
import { OVERLAY_MOTION, OVERLAY_SEPARATOR, OVERLAY_SURFACE, PopupPlace } from '../internal';
import { cn, scrollToMiddle, useScrollEdges, useWholeRowLists, wholeRowsHeight } from '../lib';
import { useLibrary } from '../provider/LibraryProvider';
import { useFocusReturn } from './focus-return';
import { MENU_SEARCH_FIELD, MENU_SEARCH_INPUT } from './MenuSearch';
import { usePortalContainer } from './portal-container';
import { Row, RowCheck } from './Row';

/**
 * A searchable list of options opened from any trigger, such as a select or multi-select table cell, like Notion's
 * option picker. Typing filters the options; Enter picks the highlighted one. It opens with the chosen option whole and
 * about in the list's middle, and the list shows whole rows, from its top edge down; once it scrolls, a line under the
 * search field marks where the rows go under it. Closing gives focus back to what had it, as every popup does, see
 * `useFocusReturn`, so a picker the pointer opened leaves no ring on its trigger.
 */
export const Picker: React.FC<TPickerProps> = (props) => {
	const { trigger, options, placeholder, isDisabled, className } = props;
	const { labels } = useLibrary();
	const [isOpen, setIsOpen] = React.useState(false);
	const hasValue = props.multiple === true ? props.value.length > 0 : props.value != null;
	const wholeRows = useWholeRowLists();
	const focusReturn = useFocusReturn();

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
			onOpenChange={(next) => {
				if (next) {
					focusReturn.remember();
				}
				setIsOpen(next);
			}}
			disabled={isDisabled}
		>
			<ComboboxPrimitive.Trigger render={trigger} />
			<ComboboxPrimitive.Portal container={usePortalContainer()}>
				<ComboboxPrimitive.Positioner
					align="start"
					sideOffset={4}
					className="z-(--z-overlay-content) outline-none"
				>
					<ComboboxPrimitive.Popup
						ref={wholeRows}
						data-slot="picker"
						finalFocus={focusReturn.finalFocus}
						className={cn(
							OVERLAY_SURFACE,
							OVERLAY_MOTION,
							'flex max-h-[min(20rem,var(--available-height))] w-(--w-menu) flex-col overflow-hidden',
							className
						)}
					>
						<PopupPlace>
							<PickerList
								placeholder={placeholder ?? labels.search}
								onClear={hasValue ? clear : null}
							/>
						</PopupPlace>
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
	isDisabled?: boolean;
	className?: string;
}

/** The picker's search field over its options, and Clear under them while something is chosen */
const PickerList: React.FC<{ placeholder: string; onClear: (() => void) | null }> = (props) => {
	const { placeholder, onClear } = props;
	const { labels } = useLibrary();
	const listRef = React.useRef<HTMLDivElement>(null);
	const edges = useScrollEdges(listRef, 'y');
	// As its rows first show, before Base UI brings the chosen row into view, which then finds it shown
	React.useLayoutEffect(() => {
		const list = listRef.current;
		if (list == null) {
			return;
		}
		const place = (): boolean => {
			if (list.querySelector('[role="option"]') == null) {
				return false;
			}
			list.style.maxHeight = '';
			if (list.scrollHeight > list.clientHeight) {
				list.style.maxHeight = `${wholeRowsHeight(list, list.clientHeight)}px`;
			}
			const chosen = list.querySelector<HTMLElement>('[data-selected]');
			if (chosen != null) {
				scrollToMiddle(list, chosen);
			}
			return true;
		};
		const observer = new MutationObserver(() => {
			if (place()) {
				observer.disconnect();
			}
		});
		if (!place()) {
			observer.observe(list, { childList: true, subtree: true });
		}
		return () => observer.disconnect();
	}, []);
	return (
		<>
			<div
				className={cn(
					'shrink-0 border-b-[0.5px] border-transparent p-(--menu-inset) transition-colors duration-100',
					edges['data-overflow-start'] != null && 'border-separator'
				)}
			>
				<div className={MENU_SEARCH_FIELD}>
					<ComboboxPrimitive.Input placeholder={placeholder} className={MENU_SEARCH_INPUT} />
				</div>
			</div>
			<ComboboxPrimitive.Empty className="text-subtle px-2 py-6 text-center text-sm empty:hidden">
				{labels.noOptions}
			</ComboboxPrimitive.Empty>
			<ComboboxPrimitive.List
				ref={listRef}
				className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-(--menu-inset) pb-(--menu-inset) empty:hidden"
			>
				{(option: string) => (
					<Row key={option} className="pr-7" render={<ComboboxPrimitive.Item value={option} />}>
						<span className="truncate">{option}</span>
						<ComboboxPrimitive.ItemIndicator className="absolute right-2 flex">
							<RowCheck />
						</ComboboxPrimitive.ItemIndicator>
					</Row>
				)}
			</ComboboxPrimitive.List>
			{onClear != null ? (
				<div className="shrink-0 px-(--menu-inset) pb-(--menu-inset)">
					<div className={OVERLAY_SEPARATOR} />
					<Row
						className="list-row-hover text-muted"
						render={<button type="button" onClick={onClear} />}
					>
						<XIcon />
						{labels.clear}
					</Row>
				</div>
			) : null}
		</>
	);
};
