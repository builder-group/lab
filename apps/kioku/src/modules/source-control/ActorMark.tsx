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
 * Who made a change, in one rounded-square tile, so every mark has the same shape:
 * - a person, you included, is the tile with the initials of their name
 * - an agent is its product's logo, smaller, on the same tile, Claude's in its orange; an agent Kioku has no logo for
 *   shows its two letters on its own hue
 * - Notion, for an import, is its logo on the tile, and a change made outside Kioku a quiet glyph on it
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
				<LogoTile label="Changed outside Kioku" size={size} className={cn('text-muted', className)}>
					<OutsideEditIcon />
				</LogoTile>
			);
		case 'service':
			if (author.name !== 'Notion') {
				return (
					<Avatar
						name={author.name}
						size={null}
						aria-label={author.name}
						className={cn(SLOT[size], PERSON_TEXT[size], className)}
					/>
				);
			}
			return (
				<LogoTile label={author.name} size={size} className={className}>
					<NotionIcon />
				</LogoTile>
			);
		case 'agent': {
			const brand = agentBrand(author.name);
			if (brand != null) {
				const Icon = BRANDS[brand];
				return (
					<LogoTile label={author.name} brand={brand} size={size} className={className}>
						<Icon />
					</LogoTile>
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

/** A logo or glyph on the tile a person's initials have, smaller than the tile so its corners stay clear */
const LogoTile: React.FC<TLogoTileProps> = (props) => {
	const { label, brand, size, className, children } = props;
	return (
		<span
			role="img"
			aria-label={label}
			data-brand={brand}
			className={cn(
				SLOT[size],
				'bg-neutral text-neutral-content flex shrink-0 items-center justify-center [&_svg]:size-[62%]',
				className
			)}
		>
			{children}
		</span>
	);
};

interface TLogoTileProps {
	label: string;
	brand?: TAgentBrand;
	size: TActorSize;
	className?: string;
	children: React.ReactNode;
}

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

// Claude's logo keeps its orange; the monochrome logos take the tile's text color
const BRANDS: Record<TAgentBrand, TIcon> = {
	claude: ClaudeIcon,
	openai: OpenAIIcon,
	cursor: CursorIcon,
	github: GithubIcon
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
