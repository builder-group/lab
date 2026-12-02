import type React from 'react';
import type { Version } from '@/environment';

/**
 * Who made a change, like a GitHub user: you, under the name Settings gives git, an agent by the name its MCP client
 * gives, another person whose versions came in through sync, a service such as Notion for an import, or something
 * outside Kioku nobody can be named for
 */
export type TAuthor =
	| { kind: 'you'; name: string }
	| { kind: 'agent'; name: string; session?: string }
	| { kind: 'person'; name: string }
	| { kind: 'service'; name: string }
	| { kind: 'outside' };

export function authorName(author: TAuthor): string {
	return author.kind === 'outside' ? 'Outside Kioku' : author.name;
}

/** An author as a sentence names them: "You", "Claude Code", "Ada" or "Something outside Kioku" */
export function authorWords(author: TAuthor): string {
	switch (author.kind) {
		case 'you':
			return 'You';
		case 'outside':
			return 'Something outside Kioku';
		default:
			return author.name;
	}
}

/** The message `import` gives the version an import from Notion makes */
const NOTION_IMPORT = 'Import from Notion';

/**
 * A version's authors, the first leading: the agents whose writes are in it and outside Kioku when it holds changes
 * made there, or Notion for an import, then whoever saved it. `user` is the name your versions are saved under.
 */
export function versionAuthors(version: Version, user: string): TAuthor[] {
	const saver: TAuthor =
		version.author === user
			? { kind: 'you', name: version.author }
			: { kind: 'person', name: version.author };
	if (version.message === NOTION_IMPORT) {
		return [{ kind: 'service', name: 'Notion' }, saver];
	}
	const agents = version.agents.map((name): TAuthor => ({ kind: 'agent', name }));
	const outside: TAuthor[] = version.outside.length > 0 ? [{ kind: 'outside' }] : [];
	return [...agents, ...outside, saver];
}

/**
 * "Claude Code · saved by you", "Outside Kioku · saved by you", "You" or "Ada": who made a version, in the person's
 * words
 */
export function versionByline(version: Version, user: string): string {
	const saver = version.author === user ? 'you' : version.author;
	const credited = [...version.agents, ...(version.outside.length > 0 ? ['Outside Kioku'] : [])];
	if (!credited.length) {
		return version.author === user ? 'You' : version.author;
	}
	return `${credited.join(', ')} · saved by ${saver}`;
}

/**
 * A version as a line of activity, as Notion's reads, "Claude Code edited Life Hub": who leads it, and what they did
 * when Kioku wrote the message, its first word as a verb ("edited", "created", "renamed", "deleted"). A message
 * someone wrote, such as ⌘S's name or an agent's summary, has no verb to take, so `did` is `null` and the message
 * stays the version's name.
 */
export function versionActivity(
	version: Version,
	user: string
): { who: string; did: string | null } {
	const lead = versionAuthors(version, user)[0];
	const who = lead == null ? version.author : authorWords(lead);
	const match = /^(New|Edited|Renamed|Deleted) (.+)$/s.exec(version.message);
	if (match == null) {
		return { who, did: null };
	}
	const [, verb = '', rest = ''] = match;
	return { who, did: `${VERBS[verb] ?? verb.toLowerCase()} ${rest}` };
}

// "New Dune" reads "created Dune" after a name, as Notion says a page was created
const VERBS: Record<string, string> = { New: 'created' };

/** What was done to a file, after a name: "created", "edited", "renamed" or "deleted" */
export function changeVerb(status: 'added' | 'modified' | 'deleted' | 'renamed'): string {
	switch (status) {
		case 'added':
			return 'created';
		case 'deleted':
			return 'deleted';
		case 'renamed':
			return 'renamed';
		default:
			return 'edited';
	}
}

/**
 * The color of a change's marks, its margin bar and accents, by who made it: an agent's own hue, the one its avatar
 * has, neutral for a person and the attention color for a change made outside Kioku. See `agent-tint` in styles.css.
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

/** The products whose mark Kioku shows for an agent, see `ActorMark` */
export type TAgentBrand = 'claude' | 'openai' | 'cursor' | 'github';

/**
 * Which product an agent is, by the name its MCP client gives: "Claude Code" and "Claude" are Claude, Codex and
 * ChatGPT OpenAI's, Copilot GitHub's. `null` for any other, which shows its two letters.
 */
export function agentBrand(name: string): TAgentBrand | null {
	const lower = name.toLowerCase();
	if (/\bclaude\b/.test(lower)) {
		return 'claude';
	}
	if (/\b(codex|openai|chatgpt)\b/.test(lower)) {
		return 'openai';
	}
	if (/\bcursor\b/.test(lower)) {
		return 'cursor';
	}
	if (/\b(github|copilot)\b/.test(lower)) {
		return 'github';
	}
	return null;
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
 * Each agent's hue in OKLCH degrees, the same every time for the same name, for its avatar's muted fill and the
 * marks of its changes. Claude takes the hue of its orange mark, so its changes read as its own; the others take one
 * of a set, none near the diff's red and green or the selection blue.
 */
export function agentHue(name: string): number {
	if (agentBrand(name) === 'claude') {
		return CLAUDE_HUE;
	}
	let hash = 0;
	for (const char of name) {
		hash = (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0;
	}
	return AGENT_HUES[hash % AGENT_HUES.length] ?? 210;
}

// Claude's #D97757 in OKLCH
const CLAUDE_HUE = 41;
// Amber to slate blue and rose, seven so Codex, Cursor and others each get their own
const AGENT_HUES = [75, 100, 215, 240, 195, 175, 330];
