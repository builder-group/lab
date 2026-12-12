import React from 'react';
import { Popover, PopoverContent, PopoverLabel } from '@/components';

/**
 * An app block's Settings: a popover under the block, as View settings opens under its view, holding the fields its
 * manifest declares. Its block menu's Settings and its Set up open it; a click outside or Escape closes it.
 */
export const SettingsPopover: React.FC<TSettingsPopoverProps> = (props) => {
	const { anchor, label, isOpen, onOpenChange, children } = props;
	return (
		<Popover open={isOpen} opener={null} onOpenChange={onOpenChange}>
			<PopoverContent
				anchor={anchor}
				aria-label={label}
				className="w-(--w-menu-lg) p-(--menu-inset)"
				data-app-settings=""
			>
				<PopoverLabel>{label}</PopoverLabel>
				{children}
			</PopoverContent>
		</Popover>
	);
};

interface TSettingsPopoverProps {
	/** The block it opens under */
	anchor: React.RefObject<HTMLElement | null>;
	/** Its title and name, "Habit heatmap settings" */
	label: string;
	isOpen: boolean;
	onOpenChange: (isOpen: boolean) => void;
	children: React.ReactNode;
}
