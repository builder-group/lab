import React from 'react';
import { FileTextIcon, Table2Icon, type TIcon } from '@/components';
import type { PageCard } from '@/environment';
import { cn } from '@/lib';

/**
 * A page's own icon from its card: its emoji, else a page's or a database's glyph. A file icon shows as the glyph,
 * since a workspace that isn't open serves the window no files. Home's cards and ⌘K on Home draw a page by it, so
 * both show the page as its workspace's sidebar does.
 */
export const CardIcon: React.FC<TCardIconProps> = (props) => {
	const { card, className } = props;
	const emoji = card.icon != null && !card.icon.isFile ? card.icon.value : null;
	if (emoji != null) {
		return (
			<span aria-hidden className={cn('icon-glyph', className)}>
				<span>{emoji}</span>
			</span>
		);
	}
	const Glyph = card.isDatabase ? Table2Icon : FileTextIcon;
	return <Glyph aria-hidden className={className} />;
};

interface TCardIconProps {
	card: Pick<PageCard, 'icon' | 'isDatabase'>;
	className?: string;
}

/** `CardIcon` as an icon a component takes, such as a ⌘K row's, one per emoji so a row keeps its element */
export function cardIcon(card: Pick<PageCard, 'icon' | 'isDatabase'>): TIcon {
	const emoji = card.icon != null && !card.icon.isFile ? card.icon.value : null;
	if (emoji == null) {
		return card.isDatabase ? Table2Icon : FileTextIcon;
	}
	let Emoji = EMOJI_ICONS.get(emoji);
	if (Emoji == null) {
		Emoji = (props) => <CardIcon card={card} className={props.className} />;
		EMOJI_ICONS.set(emoji, Emoji);
	}
	return Emoji;
}

const EMOJI_ICONS = new Map<string, TIcon>();
