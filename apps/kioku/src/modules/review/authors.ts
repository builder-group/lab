import type { TVersion } from '@/environment';

/**
 * Who made a change, like a GitHub user: you, under git's `user.name`, an agent by the name its change set gives,
 * another person whose versions came in through sync, or something outside Kioku nobody can be named for
 */
export type TAuthor =
	| { kind: 'you'; name: string }
	| { kind: 'agent'; name: string }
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

/** "Claude Code, kept by you" or "Benno" for the line under a version */
export function versionByline(version: TVersion, user: string): string {
	const saver = version.author === user ? 'you' : version.author;
	if (!version.agents.length) {
		return version.author;
	}
	return `${version.agents.join(', ')}, kept by ${saver}`;
}

/**
 * Each agent's colour, the same every time for the same name. Picked from the palette's hues, never a company's
 * brand colour.
 */
export function agentHue(name: string): string {
	let hash = 0;
	for (const char of name) {
		hash = (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0;
	}
	return AGENT_HUES[hash % AGENT_HUES.length] ?? 'var(--purple)';
}

const AGENT_HUES = [
	'var(--purple)',
	'var(--orange)',
	'var(--info)',
	'var(--pink)',
	'var(--lime)',
	'var(--complete)'
];
