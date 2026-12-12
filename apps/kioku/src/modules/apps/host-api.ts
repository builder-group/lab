import {
	commands,
	deviceRecord,
	isErrorKind,
	type Access,
	type AppInfo,
	type Database,
	type FilterNode,
	type Row,
	type RowQuery,
	type RowWrite,
	type RowWrote,
	type Sort
} from '@/environment';
import type { WorkspaceCx } from '../workspace';
import { mayAccess } from './permissions';

/*
 * The window's half of an app's API: each call a frame makes, checked against what the app declares and what the
 * person allowed on this device, then carried out through Rust. A write to rows is the app's, not the person's: Rust's
 * `app_write` checks it again and credits it to the app, so Changes and History show it under the app's name and the
 * person reviews and discards it there, as an agent's. A block's own data is the page's, written as the person's edit.
 * Rust's `app_frame_url` serves only an allowed app's files, `app_fetch` checks its origins again, and the frame itself
 * can reach nothing but this port. See docs/apps.md.
 */

export type TResult<T = unknown> =
	{ ok: true; value: T } | { ok: false; code: TErrorCode; message: string };

export type TErrorCode =
	| 'not_allowed'
	| 'not_connected'
	| 'not_found'
	| 'invalid'
	| 'read_only'
	| 'unavailable'
	| 'network'
	| 'timeout';

/**
 * Where a frame shows: a block on a page, with its id once it has an anchor (`blockId`), or a view of a database
 */
export type TInstance =
	| { kind: 'block'; name: string; identity: string; id: string | null }
	| { kind: 'view'; name: string; view: string }
	| { kind: 'job'; name: string; trigger: string };

/** What the host answers a frame from, read at each call so it follows the block and the view as they change */
export interface TFrameEnv {
	workspace: WorkspaceCx;
	app: AppInfo;
	instance: TInstance;
	/** The connected databases by folder, with their keys in the manifest, in the manifest's order */
	databases: readonly TConnected[];
	readOnly: boolean;
	/**
	 * The block's YAML and its write, for a block, and its anchor's give, `null` where the page can't be changed. The
	 * block's id is its link address, `blockId`. `identity` is its fence's, which Rust reads its manifest entry by.
	 */
	block: {
		identity: string;
		source: () => string;
		setSource: (source: string) => void;
		anchored: (() => Promise<string>) | null;
	} | null;
	/** The view's query, its filters and sorts, for a view */
	viewQuery: (() => RowQuery) | null;
	/** The view's layout, `<app id>.<view name>`, and its `settings:` as its database.yaml holds them, for a view */
	view: { layout: string; settings: () => unknown } | null;
	/** The page showing the block or view, which `$this` in a filter means */
	pagePath: string | null;
	/**
	 * A job's run, for a job: its id, which its writes and requests name so Rust credits them to the app and keeps to
	 * the run's limits, and its settings as Rust worked them out
	 */
	job: { run: string; settings: unknown } | null;
	/** What a person calls the block, view or job, which Changes gives as the reason of the app's writes */
	label: string;
}

/** A database a block or view is connected to: its folder, under the manifest's key */
export interface TConnected {
	key: string;
	folder: string;
}

const ok = <T>(value: T): TResult<T> => ({ ok: true, value });
const fail = (code: TErrorCode, message: string): TResult<never> => ({ ok: false, code, message });

/** The most rows one query answers, so an app pages through a big database */
const MAX_ROWS = 1000;
const DEFAULT_ROWS = 100;

/** Values an app keeps on this device, by workspace and app */
const STORAGE = deviceRecord<Record<string, unknown>>({
	name: 'app-storage',
	version: 1,
	is: (value): value is Record<string, unknown> =>
		value != null && typeof value === 'object' && !Array.isArray(value),
	fallback: {}
});

/** Answers one call of a frame; never throws */
export async function answer(env: TFrameEnv, method: string, params: unknown): Promise<TResult> {
	const args = (params ?? {}) as Record<string, unknown>;
	try {
		switch (method) {
			case 'settings':
				return await settingsOf(env);
			case 'block.data':
				return await blockData(env);
			case 'block.setData':
				return await setBlockData(env, args['data']);
			case 'block.id':
				return await blockIdOf(env);
			case 'rows.query':
				return await queryRows(env, (args['query'] ?? {}) as TQuery);
			case 'rows.get':
				return await getRow(env, String(args['id'] ?? ''), keyOf(args));
			case 'rows.update':
				return await updateRow(env, String(args['id'] ?? ''), args['values'], keyOf(args));
			case 'rows.create':
				return await createRow(env, args['values'], args['title'], keyOf(args));
			case 'rows.upsert':
				return await upsertRow(env, args['key'], args['values'], args['title'], keyOf(args));
			case 'open':
				return openRow(env, String(args['id'] ?? ''));
			case 'fetch':
				return await fetchFor(env, args);
			case 'storage.get':
				return ok(storageOf(env).read()[String(args['key'])] ?? null);
			case 'storage.set':
				return setStorage(env, String(args['key']), args['value']);
			default:
				return fail('invalid', `Kioku has no call "${method}". See kioku-app.d.ts for the API.`);
		}
	} catch (error) {
		return fail(codeOf(error), messageOf(error));
	}
}

// MARK: - Settings and the block's data

/** The block's or view's settings, each default where it has none, as Rust works them out */
async function settingsOf(env: TFrameEnv): Promise<TResult> {
	if (env.job != null) {
		return ok(env.job.settings ?? {});
	}
	if (env.block != null) {
		return blockData(env);
	}
	const { view } = env;
	const folder = env.databases[0]?.folder;
	if (view == null || folder == null) {
		return fail('unavailable', 'This has no settings.');
	}
	const schema = await commands.readDatabase(env.workspace.root, folder);
	const read = await commands.readAppViewSettings(
		env.workspace.root,
		view.layout,
		schema.properties.map((p) => p.name),
		(view.settings() ?? {}) as never
	);
	return ok(read.values ?? {});
}

async function blockData(env: TFrameEnv): Promise<TResult> {
	if (env.block == null) {
		return fail('unavailable', 'A view has no block data; keep its settings in kioku.storage.');
	}
	const read = await commands.readAppBlock(
		env.workspace.root,
		env.block.identity,
		env.block.source()
	);
	if (read.problem != null) {
		return fail('invalid', `The block's YAML doesn't read: ${read.problem}`);
	}
	return ok(read.values ?? {});
}

/**
 * A block's id: its page and its anchor, `notes/plan.md#^code`, the address a link to the block has. An anchor is the
 * body spec's identity of one block in its page, kept as the block is edited or moved within it and never given to a
 * copy, so a duplicated block starts with nothing of the original's state.
 */
export function blockId(pagePath: string, anchor: string): string {
	return `${pagePath}#^${anchor}`;
}

/** The block's id, giving it an anchor the first time one is asked for */
async function blockIdOf(env: TFrameEnv): Promise<TResult> {
	if (env.block == null || env.instance.kind !== 'block' || env.pagePath == null) {
		return fail('unavailable', 'A view has no block id; key its state by context.page.id.');
	}
	if (env.instance.id != null) {
		return ok(env.instance.id);
	}
	if (env.block.anchored == null) {
		return fail('read_only', "This block has no id yet, and the page can't be changed here.");
	}
	return ok(blockId(env.pagePath, await env.block.anchored()));
}

async function setBlockData(env: TFrameEnv, data: unknown): Promise<TResult> {
	if (env.block == null) {
		return fail('unavailable', 'A view has no block data; keep its settings in kioku.storage.');
	}
	if (env.readOnly) {
		return fail('read_only', "This page can't be changed here.");
	}
	if (data == null || typeof data !== 'object' || Array.isArray(data)) {
		return fail('invalid', 'setData takes an object, such as { habit: "Workout" }.');
	}
	const own = { ...(data as Record<string, unknown>) };
	// Which databases a block is connected to is the person's to choose, never the app's
	delete own['database'];
	delete own['databases'];
	const { identity } = env.block;
	const source = env.block.source();
	const read = await commands.readAppBlock(env.workspace.root, identity, source);
	const next = await commands.withAppBlock(
		env.workspace.root,
		identity,
		source,
		read.databases,
		own
	);
	if (next !== source) {
		env.block.setSource(next);
	}
	return ok(null);
}

// MARK: - Rows

interface TQuery {
	database?: unknown;
	filter?: unknown;
	sort?: unknown;
	limit?: unknown;
	offset?: unknown;
}

/** The database key a call names, `database: 'tasks'`, `null` for the only one */
function keyOf(args: Record<string, unknown>): string | null {
	return typeof args['database'] === 'string' ? args['database'] : null;
}

/**
 * The connected database a call names by its key, the only one without it, when the app may `access` it, else why
 * not
 */
function connected(env: TFrameEnv, access: Access, key: string | null): TResult<TConnected> {
	const { databases, app } = env;
	if (key == null && databases.length > 1) {
		return fail(
			'invalid',
			`This connects to several databases; name one with database: ${databases.map((d) => `'${d.key}'`).join(' or ')}.`
		);
	}
	const database = key == null ? databases[0] : databases.find((entry) => entry.key === key);
	if (database == null) {
		return fail(
			'not_connected',
			key == null
				? 'No database is connected yet; the person connects one in the block.'
				: `No database "${key}" is connected here. It connects ${databases.map((d) => d.key).join(', ') || 'none'}.`
		);
	}
	if (!mayAccess(app, database.key, access)) {
		return fail(
			'not_allowed',
			`${app.name} doesn't declare "${access}" for the database "${database.key}". Add it to the permission's \`can\` in app.yaml.`
		);
	}
	if (!app.approval.databases.includes(database.folder)) {
		return fail('not_allowed', `The person hasn't allowed ${app.name} to use ${database.folder}.`);
	}
	return ok(database);
}

async function queryRows(env: TFrameEnv, query: TQuery): Promise<TResult> {
	const reached = connected(
		env,
		'read',
		typeof query.database === 'string' ? query.database : null
	);
	if (!reached.ok) {
		return reached;
	}
	const { folder } = reached.value;
	const schema = await commands.readDatabase(env.workspace.root, folder);
	const filters = readFilters(query.filter, schema);
	if (!filters.ok) {
		return filters;
	}
	const sorts = readSorts(query.sort, schema);
	if (!sorts.ok) {
		return sorts;
	}
	const limit = Math.min(
		MAX_ROWS,
		Math.max(1, Number(query.limit ?? DEFAULT_ROWS) || DEFAULT_ROWS)
	);
	const offset = Math.max(0, Number(query.offset ?? 0) || 0);
	// A view's own database takes its filters and sorts; another the view also connects to, none
	const isViews = env.viewQuery != null && reached.value.key === env.databases[0]?.key;
	const base: RowQuery = (isViews ? env.viewQuery?.() : null) ?? { folder, limit };
	const page = await commands.queryRows(env.workspace.root, {
		...base,
		folder,
		filters: [...(base.filters ?? []), ...filters.value],
		sorts: sorts.value.length > 0 ? sorts.value : (base.sorts ?? []),
		groupBy: null,
		subGroupBy: null,
		limit,
		offset,
		this: env.pagePath
	});
	return ok({
		rows: page.rows.map(shownRow),
		matching: page.matching,
		offset: page.offset
	});
}

/** One row of the connected database by its id, as it is now, whatever a view's filters keep */
async function getRow(env: TFrameEnv, id: string, key: string | null): Promise<TResult> {
	const reached = connected(env, 'read', key ?? databaseOfRow(env, id));
	if (!reached.ok) {
		return reached;
	}
	const { folder } = reached.value;
	if (!isRowOf(id, folder)) {
		return fail('not_found', `"${id}" isn't a row of ${folder}; use a row's id from rows.query.`);
	}
	const [row] = (await commands.queryRows(env.workspace.root, { folder, path: id, limit: 1 })).rows;
	return row != null ? ok(shownRow(row)) : fail('not_found', `No row "${id}" in ${folder}.`);
}

/**
 * A row as an app sees it: its page as its id, its values by property name, a date that isn't a range as its day,
 * `"2026-12-11"`, however its file writes it
 */
function shownRow(row: Row): { id: string; title: string; values: Record<string, unknown> } {
	const values = Object.fromEntries(
		Object.entries(row.properties).map(([name, value]) => [name, plainDate(value)])
	);
	return { id: row.path, title: row.title, values };
}

function plainDate(value: unknown): unknown {
	if (value instanceof Object && 'start' in value && typeof value.start === 'string') {
		const end = 'end' in value ? value.end : null;
		return end == null ? value.start : value;
	}
	return value;
}

const OPS = new Set([
	'is',
	'is_not',
	'contains',
	'does_not_contain',
	'starts_with',
	'ends_with',
	'above',
	'below',
	'on_or_after',
	'on_or_before',
	'is_empty',
	'is_not_empty',
	'in_group',
	'within',
	'between'
]);

/** The filter's list as Rust's query takes it, the views' own grammar: ops, and `any` and `all` of them */
function readFilters(given: unknown, schema: Database): TResult<FilterNode[]> {
	if (given == null) {
		return ok([]);
	}
	if (!Array.isArray(given)) {
		return fail(
			'invalid',
			'filter is a list, such as [{ property: "Done", op: "is", value: true }].'
		);
	}
	const filters: FilterNode[] = [];
	for (const item of given as Record<string, unknown>[]) {
		const group = 'any' in item ? 'any' : 'all' in item ? 'all' : null;
		if (group != null) {
			const inner = readFilters(item[group], schema);
			if (!inner.ok) {
				return inner;
			}
			filters.push(group === 'any' ? { any: inner.value } : { all: inner.value });
			continue;
		}
		const property = item['property'] == null ? null : String(item['property']);
		const op = String(item['op'] ?? '');
		if (!OPS.has(op)) {
			return fail('invalid', `"${op}" isn't a filter op; use one of ${[...OPS].join(', ')}.`);
		}
		const known = hasProperty(schema, property);
		if (!known.ok) {
			return known;
		}
		filters.push({ property, op: op as never, value: item['value'] });
	}
	return ok(filters);
}

function readSorts(given: unknown, schema: Database): TResult<Sort[]> {
	if (given == null) {
		return ok([]);
	}
	if (!Array.isArray(given)) {
		return fail(
			'invalid',
			'sort is a list, such as [{ property: "Date", direction: "descending" }].'
		);
	}
	const sorts: Sort[] = [];
	for (const item of given as Record<string, unknown>[]) {
		const property = item['property'] == null ? null : String(item['property']);
		const known = hasProperty(schema, property);
		if (!known.ok) {
			return known;
		}
		sorts.push({
			property,
			direction: item['direction'] === 'descending' ? 'descending' : 'ascending'
		});
	}
	return ok(sorts);
}

function hasProperty(schema: Database, name: string | null): TResult<null> {
	if (name == null || schema.properties.some((p) => p.name === name)) {
		return ok(null);
	}
	return fail(
		'invalid',
		`${schema.title} has no property "${name}". It has ${schema.properties.map((p) => p.name).join(', ')}.`
	);
}

/** Whether `id` is a row of the database at `folder`: a page right in its folder */
function isRowOf(id: string, folder: string): boolean {
	const rest = id.startsWith(`${folder}/`) ? id.slice(folder.length + 1) : null;
	return rest != null && !rest.includes('/') && /\.md$/i.test(rest);
}

async function updateRow(
	env: TFrameEnv,
	id: string,
	values: unknown,
	key: string | null
): Promise<TResult> {
	if (env.readOnly) {
		return fail('read_only', "This workspace can't be changed here.");
	}
	const reached = connected(env, 'update', key ?? databaseOfRow(env, id));
	if (!reached.ok) {
		return reached;
	}
	const { folder } = reached.value;
	if (!isRowOf(id, folder)) {
		return fail('not_found', `"${id}" isn't a row of ${folder}; use a row's id from rows.query.`);
	}
	const schema = await commands.readDatabase(env.workspace.root, folder);
	const set = valuesFor(schema, values);
	if (!set.ok) {
		return set;
	}
	await writeRows(env, reached.value, { kind: 'update', id, values: set.value });
	return ok(null);
}

async function createRow(
	env: TFrameEnv,
	values: unknown,
	title: unknown,
	key: string | null
): Promise<TResult> {
	if (env.readOnly) {
		return fail('read_only', "This workspace can't be changed here.");
	}
	const reached = connected(env, 'create', key);
	if (!reached.ok) {
		return reached;
	}
	const { folder } = reached.value;
	const schema = await commands.readDatabase(env.workspace.root, folder);
	const set = valuesFor(schema, values ?? {});
	if (!set.ok) {
		return set;
	}
	const wrote = await writeRows(env, reached.value, {
		kind: 'create',
		values: set.value,
		title: typeof title === 'string' ? title : null
	});
	return ok(await rowAt(env, folder, wrote.id, set.value));
}

/**
 * Sets the values of the row whose property `key` holds the value `values` gives it, or adds a row with them, as a
 * sync keeps one row per item, in one step of Rust's
 */
async function upsertRow(
	env: TFrameEnv,
	key: unknown,
	values: unknown,
	title: unknown,
	database: string | null
): Promise<TResult> {
	if (typeof key !== 'string' || key === '') {
		return fail(
			'invalid',
			"upsert names the property it finds a row by, such as { key: 'Link', values }."
		);
	}
	if (values == null || typeof values !== 'object' || !(key in values)) {
		return fail('invalid', `values must hold a value for "${key}", which finds the row.`);
	}
	if (env.readOnly) {
		return fail('read_only', "This workspace can't be changed here.");
	}
	const reached = connected(env, 'create', database);
	if (!reached.ok) {
		return reached;
	}
	if (!mayAccess(env.app, reached.value.key, 'update')) {
		return fail(
			'not_allowed',
			`${env.app.name} doesn't declare "update" for the database "${reached.value.key}". Add it to the permission's \`can\` in app.yaml.`
		);
	}
	const { folder } = reached.value;
	const schema = await commands.readDatabase(env.workspace.root, folder);
	const set = valuesFor(schema, values);
	if (!set.ok) {
		return set;
	}
	const wrote = await writeRows(env, reached.value, {
		kind: 'upsert',
		key,
		values: set.value,
		title: typeof title === 'string' ? title : null
	});
	return ok({ ...(await rowAt(env, folder, wrote.id, set.value)), created: wrote.created });
}

/**
 * A write to rows through Rust, credited to the app in Changes and History rather than the person's. A block's or
 * view's write is the person's click in the app, so it is a step of their ⌘Z, as a Notion embed's is: undoing an
 * update writes the values it replaced, again as the app's, and undoing a new row moves it to Trash. A job's runs in
 * the background, so it is none, and names its run, which keeps to the run's limits.
 */
async function writeRows(env: TFrameEnv, database: TConnected, write: RowWrite): Promise<RowWrote> {
	const send = (next: RowWrite): Promise<RowWrote> =>
		commands.appWrite(
			env.workspace.root,
			env.app.id,
			env.job?.run ?? null,
			{ key: database.key, folder: database.folder, from: env.label },
			next
		);
	if (env.job != null) {
		return send(write);
	}
	const before = write.kind === 'update' ? await valuesBefore(env, write.id, write.values) : null;
	const wrote = await send(write);
	const { workspace } = env;
	const places = workspace.places.of([wrote.id, database.folder, env.pagePath]);
	if (write.kind === 'update' && before != null) {
		workspace.history.record({
			undo: () => send({ kind: 'update', id: wrote.id, values: before }),
			redo: () => send(write),
			places
		});
	} else if (wrote.created) {
		let restore: (() => Promise<void>) | null = null;
		workspace.history.record({
			undo: async () => {
				restore = await workspace.pages.remove(wrote.id);
			},
			redo: async () => {
				await restore?.();
			},
			places
		});
	}
	return wrote;
}

/** The values the row `id` has now of the properties `values` sets, `null` for one it has none of */
async function valuesBefore(
	env: TFrameEnv,
	id: string,
	values: unknown
): Promise<Record<string, unknown> | null> {
	const folder = id.split('/').slice(0, -1).join('/');
	const [row] = (await commands.queryRows(env.workspace.root, { folder, path: id, limit: 1 })).rows;
	if (row == null) {
		return null;
	}
	const properties = row.properties as Record<string, unknown>;
	return Object.fromEntries(
		Object.keys(values as Record<string, unknown>).map((name) => [name, properties[name] ?? null])
	);
}

/** The row at `path` as an app sees it, or what was written while the index catches up */
async function rowAt(
	env: TFrameEnv,
	folder: string,
	path: string,
	values: Record<string, unknown>
): Promise<{ id: string; title: string; values: Record<string, unknown> }> {
	const [row] = (await commands.queryRows(env.workspace.root, { folder, path, limit: 1 })).rows;
	return row != null ? shownRow(row) : { id: path, title: '', values };
}

/**
 * Values by property name as Rust sets them: a date given as `"2026-12-11"` becomes `{ start, end }`; a property the
 * database doesn't have is refused, naming those it has
 */
function valuesFor(schema: Database, values: unknown): TResult<Record<string, unknown>> {
	if (values == null || typeof values !== 'object' || Array.isArray(values)) {
		return fail('invalid', 'Values are an object by property name, such as { Done: true }.');
	}
	const set: Record<string, unknown> = {};
	for (const [name, value] of Object.entries(values as Record<string, unknown>)) {
		const property = schema.properties.find((p) => p.name === name);
		if (property == null) {
			return fail(
				'invalid',
				`${schema.title} has no property "${name}". It has ${schema.properties.map((p) => p.name).join(', ')}.`
			);
		}
		set[name] =
			property.type === 'date' && typeof value === 'string' ? { start: value, end: null } : value;
	}
	return ok(set);
}

/** The key of the connected database a row's id is in, which a call on a row names without saying */
function databaseOfRow(env: TFrameEnv, id: string): string | null {
	return env.databases.find((entry) => isRowOf(id, entry.folder))?.key ?? null;
}

function openRow(env: TFrameEnv, id: string): TResult {
	if (env.job != null) {
		return fail('unavailable', 'A job runs without a window, so it opens nothing.');
	}
	const reached = connected(env, 'read', databaseOfRow(env, id));
	if (!reached.ok) {
		return reached;
	}
	if (!isRowOf(id, reached.value.folder)) {
		return fail('not_found', `"${id}" isn't a row of ${reached.value.folder}.`);
	}
	env.workspace.peekPage(id);
	return ok(null);
}

// MARK: - The web and storage

/** A request through Rust, which refuses an origin the app doesn't declare: that refusal is `not_allowed` */
async function fetchFor(env: TFrameEnv, args: Record<string, unknown>): Promise<TResult> {
	try {
		const response = await commands.appFetch(
			env.workspace.root,
			env.app.id,
			{
				url: String(args['url'] ?? ''),
				method: typeof args['method'] === 'string' ? args['method'] : null,
				headers: (args['headers'] as Record<string, string> | null) ?? null,
				body: typeof args['body'] === 'string' ? args['body'] : null
			},
			env.job?.run ?? null
		);
		return ok(response);
	} catch (error) {
		return fail(isErrorKind(error, 'invalid') ? 'not_allowed' : codeOf(error), messageOf(error));
	}
}

function storageOf(env: TFrameEnv): ReturnType<typeof STORAGE.at> {
	return STORAGE.at(`${env.workspace.root}:${env.app.id}`);
}

/** The most an app keeps on this device, so its storage never crowds out the window's own */
const STORAGE_LIMIT = 200_000;

function setStorage(env: TFrameEnv, key: string, value: unknown): TResult {
	const record = storageOf(env);
	const next = Object.fromEntries(Object.entries(record.read()).filter(([known]) => known !== key));
	if (value != null) {
		next[key] = value;
	}
	if (JSON.stringify(next).length > STORAGE_LIMIT) {
		return fail('invalid', `An app keeps at most ${STORAGE_LIMIT} characters on a device.`);
	}
	record.write(next);
	return ok(null);
}

/** Clears what an app kept on this device, when it is revoked */
export function clearStorage(root: string, appId: string): void {
	STORAGE.at(`${root}:${appId}`).remove();
}

// MARK: - Errors

function codeOf(error: unknown): TErrorCode {
	if (isErrorKind(error, 'notFound') || isErrorKind(error, 'deletedSinceRead')) {
		return 'not_found';
	}
	if (isErrorKind(error, 'io')) {
		return 'network';
	}
	return 'invalid';
}

function messageOf(error: unknown): string {
	if (error instanceof Error) {
		return error.message;
	}
	return typeof error === 'object' && error != null && 'message' in error
		? String((error as { message: unknown }).message)
		: String(error);
}
