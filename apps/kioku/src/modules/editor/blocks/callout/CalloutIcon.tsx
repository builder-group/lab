import React from 'react';
import { EmojiPicker, Popover, PopoverContent, PopoverTrigger } from '@/components';
import type { TPortalContext } from '../../view/BlockPortals';

/** A callout's emoji, which opens the emoji picker to change it, like Notion's */
export const CalloutIcon: React.FC<TCalloutIconProps> = (props) => {
	const { emoji, readOnly, onPick } = props;
	const [isOpen, setIsOpen] = React.useState(false);
	return (
		<Popover open={isOpen} onOpenChange={setIsOpen}>
			<PopoverTrigger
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
