import React from 'react';
import { Button, Tooltip } from '@/components';

/** Keep and Discard for a change made outside Kioku, with their shortcuts in the tooltips */
export const KeepDiscard: React.FC<TKeepDiscardProps> = (props) => {
	const { onKeep, onDiscard, size = 'sm' } = props;
	return (
		<>
			<Tooltip content="Discard" shortcut="⌘⌫">
				<Button variant="ghost" size={size} onClick={onDiscard}>
					Discard
				</Button>
			</Tooltip>
			<Tooltip content="Keep" shortcut="⌘↵">
				<Button variant="solid" intent="primary" size={size} onClick={onKeep}>
					Keep
				</Button>
			</Tooltip>
		</>
	);
};

interface TKeepDiscardProps {
	onKeep: () => void;
	onDiscard: () => void;
	size?: 'xs' | 'sm';
}
