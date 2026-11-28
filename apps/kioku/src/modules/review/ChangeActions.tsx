import { Check, X } from 'lucide-react';
import React from 'react';
import { Button, IconButton, Tooltip } from '@/components';
import { AuthorAvatar } from './AuthorAvatar';
import type { TAuthor } from './authors';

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

/** The agent's reasons for a change, like a comment on a line in a GitHub review */
export const ChangeReasons: React.FC<{ author: TAuthor; reasons: string[] }> = (props) => {
	const { author, reasons } = props;
	if (!reasons.length) {
		return null;
	}
	return (
		<div className="text-muted-foreground-1 flex min-w-0 items-start gap-1.5 text-sm leading-snug">
			<AuthorAvatar author={author} className="mt-0.5" />
			<div className="min-w-0">
				{reasons.map((reason) => (
					<p key={reason}>{reason}</p>
				))}
			</div>
		</div>
	);
};
