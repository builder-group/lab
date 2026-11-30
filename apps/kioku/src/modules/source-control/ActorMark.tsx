import React from 'react';
import {
	Avatar,
	ClaudeIcon,
	CursorIcon,
	GithubIcon,
	NotionIcon,
	OpenAIIcon,
	OutsideEditIcon,
	Tooltip,
	type TIcon
} from '@/components';
import { cn } from '@/lib';
import {
	agentBrand,
	agentHue,
	agentInitials,
	authorName,
	type TAgentBrand,
	type TAuthor
} from './authors';

/**
 * Who made a change, in one square slot, in three kinds of actor:
 * - a person, you included, is a rounded-square avatar with the initials of their name
 * - an agent is its product's mark on a tile, Claude's orange on a light orange one, or its two letters on its own
 *   hue for an agent Kioku has no mark for; Notion, for an import, is its logo
 * - a change made outside Kioku is a quiet glyph without a tile
 *
 * `row` is 16px, for History, Changes and the background-work card; `panel` 20px, for the page panel's history;
 * `header` 24px, for a version's header. Hovering an agent or an outside change names it.
 */
export const ActorMark: React.FC<TActorMarkProps> = (props) => {
	const { author, size = 'row', hasTooltip = author.kind === 'agent', className } = props;
	const mark = <Mark author={author} size={size} className={className} />;
	if (!hasTooltip) {
		return mark;
	}
	return (
		<Tooltip
			content={
				author.kind === 'agent' ? (
					<AgentTooltip name={author.name} session={author.session} />
				) : (
					authorName(author)
				)
			}
		>
			{mark}
		</Tooltip>
	);
};

interface TActorMarkProps {
	author: TAuthor;
	size?: TActorSize;
	/** Names the author on hover, by default only an agent and its session */
	hasTooltip?: boolean;
	className?: string;
}

type TActorSize = 'row' | 'panel' | 'header';

const Mark: React.FC<{ author: TAuthor; size: TActorSize; className?: string }> = (props) => {
	const { author, size, className } = props;
	switch (author.kind) {
		case 'you':
		case 'person':
			return (
				<Avatar
					name={author.name}
					size={null}
					aria-label={author.name}
					className={cn(SLOT[size], PERSON_TEXT[size], className)}
				/>
			);
		case 'outside':
			return (
				<span
					role="img"
					aria-label="Changed outside Kioku"
					className={cn(
						SLOT[size],
						'text-faint flex shrink-0 items-center justify-center',
						className
					)}
				>
					<OutsideEditIcon className="size-[80%]" />
				</span>
			);
		case 'service':
			return (
				<span
					role="img"
					aria-label={author.name}
					className={cn(SLOT[size], 'flex shrink-0 items-center justify-center', className)}
				>
					{author.name === 'Notion' ? (
						<NotionIcon className="size-full" />
					) : (
						<Avatar name={author.name} size={null} className={cn(SLOT[size], PERSON_TEXT[size])} />
					)}
				</span>
			);
		case 'agent': {
			const brand = agentBrand(author.name);
			if (brand != null) {
				const { icon: Icon, tile } = BRANDS[brand];
				return (
					<span
						role="img"
						aria-label={author.name}
						data-brand={brand}
						className={cn(
							SLOT[size],
							'flex shrink-0 items-center justify-center rounded',
							tile,
							className
						)}
					>
						<Icon className="size-[68%]" />
					</span>
				);
			}
			return (
				<span
					role="img"
					aria-label={author.name}
					style={{ '--agent-hue': agentHue(author.name) } as React.CSSProperties}
					className={cn(
						SLOT[size],
						AGENT_TEXT[size],
						'agent-avatar relative flex shrink-0 items-center justify-center rounded font-semibold tracking-[-0.02em] select-none',
						className
					)}
				>
					{agentInitials(author.name)}
				</span>
			);
		}
		default:
			return null;
	}
};

const SLOT: Record<TActorSize, string> = {
	row: 'size-4 rounded',
	panel: 'size-5 rounded',
	header: 'size-6 rounded'
};

// `Avatar`'s initials for each size, sized to their box as a glyph is, below the type scale
/* eslint-disable design/no-raw-px */
const PERSON_TEXT: Record<TActorSize, string> = {
	row: 'text-[8px]',
	panel: 'text-[9px]',
	header: 'text-[10px]'
};

// An agent's two letters, a touch smaller than a person's one or two
const AGENT_TEXT: Record<TActorSize, string> = {
	row: 'text-[7.5px]',
	panel: 'text-[8.5px]',
	header: 'text-[10px]'
};
/* eslint-enable design/no-raw-px */

// Claude's orange on a light tile of it; the monochrome marks in the text colour on the muted tile a person has
const BRANDS: Record<TAgentBrand, { icon: TIcon; tile: string }> = {
	claude: { icon: ClaudeIcon, tile: 'bg-[color:color-mix(in_oklch,#D97757_18%,var(--base-300))]' },
	openai: { icon: OpenAIIcon, tile: 'bg-neutral text-neutral-content' },
	cursor: { icon: CursorIcon, tile: 'bg-neutral text-neutral-content' },
	github: { icon: GithubIcon, tile: 'bg-neutral text-neutral-content' }
};

/** "Claude Code" and, when known, "Session 3f2a9c1e" */
const AgentTooltip: React.FC<{ name: string; session: string | undefined }> = (props) => {
	const { name, session } = props;
	return (
		<span className="flex flex-col">
			<span>{name}</span>
			{session != null && session !== '' ? (
				<span className="text-subtle font-normal">Session {session.slice(0, 8)}</span>
			) : null}
		</span>
	);
};

/** Several authors overlapping like GitHub's co-authors, the first in front */
export const ActorStack: React.FC<TActorStackProps> = (props) => {
	const { authors, size = 'row', hasTooltips } = props;
	return (
		<span className="flex shrink-0 items-center">
			{authors.map((author, i) => (
				<span
					key={`${author.kind}:${authorName(author)}`}
					style={{ zIndex: authors.length - i }}
					className={cn('relative rounded', i > 0 && '-ml-1 outline-2 outline-(--base-300)')}
				>
					<ActorMark author={author} size={size} hasTooltip={hasTooltips} />
				</span>
			))}
		</span>
	);
};

interface TActorStackProps {
	authors: TAuthor[];
	size?: TActorSize;
	/** Each mark's own tooltip, off where the stack has one of its own */
	hasTooltips?: boolean;
}
