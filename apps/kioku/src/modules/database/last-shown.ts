import type { WorkspaceCx } from '../workspace';
import type { TDatabaseSchema } from './database';

/*
 * What databases showed last, their schemas, views as Rust works them out, rows and boards' columns, by what was asked,
 * so a view opened again shows them while it reads them again. Bounded, the oldest forgotten first.
 */
const lastShown = new WeakMap<WorkspaceCx, Map<string, unknown>>();
const LAST_SHOWN = 40;

/** What was shown last for `key`, `null` for nothing */
export function recall<T>(workspace: WorkspaceCx, key: string): T | null {
	return (lastShown.get(workspace)?.get(key) as T | undefined) ?? null;
}

/** Keeps `value` as what was shown last for `key` */
export function remember(workspace: WorkspaceCx, key: string, value: unknown): void {
	let known = lastShown.get(workspace);
	if (known == null) {
		known = new Map();
		lastShown.set(workspace, known);
	}
	known.delete(key);
	known.set(key, value);
	for (const oldest of known.keys()) {
		if (known.size <= LAST_SHOWN) {
			break;
		}
		known.delete(oldest);
	}
}

/** A schema as read last, with its JSON as the key that tells a read that changed nothing */
export interface TKnownSchema {
	key: string;
	schema: TDatabaseSchema;
}

/** The schema of the database at `folder` as read last, `null` for none */
export function recallSchema(workspace: WorkspaceCx, folder: string): TKnownSchema | null {
	return recall<TKnownSchema>(workspace, `schema:${folder}`);
}

/** Keeps `schema` as the database at `folder` read last */
export function rememberSchema(
	workspace: WorkspaceCx,
	folder: string,
	schema: TDatabaseSchema
): TKnownSchema {
	const known = { key: JSON.stringify(schema), schema };
	remember(workspace, `schema:${folder}`, known);
	return known;
}
