import { FENCE_VERSIONS } from '@/environment';
import type { TMdBlock } from '../markdown/ast';
import type { TBlockDefinition } from './types';

/*
 * A block's identity in the file, by the body spec's "Identity and version" and "Blocks from third parties": who owns
 * it, its name and the version of its format. Kioku's fenced blocks are ` ```kioku-view@1 `, whose versions
 * `kioku-format` owns, and its containers bare names, `:::toggle`, versioned with the workspace; a third party's are
 * `owner-name@N` in either envelope. A spec claims its identity up to the version it knows, so a block a newer
 * version wrote is never read and rewritten by an older spec.
 */

/** The owner of Kioku's own blocks */
export const KIOKU_OWNER = 'kioku';

export interface TBlockIdentity {
	owner: string;
	name: string;
	/** The version written, `null` when none is: a Kioku container, or a Kioku fence that reads as the current one */
	version: number | null;
}

/**
 * The identity a container or a fenced block was read with, `null` for any other block and for a name without an
 * identity's form, such as `toggle@1`, which no spec claims
 */
export function readIdentity(block: TMdBlock): TBlockIdentity | null {
	if (block.type === 'fenced_block') {
		// The engine splits Kioku's family from its version, and keeps a third party's identity whole
		return block.name.includes('@')
			? partyIdentity(block.name)
			: { owner: KIOKU_OWNER, name: block.name, version: block.version ?? null };
	}
	if (block.type === 'container') {
		return block.name.includes('@')
			? partyIdentity(block.name)
			: { owner: KIOKU_OWNER, name: block.name, version: null };
	}
	return null;
}

/** `owner-name@N`, a third party's identity, `null` for a word without its form */
export function partyIdentity(word: string): TBlockIdentity | null {
	const match = PARTY_IDENTITY.exec(word);
	const [, owner, name, version] = match ?? [];
	if (owner == null || name == null || version == null || owner === KIOKU_OWNER) {
		return null;
	}
	return { owner, name, version: Number(version) };
}

/** The body spec's `owner , "-" , name , "@" , version` */
const PARTY_IDENTITY = /^([A-Za-z][A-Za-z\d]*)-([A-Za-z][A-Za-z\d-]*)@([1-9]\d*)$/;

/**
 * The identity a fenced or directive spec claims, with the newest version it reads: its own for a third party's, and
 * `kioku-format`'s for a Kioku fence; `null` for a spec of another form or one claiming every directive
 */
export function specIdentity(spec: TBlockDefinition): TBlockIdentity | null {
	const form = spec.markdown;
	if ('fence' in form) {
		const owner = form.owner ?? KIOKU_OWNER;
		const current: Partial<Record<string, number>> = FENCE_VERSIONS;
		const version = owner === KIOKU_OWNER ? (current[form.fence] ?? 1) : (form.version ?? null);
		return { owner, name: form.fence, version };
	}
	if ('directive' in form && form.directive !== '*') {
		return {
			owner: form.owner ?? KIOKU_OWNER,
			name: form.directive,
			version: form.version ?? null
		};
	}
	return null;
}

/** Whether `spec` reads a block of identity `read`: the same owner and name, in a version it knows */
export function isClaimedBy(spec: TBlockDefinition, read: TBlockIdentity | null): boolean {
	const known = specIdentity(spec);
	if (known == null || read == null || known.owner !== read.owner || known.name !== read.name) {
		return false;
	}
	// Without a version written, a block is the current one
	return (read.version ?? known.version ?? 0) <= (known.version ?? 0);
}

/**
 * The name and version the engine writes a fenced block of `spec` with: Kioku's family and its version, or a third
 * party's whole identity. `read` is the version it was read with, which it keeps; a new block takes the spec's.
 */
export function fenceWritten(
	spec: TBlockDefinition,
	read: number | null
): { name: string; version: number | undefined } | null {
	const identity = specIdentity(spec);
	if (identity == null || !('fence' in spec.markdown)) {
		return null;
	}
	const version = read ?? identity.version ?? undefined;
	return identity.owner === KIOKU_OWNER
		? { name: identity.name, version }
		: { name: `${identity.owner}-${identity.name}@${String(version)}`, version: undefined };
}

/**
 * The identity a container of `spec` is written with: a Kioku name, or a third party's `owner-name@N` in the version
 * it was read with or its spec's; `null` for a spec claiming every directive
 */
export function directiveWritten(spec: TBlockDefinition, read: number | null): string | null {
	const identity = specIdentity(spec);
	if (identity == null || !('directive' in spec.markdown)) {
		return null;
	}
	const version = read ?? identity.version;
	return identity.owner === KIOKU_OWNER || version == null
		? identity.name
		: `${identity.owner}-${identity.name}@${String(version)}`;
}

/** How the file names a block of `spec`, such as ```` ```kioku-view ```` or `:::acme-quiz`, for messages and keys */
export function formKey(spec: TBlockDefinition): string | null {
	const identity = specIdentity(spec);
	if (identity == null) {
		return null;
	}
	const prefix = 'fence' in spec.markdown ? '```' : ':::';
	const name =
		identity.owner === KIOKU_OWNER
			? 'fence' in spec.markdown
				? `kioku-${identity.name}`
				: identity.name
			: `${identity.owner}-${identity.name}`;
	return `${prefix}${name}`;
}
