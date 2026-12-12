import React from 'react';
import { Avatar, avatarTile, Tooltip, type TAvatarSize, type TIcon } from '@/components';
import { cn } from '@/lib';
import { ClaudeIcon, CursorIcon, GithubIcon, NotionIcon, OpenAIIcon, OutsideEditIcon } from '@/ui';
import { AppMark, useCreditedApp } from '../apps';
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
 * - an app of the workspace, credited as an agent is, is its own icon, as Settings › Apps shows it
 * - Notion, for an import, is its logo on the tile, and a change made outside Kioku a quiet glyph on it
 *
 * `row` is 16px, for History, Changes and the background-work card; `panel` 20px, for the page panel's history;
 * `header` 24px, for a version's header, each an avatar's size, so every tile follows the avatar's one rule,
 * `avatarTile`. Hovering an agent or an outside change names it.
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
			return <PersonMark name={author.name} size={size} className={className} />;
		case 'outside':
			return (
				<LogoTile label="Changed outside Kioku" size={size} className={cn('text-muted', className)}>
					<OutsideEditIcon className={LOGO} />
				</LogoTile>
			);
		case 'service':
			if (author.name !== 'Notion') {
				return <PersonMark name={author.name} size={size} className={className} />;
			}
			return (
				<LogoTile label={author.name} size={size} className={className}>
					<NotionIcon className={LOGO} />
				</LogoTile>
			);
		case 'agent':
			return (
				<AgentMark name={author.name} session={author.session} size={size} className={className} />
			);
		default:
			return null;
	}
};

/** An agent's logo or letters, or the icon of the app it is, by its session's app id */
const AgentMark: React.FC<{
	name: string;
	session?: string;
	size: TActorSize;
	className?: string;
}> = (props) => {
	const { name, session, size, className } = props;
	const app = useCreditedApp(name, session);
	if (app != null) {
		return (
			<span role="img" aria-label={name} data-app-credit={app.id} className="flex shrink-0">
				<AppMark app={app} size={AVATAR_SIZE[size]} className={className} />
			</span>
		);
	}
	const brand = agentBrand(name);
	if (brand != null) {
		const Icon = BRANDS[brand];
		return (
			<LogoTile label={name} brand={brand} size={size} className={className}>
				<Icon className={LOGO} />
			</LogoTile>
		);
	}
	return (
		<span
			role="img"
			aria-label={name}
			style={{ '--agent-hue': agentHue(name) } as React.CSSProperties}
			className={cn(
				avatarTile(AVATAR_SIZE[size]),
				'agent-avatar relative flex shrink-0 items-center justify-center font-semibold select-none',
				className
			)}
		>
			{agentInitials(name)}
		</span>
	);
};

/** The initials of a name on its tile */
const PersonMark: React.FC<{ name: string; size: TActorSize; className?: string }> = (props) => {
	const { name, size, className } = props;
	return <Avatar name={name} size={AVATAR_SIZE[size]} aria-label={name} className={className} />;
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
				avatarTile(AVATAR_SIZE[size]),
				'bg-avatar text-avatar-content flex shrink-0 items-center justify-center',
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

// Each size's avatar
const AVATAR_SIZE: Record<TActorSize, TAvatarSize> = {
	row: 'mini',
	panel: 'small',
	header: 'regular'
};

// A logo inside its tile, smaller so its corners stay clear; a class of its own, so a row's icon size never reaches it
const LOGO = 'size-[62%]';

// Claude's logo keeps its orange; the monochrome logos take the tile's text color
const BRANDS: Record<TAgentBrand, TIcon> = {
	claude: ClaudeIcon,
	openai: OpenAIIcon,
	cursor: CursorIcon,
	github: GithubIcon
};

// The session an app's writes are credited under, `app:<id>`, see Rust's `pages::app_writes`
const APP_SESSION = 'app:';

/** "Claude Code" and, when known, "Session 3f2a9c1e", or "App" for an app's writes */
const AgentTooltip: React.FC<{ name: string; session: string | undefined }> = (props) => {
	const { name, session } = props;
	return (
		<span className="flex flex-col">
			<span>{name}</span>
			{session?.startsWith(APP_SESSION) === true ? (
				<span className="text-subtle font-normal">App</span>
			) : session != null && session !== '' ? (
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
						avatarTile(AVATAR_SIZE[size]),
						'relative',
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
