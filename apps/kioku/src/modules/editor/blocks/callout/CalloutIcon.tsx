import React from 'react';
import { EmojiPicker, Popover, PopoverContent, PopoverTrigger } from '@/components';
import { useBlockAction, type TPortalContext } from '../../spec';

/**
 * A callout's emoji, which opens the emoji picker to change or remove it, like Notion's, also from the block menu's
 * Edit icon. A callout without an emoji keeps the button, without width, so Edit icon opens the picker there.
 */
export const CalloutIcon: React.FC<TCalloutIconProps> = (props) => {
	const { emoji, readOnly, onPick, onRemove } = props;
	const isEmpty = emoji === '';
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
		<Popover open={isOpen} opener="trigger" onOpenChange={setIsOpen}>
			<PopoverTrigger
				ref={ref}
				isDisabled={readOnly}
				aria-label="Change callout icon"
				className="kioku-callout-emoji"
				data-empty={isEmpty ? '' : undefined}
				tabIndex={isEmpty ? -1 : undefined}
			>
				{emoji}
			</PopoverTrigger>
			<PopoverContent className="p-0">
				<EmojiPicker
					onPick={(next) => {
						setIsOpen(false);
						onPick(next);
					}}
					onRemove={
						isEmpty
							? undefined
							: () => {
									setIsOpen(false);
									onRemove();
								}
					}
				/>
			</PopoverContent>
		</Popover>
	);
};

interface TCalloutIconProps extends TPortalContext {
	/** The emoji shown, empty for none */
	emoji: string;
	onPick: (emoji: string) => void;
	onRemove: () => void;
}
