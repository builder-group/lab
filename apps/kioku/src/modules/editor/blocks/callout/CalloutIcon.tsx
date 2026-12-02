import React from 'react';
import { EmojiPicker, Popover, PopoverContent, PopoverTrigger } from '@/components';
import { useBlockAction, type TPortalContext } from '../../spec';

/**
 * A callout's emoji, which opens the emoji picker to change it, like Notion's, also from the block menu's Edit icon
 */
export const CalloutIcon: React.FC<TCalloutIconProps> = (props) => {
	const { emoji, readOnly, onPick } = props;
	const [isOpen, setIsOpen] = React.useState(false);
	const ref = React.useRef<HTMLButtonElement>(null);
	useBlockAction(ref, (id) => {
		if (id !== 'edit-icon' || readOnly) {
			return false;
		}
		setIsOpen(true);
		return true;
	});
	return (
		<Popover open={isOpen} onOpenChange={setIsOpen}>
			<PopoverTrigger
				ref={ref}
				disabled={readOnly}
				aria-label="Change callout icon"
				className="kioku-callout-emoji"
			>
				{emoji}
			</PopoverTrigger>
			<PopoverContent className="p-0">
				<EmojiPicker
					onPick={(next) => {
						setIsOpen(false);
						onPick(next);
					}}
				/>
			</PopoverContent>
		</Popover>
	);
};

interface TCalloutIconProps extends TPortalContext {
	emoji: string;
	onPick: (emoji: string) => void;
}
