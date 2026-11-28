import type React from 'react';
import type { TVersion } from '@/environment';

/**
 * Who made a change, like a GitHub user: you, under git's `user.name`, an agent by the name its change set gives,
 * another person whose versions came in through sync, or something outside Kioku nobody can be named for
 */
export type TAuthor =
	| { kind: 'you'; name: string }
	| { kind: 'agent'; name: string; session?: string }
	| { kind: 'person'; name: string }
	| { kind: 'outside' };

export function authorName(author: TAuthor): string {
	return author.kind === 'outside' ? 'Outside Kioku' : author.name;
}

/**
 * A version's authors, the first leading: the agents whose suggestions were kept in it, then whoever saved it.
 * `user` is the name your versions are saved under.
 */
export function versionAuthors(version: TVersion, user: string): TAuthor[] {
	const saver: TAuthor =
		version.author === user
			? { kind: 'you', name: version.author }
			: { kind: 'person', name: version.author };
	const agents = version.agents.map((name): TAuthor => ({ kind: 'agent', name }));
	return [...agents, saver];
}

/** "Claude Code · kept by you", "You" or "Benno": who made a version, in the person's words */
export function versionByline(version: TVersion, user: string): string {
	const saver = version.author === user ? 'you' : version.author;
	if (!version.agents.length) {
		return version.author === user ? 'You' : version.author;
	}
	return `${version.agents.join(', ')} · kept by ${saver}`;
}

/**
 * The colour of a change's marks, its margin bar and accents, by who made it: an agent's own hue, the one its avatar
 * has, neutral for a person and the attention colour for a change made outside Kioku. See `agent-tint` in styles.css.
 */
export function authorTint(author: TAuthor | undefined): {
	className: string;
	style?: React.CSSProperties;
} {
	switch (author?.kind) {
		case 'agent':
			return {
				className: 'agent-tint',
				style: { '--agent-hue': agentHue(author.name) } as React.CSSProperties
			};
		case 'outside':
			return { className: 'outside-tint' };
		case undefined:
			return { className: '' };
		default:
			return { className: 'person-tint' };
	}
}

/**
 * An agent's two letters, so agents that start alike stay apart: CC for Claude Code, CX for Codex, CU for Cursor,
 * otherwise the first letters of two words or the first two letters
 */
export function agentInitials(name: string): string {
	const known = KNOWN_INITIALS[name.trim().toLowerCase()];
	if (known != null) {
		return known;
	}
	const words = name
		.trim()
		.split(/\s+/)
		.filter((word) => word !== '');
	const letters =
		words.length > 1
			? `${words[0]?.[0] ?? ''}${words[1]?.[0] ?? ''}`
			: (words[0] ?? '').slice(0, 2);
	return letters.toUpperCase();
}

const KNOWN_INITIALS: Record<string, string> = {
	'claude code': 'CC',
	'codex': 'CX',
	'cursor': 'CU'
};

/**
 * Each agent's hue in OKLCH degrees, the same every time for the same name, for its avatar's muted fill. None near
 * the diff's red and green, the suggestion purple or the selection blue, and never a company's brand colour.
 */
export function agentHue(name: string): number {
	let hash = 0;
	for (const char of name) {
		hash = (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0;
	}
	return AGENT_HUES[hash % AGENT_HUES.length] ?? 210;
}

// Orange to slate blue, seven so Claude Code, Codex and Cursor each get their own
const AGENT_HUES = [55, 75, 215, 240, 100, 195, 175];
