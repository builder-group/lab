import React from 'react';
import {
	Button,
	ChevronDownIcon,
	Menu,
	MenuContent,
	MenuRadioGroup,
	MenuRadioItem,
	MenuTrigger
} from '@/components';
import { cn } from '@/lib';

/**
 * A choice of one value inside a line of a database's popover, such as a filter's condition, "Is ⌄", as Notion's: the
 * value as quiet text with a small ⌄, whose menu drops down under it with a check at the chosen row and closes as a
 * value is picked. macOS's ⌃⌄ pop-up, the library's `Select`, stays with forms. Built from the library's menu trigger,
 * a ghost `Button`, and its radio rows.
 */
export const ChoiceMenu = <GValue extends string>(
	props: TChoiceMenuProps<GValue>
): React.ReactElement => {
	const { value, options, label, size = 'regular', onValueChange, className } = props;
	const chosen = options.find((option) => option.value === value);
	return (
		<Menu>
			<MenuTrigger
				aria-label={label}
				render={
					<Button
						variant="ghost"
						size={size}
						className={cn('min-w-0 justify-between gap-1 font-normal', className)}
					/>
				}
			>
				<span className="min-w-0 truncate">{chosen?.label ?? value}</span>
				<ChevronDownIcon className="text-faint size-(--icon-xs) shrink-0" />
			</MenuTrigger>
			<MenuContent>
				<MenuRadioGroup
					value={value}
					onValueChange={(next: GValue) => {
						if (next !== value) {
							onValueChange(next);
						}
					}}
				>
					{options.map((option) => (
						<MenuRadioItem key={option.value} value={option.value} closeOnClick>
							{option.label}
						</MenuRadioItem>
					))}
				</MenuRadioGroup>
			</MenuContent>
		</Menu>
	);
};

export interface TChoiceMenuProps<GValue extends string> {
	value: GValue;
	options: readonly { value: GValue; label: string }[];
	/** Names the choice for screen readers, such as "Condition" */
	label: string;
	/** `small` inside a row's line, as a button in a row is */
	size?: 'small' | 'regular';
	onValueChange: (value: GValue) => void;
	className?: string;
}
