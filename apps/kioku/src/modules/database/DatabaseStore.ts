import { createState } from 'feature-state';
import { commands } from '@/environment';
import { errorMessage } from '@/lib';
import type { WorkspaceCx } from '../workspace';
import type { TDatabaseSchema } from './database';

/**
 * The databases of one workspace as Rust reads their database.yaml, the one cache every view, page and menu reads a
 * schema from. A database's page, its view blocks, New and the templates' menu ask for the same folder and share its
 * reads: reads asked for the same change run once, they land in the order they were asked, and one read ahead of a
 * view, such as on the pointer going down on a sidebar row, shows in a view already showing as in one opening.
 */
export class DatabaseStore {
	/** Each database as read last, by folder, the same object while a read finds nothing changed */
	readonly $schemas = createState<ReadonlyMap<string, TDatabaseSchema>>(new Map());
	/** Why the last read of a database failed, by folder, until a read of it doesn't */
	readonly $errors = createState<ReadonlyMap<string, string>>(new Map());
	/** Every database of the workspace, by folder, as read last together, `null` until then */
	readonly $all = createState<ReadonlyMap<string, TDatabaseSchema> | null>(null);

	// The JSON of each schema kept, which tells a read that changed nothing
	private readonly keys = new Map<string, string>();
	// Each folder's newest read and what asked for it, so reads for the same change are one
	private readonly reads = new Map<string, { cause: unknown; read: Promise<void> }>();
	// How many reads of each folder started, and the newest of them that landed
	private readonly counts = new Map<string, number>();
	private readonly landed = new Map<string, number>();
	private allRead: { cause: TReadAllCause; read: Promise<void> } | null = null;

	constructor(private readonly root: string) {}

	/** The database at `folder` as read last, `null` before any read */
	schema(folder: string): TDatabaseSchema | null {
		return this.$schemas.get().get(folder) ?? null;
	}

	/**
	 * Reads the database at `folder`, resolving once this read, or a newer one, shows, so a caller that wrote its file
	 * sees its write. A read for the same `cause` as the one on its way is that one; without a cause each
	 * call reads again.
	 */
	read(folder: string, cause: unknown = Symbol('read')): Promise<void> {
		const last = this.reads.get(folder);
		if (last != null && Object.is(last.cause, cause)) {
			return last.read;
		}
		const count = (this.counts.get(folder) ?? 0) + 1;
		this.counts.set(folder, count);
		const read = (async (): Promise<void> => {
			let schema: TDatabaseSchema | null = null;
			let error: string | null = null;
			try {
				schema = await commands.readDatabase(this.root, folder);
			} catch (reason) {
				console.error(reason);
				error = errorMessage(reason);
			}
			// One that lands after a newer one never replaces it; one that lands first shows until the newer one lands
			if ((this.landed.get(folder) ?? 0) > count) {
				return;
			}
			this.landed.set(folder, count);
			this.setError(folder, error);
			if (schema != null) {
				this.keep(schema, folder);
			}
		})();
		this.reads.set(folder, { cause, read });
		return read;
	}

	/**
	 * The database at `folder` as its file is now, read again for a caller that acts on it, such as deleting a template
	 * the database names; throws why the read failed
	 */
	async current(folder: string): Promise<TDatabaseSchema> {
		await this.read(folder);
		const schema = this.schema(folder);
		const error = this.$errors.get().get(folder);
		if (error != null || schema == null) {
			throw new Error(error ?? `No database at ${folder}`);
		}
		return schema;
	}

	/** Reads every database of the workspace in one call, once per `cause` */
	readAll(cause: TReadAllCause): Promise<void> {
		const last = this.allRead?.cause;
		if (
			this.allRead != null &&
			last?.paths === cause.paths &&
			Object.is(last.changed, cause.changed)
		) {
			return this.allRead.read;
		}
		const read = (async (): Promise<void> => {
			const list = await commands.readDatabases(this.root).catch((error: unknown) => {
				console.error(error);
				return null;
			});
			// A newer read of every database shows instead
			if (list == null || this.allRead?.cause !== cause) {
				return;
			}
			for (const schema of list) {
				this.keep(schema, schema.folder);
			}
			const known = this.$schemas.get();
			const all = new Map(
				list.map((schema) => [schema.folder, known.get(schema.folder) ?? schema])
			);
			const before = this.$all.get();
			const isSame =
				before != null &&
				before.size === all.size &&
				[...all].every(([folder, schema]) => before.get(folder) === schema);
			if (!isSame) {
				this.$all.set(all);
			}
		})();
		this.allRead = { cause, read };
		return read;
	}

	// Keeps `schema` as the database at `folder`, the object kept before while it is the same
	private keep(schema: TDatabaseSchema, folder: string): void {
		const key = JSON.stringify(schema);
		if (this.keys.get(folder) === key) {
			return;
		}
		this.keys.set(folder, key);
		this.$schemas.set(new Map(this.$schemas.get()).set(folder, schema));
		const all = this.$all.get();
		if (all?.has(folder) === true) {
			this.$all.set(new Map(all).set(folder, schema));
		}
	}

	private setError(folder: string, error: string | null): void {
		const errors = this.$errors.get();
		if ((errors.get(folder) ?? null) === error) {
			return;
		}
		const next = new Map(errors);
		if (error == null) {
			next.delete(folder);
		} else {
			next.set(folder, error);
		}
		this.$errors.set(next);
	}
}

/** What a read of every database follows: the databases' folders, and the last change of a database.yaml */
interface TReadAllCause {
	paths: string;
	changed: unknown;
}

/** The database store of `workspace`, made on first use */
export function databaseStore(workspace: WorkspaceCx): DatabaseStore {
	let store = stores.get(workspace);
	if (store == null) {
		store = new DatabaseStore(workspace.root);
		stores.set(workspace, store);
	}
	return store;
}

const stores = new WeakMap<WorkspaceCx, DatabaseStore>();
