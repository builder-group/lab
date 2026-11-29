import { FilePen } from 'lucide-react';
import React from 'react';
import { Avatar, Tooltip } from '@/components';
import { cn } from '@/lib';
import { agentHue, agentInitials, authorName, type TAuthor } from './authors';

/**
 * An author's avatar: your initials on the muted fill, an agent's two letters on a muted fill of its own hue, and
 * a file for changes made outside Kioku. Hovering an agent's avatar names it and its session.
 */
export const AuthorAvatar: React.FC<TAuthorAvatarProps> = (props) => {
	const { author, size = 'xs', hasTooltip = author.kind === 'agent', className } = props;
	if (author.kind === 'agent') {
		const avatar = (
			<span
				role="img"
				aria-label={author.name}
				style={{ '--agent-hue': agentHue(author.name) } as React.CSSProperties}
				className={cn(
					SIZES[size],
					'agent-avatar relative flex shrink-0 items-center justify-center rounded font-semibold tracking-[-0.02em] select-none',
					className
				)}
			>
				{agentInitials(author.name)}
			</span>
		);
		return hasTooltip ? (
			<Tooltip content={<AgentTooltip name={author.name} session={author.session} />}>
				{avatar}
			</Tooltip>
		) : (
			avatar
		);
	}
	const avatar =
		author.kind === 'outside' ? (
			<span
				role="img"
				aria-label="Changed outside Kioku"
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
	/** Names the author on hover, by default only an agent and its session */
	hasTooltip?: boolean;
	className?: string;
}

// The sizes of `Avatar`, with two letters a touch smaller
const SIZES = {
	xs: 'size-4 text-[7.5px]',
	sm: 'size-6 text-[10px]',
	base: 'size-8 text-xs'
} as const;

/** "Claude Code" and, when known, "Session 3f2a9c1e" */
const AgentTooltip: React.FC<{ name: string; session: string | undefined }> = (props) => {
	const { name, session } = props;
	return (
		<span className="flex flex-col">
			<span>{name}</span>
			{session != null && session !== '' ? (
				<span className="text-muted-foreground-2 font-normal">Session {session.slice(0, 8)}</span>
			) : null}
		</span>
	);
};

/** Several authors overlapping like GitHub's co-authors, the first in front */
export const AuthorStack: React.FC<TAuthorStackProps> = (props) => {
	const { authors, size = 'xs', hasTooltips } = props;
	return (
		<span className="flex shrink-0 items-center">
			{authors.map((author, i) => (
				<span
					key={`${author.kind}:${authorName(author)}`}
					style={{ zIndex: authors.length - i }}
					className={cn('relative rounded', i > 0 && '-ml-1 outline-2 outline-(--bg)')}
				>
					<AuthorAvatar author={author} size={size} hasTooltip={hasTooltips} />
				</span>
			))}
		</span>
	);
};

interface TAuthorStackProps {
	authors: TAuthor[];
	size?: 'xs' | 'sm';
	/** Each avatar's own tooltip, off where the stack has one of its own */
	hasTooltips?: boolean;
}
