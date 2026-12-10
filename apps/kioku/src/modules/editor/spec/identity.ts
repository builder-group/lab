import type { TMdBlock } from '../markdown/ast';
import type { TBlockDefinition } from './types';

/*
 * A block's identity in the file, by the body spec's "Identities": who owns it, its name and the version of its format.
 * Kioku's fenced blocks are ` ```kioku.view `, and its containers bare names, `:::toggle`, both versioned with the
 * workspace; another owner's containers are `:::owner.name@N`, and its fences read as code. A spec claims its identity
 * up to the version it knows, so a block a newer version wrote is never read and rewritten by an older spec.
 */

/** The owner of Kioku's own blocks */
export const KIOKU_OWNER = 'kioku';

export interface TBlockIdentity {
	owner: string;
	name: string;
	/** The version of the block's format, 1 without one written */
	version: number;
}

/**
 * The identity a container or a fenced block was read with, `null` for any other block and for a name without an
 * identity's form, which no spec claims
 */
export function readIdentity(block: TMdBlock): TBlockIdentity | null {
	if (block.type !== 'fenced_block' && block.type !== 'container') {
		return null;
	}
	const identity = parseIdentity(block.name);
	if (block.type === 'container') {
		// A container's name alone is Kioku's
		return identity == null
			? { owner: KIOKU_OWNER, name: block.name, version: 1 }
			: identity.owner !== KIOKU_OWNER
				? identity
				: null;
	}
	return identity;
}

/** `owner.name` or `owner.name@N`, whose last dot parts the owner from the name, `null` for a word without its form */
export function parseIdentity(word: string): TBlockIdentity | null {
	const [, owner, name, version] = IDENTITY.exec(word) ?? [];
	return owner != null && name != null ? { owner, name, version: Number(version ?? 1) } : null;
}

/** The body spec's `owner , "." , name , [ "@" , version ]` */
const IDENTITY =
	/^([A-Za-z][A-Za-z\d-]*(?:\.[A-Za-z][A-Za-z\d-]*)*)\.([A-Za-z][A-Za-z\d-]*)(?:@([1-9]\d*))?$/;

/**
 * The identity a fenced or directive spec claims, with the newest version it reads; `null` for a spec of another form
 * or one claiming every directive
 */
export function specIdentity(spec: TBlockDefinition): TBlockIdentity | null {
	const form = spec.markdown;
	if (!('fence' in form) && !('directive' in form)) {
		return null;
	}
	if ('fence' in form) {
		return { owner: KIOKU_OWNER, name: form.fence, version: 1 };
	}
	const name = form.directive;
	return name !== '*'
		? { owner: form.owner ?? KIOKU_OWNER, name, version: form.version ?? 1 }
		: null;
}

/** Whether `spec` reads a block of identity `read`: the same owner and name, in a version it knows */
export function isClaimedBy(spec: TBlockDefinition, read: TBlockIdentity | null): boolean {
	const known = specIdentity(spec);
	return (
		known != null &&
		read != null &&
		known.owner === read.owner &&
		known.name === read.name &&
		read.version <= known.version
	);
}

/**
 * The identity a fenced block or container of `spec` is written with, `null` for a spec of another form or one claiming
 * every directive
 */
export function identityWritten(spec: TBlockDefinition): string | null {
	const identity = specIdentity(spec);
	if (identity == null) {
		return null;
	}
	const { owner, name, version } = identity;
	if (owner === KIOKU_OWNER && 'directive' in spec.markdown) {
		return name;
	}
	return `${owner}.${name}${version > 1 ? `@${String(version)}` : ''}`;
}

/** How the file names a block of `spec`, such as ```` ```kioku.view ```` or `:::acme.quiz`, for messages and keys */
export function formKey(spec: TBlockDefinition): string | null {
	const written = identityWritten(spec);
	return written != null
		? `${'fence' in spec.markdown ? '```' : ':::'}${written.replace(/@\d+$/, '')}`
		: null;
}
