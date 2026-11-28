import { Check, MessageSquareText, X } from 'lucide-react';
import React from 'react';
import { Button, IconButton, Tooltip } from '@/components';
import { cn } from '@/lib';

/** The labelled Keep and Discard of a page's bar or a review's header, with their shortcuts in the tooltips */
export const KeepDiscard: React.FC<TKeepDiscardProps> = (props) => {
	const { onKeep, onDiscard, isAll = false, size = 'sm' } = props;
	return (
		<>
			<Tooltip content={isAll ? 'Discard every change' : 'Discard'} shortcut="⌘⌫">
				<Button variant="ghost" size={size} onClick={onDiscard}>
					{isAll ? 'Discard all' : 'Discard'}
				</Button>
			</Tooltip>
			<Tooltip content={isAll ? 'Keep every change' : 'Keep'} shortcut="⌘↵">
				<Button variant="solid" intent="accent" size={size} onClick={onKeep}>
					{isAll ? 'Keep all' : 'Keep'}
				</Button>
			</Tooltip>
		</>
	);
};

interface TKeepDiscardProps {
	onKeep: () => void;
	onDiscard: () => void;
	/** Says "Keep all" and "Discard all", for more than one change */
	isAll?: boolean;
	size?: 'xs' | 'sm';
}

/** One change's Keep and Discard, shown beside it on hover or focus */
export const ChangeActions: React.FC<{ onKeep: () => void; onDiscard: () => void }> = (props) => {
	const { onKeep, onDiscard } = props;
	return (
		<div className="flex shrink-0 gap-1">
			<Button variant="ghost" size="xs" onClick={onDiscard}>
				Discard
			</Button>
			<Button size="xs" variant="solid" onClick={onKeep}>
				Keep
			</Button>
		</div>
	);
};

/** VS Code's quick actions on a Changes row: check to keep, a cross to discard, each with a tooltip */
export const QuickActions: React.FC<TQuickActionsProps> = (props) => {
	const { keepLabel, discardLabel, onKeep, onDiscard } = props;
	return (
		<>
			<IconButton label={discardLabel} shortcut="⌘⌫" size="2xs" onClick={onDiscard}>
				<X />
			</IconButton>
			<IconButton label={keepLabel} shortcut="⌘↵" size="2xs" onClick={onKeep}>
				<Check />
			</IconButton>
		</>
	);
};

interface TQuickActionsProps {
	keepLabel: string;
	discardLabel: string;
	onKeep: () => void;
	onDiscard: () => void;
}

/**
 * The agent's reasons for a change, like a comment on a line in a GitHub review: small and muted, so it doesn't read
 * as the page's text. The page's bar or the review's card names the agent.
 */
export const ChangeReasons: React.FC<{ reasons: string[]; className?: string }> = (props) => {
	const { reasons, className } = props;
	if (!reasons.length) {
		return null;
	}
	return (
		<div
			className={cn(
				'text-muted-foreground-1 flex min-w-0 items-start gap-1.5 text-[13px] leading-snug whitespace-normal',
				className
			)}
		>
			<MessageSquareText aria-hidden className="text-suggestion mt-0.5 size-3.5 shrink-0" />
			<div className="min-w-0">
				{reasons.map((reason) => (
					<p key={reason}>{reason}</p>
				))}
			</div>
		</div>
	);
};
