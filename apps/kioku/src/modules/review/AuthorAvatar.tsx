import { FilePen } from 'lucide-react';
import React from 'react';
import { Avatar, Tooltip } from '@/components';
import { cn } from '@/lib';
import { agentHue, authorName, type TAuthor } from './authors';

/**
 * An author's avatar: your initials on the muted fill, an agent's initial on its own colour, and a file for changes
 * made outside Kioku
 */
export const AuthorAvatar: React.FC<TAuthorAvatarProps> = (props) => {
	const { author, size = 'xs', hasTooltip = false, className } = props;
	const avatar =
		author.kind === 'agent' ? (
			<span
				aria-hidden
				style={{ '--agent': agentHue(author.name) } as React.CSSProperties}
				className={cn(
					SIZES[size],
					'relative flex shrink-0 items-center justify-center rounded font-semibold select-none',
					'bg-[color-mix(in_oklch,var(--agent)_18%,var(--card))] text-[color-mix(in_oklch,var(--agent)_82%,var(--fg))]',
					className
				)}
			>
				{author.name.slice(0, 1).toUpperCase()}
			</span>
		) : author.kind === 'outside' ? (
			<span
				aria-hidden
				className={cn(
					SIZES[size],
					'bg-muted text-icon-muted flex shrink-0 items-center justify-center rounded',
					className
				)}
			>
				<FilePen className="size-[62%]" />
			</span>
		) : (
			<Avatar name={author.name} size={size} className={className} />
		);
	return hasTooltip ? <Tooltip content={authorName(author)}>{avatar}</Tooltip> : avatar;
};

interface TAuthorAvatarProps {
	author: TAuthor;
	size?: 'xs' | 'sm' | 'base';
	hasTooltip?: boolean;
	className?: string;
}

// The sizes of `Avatar`
const SIZES = {
	xs: 'size-4 text-[9px]',
	sm: 'size-6 text-[11px]',
	base: 'size-8 text-xs'
} as const;

/** Several authors overlapping like GitHub's co-authors, the first in front */
export const AuthorStack: React.FC<{ authors: TAuthor[]; size?: 'xs' | 'sm' }> = (props) => {
	const { authors, size = 'xs' } = props;
	return (
		<span className="flex shrink-0 items-center">
			{authors.map((author, i) => (
				<span
					key={`${author.kind}:${authorName(author)}`}
					style={{ zIndex: authors.length - i }}
					className={cn('relative rounded', i > 0 && '-ml-1 outline-2 outline-(--bg)')}
				>
					<AuthorAvatar author={author} size={size} />
				</span>
			))}
		</span>
	);
};
