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
 * `header` 24px, for a version's header. Every size follows one rule, `TILE`: the tile rounds at a quarter of its side,
 * as macOS's 4, 5 and 6 radii go with its 16, 20 and 24 controls, so the smallest still reads as a square, and its
 * letters, a person's or an agent's, are 45% of it, as a Mac's monograms are. Hovering an agent or an outside change
 * names it.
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
					className={cn(SLOT[size], TILE, className)}
				/>
			);
		case 'outside':
			return (
				<LogoTile label="Changed outside Kioku" size={size} className={cn('text-muted', className)}>
					<OutsideEditIcon className={LOGO} />
				</LogoTile>
			);
		case 'service':
			if (author.name !== 'Notion') {
				return (
					<Avatar
						name={author.name}
						size={null}
						aria-label={author.name}
						className={cn(SLOT[size], TILE, className)}
					/>
				);
			}
			return (
				<LogoTile label={author.name} size={size} className={className}>
					<NotionIcon className={LOGO} />
				</LogoTile>
			);
		case 'agent': {
			const brand = agentBrand(author.name);
			if (brand != null) {
				const Icon = BRANDS[brand];
				return (
					<LogoTile label={author.name} brand={brand} size={size} className={className}>
						<Icon className={LOGO} />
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
						TILE,
						'agent-avatar relative flex shrink-0 items-center justify-center font-semibold select-none',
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
				TILE,
				'bg-neutral text-neutral-content flex shrink-0 items-center justify-center',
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

// The tile's side for each size
const SLOT: Record<TActorSize, string> = {
	row: '[--tile:calc(var(--spacing)*4)]',
	panel: '[--tile:calc(var(--spacing)*5)]',
	header: '[--tile:calc(var(--spacing)*6)]'
};

// A logo inside its tile, smaller so its corners stay clear; a class of its own, so a row's icon size never reaches it
const LOGO = 'size-[62%]';

// One rule for every size: rounded at a quarter of the side, letters at 45% of it, below the type scale as a glyph is
const TILE =
	'size-(--tile) rounded-[calc(var(--tile)/4)] text-[calc(var(--tile)*0.45)] leading-none';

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
					className={cn(
						SLOT[size],
						'relative rounded-[calc(var(--tile)/4)]',
						i > 0 && '-ml-1 outline-2 outline-(--base-300)'
					)}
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
