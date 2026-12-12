/**
 * The API of a Kioku app's page, version 1: the global `kioku` that Kioku's runtime defines before the page's own
 * scripts run. Copy this file into the app's folder, or reference it with `/// <reference path="kioku-app.d.ts" />`,
 * so an editor and TypeScript check calls without a build step.
 *
 * Every call answers a `KResult`, never a throw, and gives up with `timeout` after 10 seconds.
 */

/** The runtime, ready to call at once; calls made before Kioku connects wait for it */
declare const kioku: Kioku;

/**
 * A job: the default export of its entry module, which Kioku calls with `kioku` in a hidden page while Kioku is open.
 * It has the same API but `block` and `open`, under the run's limits: 30 seconds, 50 requests and 1,000 rows written.
 * Return a line, such as "Added 3 items", which the app's page shows as the last run's result; a throw fails the run.
 *
 * ```js
 * /** @type {KJob} *\/
 * export default async function (kioku) { … }
 * ```
 */
type KJob = (kioku: Kioku) => Promise<string | void> | string | void;

interface Kioku {
	/** The API's version, 1 */
	readonly api: 1;
	/** Resolves with the context once Kioku has connected to the page */
	ready(): Promise<KContext>;
	/** The context, `null` until `ready` resolves */
	readonly context: KContext | null;
	/** The context changed, such as the theme or the connected database; returns a function that stops listening */
	on(event: 'context', listener: (context: KContext) => void): () => void;
	/**
	 * Something the page shows changed elsewhere: the block's data (`data`), or rows of the connected database (`rows`),
	 * such as an agent's edit or the person's typing; read again what you show
	 */
	on(event: 'changed', listener: (what: { data?: boolean; rows?: boolean }) => void): () => void;

	/**
	 * The block's, view's or job's settings, as its manifest's `settings:` declares them, by key, each default filled in.
	 * A required one is always there: Kioku shows Set up in the block's place, or holds the job, until the person sets it.
	 */
	settings(): Promise<KResult<KData>>;

	/**
	 * The block's own data: the YAML mapping in its fence, its settings' values among it, with each default filled in,
	 * and without `database` or `databases`, which only the person sets
	 */
	readonly block: {
		data(): Promise<KResult<KData>>;
		/** Replaces the block's data, written into the page as one Undo step. Not in a view. */
		setData(data: KData): Promise<KResult<null>>;
		/**
		 * This one block's id, `context.instance.id`, giving the block one the first time it is asked for: Kioku writes an
		 * anchor on its fence, ` ```acme.timer.clock@1 ^code `. Ask only once the block keeps something of its own, such
		 * as when a timer starts, and key `storage` by it. A copy of the block gets an id of its own. Not in a view.
		 */
		id(): Promise<KResult<string>>;
	};

	/**
	 * Rows of a connected database; needs a `database` permission with `read`, `update` or `create`. A block of several
	 * databases names the one it means by its key in app.yaml, `{ database: 'tasks' }`; with one, it may leave it out,
	 * and `get` and `update` find a row's database by its id.
	 */
	readonly rows: {
		/**
		 * Rows by their properties' real names, as the database calls them. In a view, the view's filters and sorts apply
		 * first: `filter` adds to them and `sort` replaces them.
		 */
		query(query?: KQuery): Promise<KResult<KRows>>;
		/** One row by its id as it is now, such as to add to a value it holds, whatever a view's filters keep */
		get(id: string, options?: { database?: string }): Promise<KResult<KRow>>;
		/**
		 * Sets values of a row, by property name; `null` empties one. A date takes `"2026-12-11"`. Every write of an app
		 * waits in Changes under the app's name, where the person reviews and discards it, as an agent's edit does.
		 */
		update(
			id: string,
			values: Record<string, unknown>,
			options?: { database?: string }
		): Promise<KResult<null>>;
		/** Makes a row with these values, titled `title` or untitled */
		create(
			values: Record<string, unknown>,
			options?: { title?: string; database?: string }
		): Promise<KResult<KRow>>;
		/**
		 * Sets the values of the row whose property `key` holds the value `values` gives it, or makes one, so a sync keeps
		 * one row per item: `{ key: 'Link', values: { Link: url, Read: false }, title }`. Needs `update` and `create`.
		 */
		upsert(change: {
			key: string;
			values: Record<string, unknown>;
			title?: string;
			database?: string;
		}): Promise<KResult<KRow & { created: boolean }>>;
	};

	/** Opens a row or page in the side peek, by its `id`. Not in a job. */
	open(id: string): Promise<KResult<null>>;

	/**
	 * A request to the web through Kioku, only to an origin the app declares as a `network` permission. A page has no
	 * `fetch` of its own: its policy refuses every connection. Name a secret the manifest declares as
	 * `{{secret.NAME}}` in a header or the query, `Authorization: 'Bearer {{secret.GITHUB_TOKEN}}'`, and Kioku puts its
	 * value in on the way out, only for the secret's own origin; the page never sees it. Without the value, it fails
	 * and says so.
	 */
	fetch(url: string, init?: KRequestInit): Promise<KResult<KResponse>>;

	/**
	 * Values kept for this app on this device only, never in the workspace, such as a running timer. Every block and view
	 * of the app shares them, so key one block's own by `kioku.block.id()`, and a view's by `context.page.id`.
	 */
	readonly storage: {
		get<T = unknown>(key: string): Promise<KResult<T | null>>;
		set(key: string, value: unknown): Promise<KResult<null>>;
		remove(key: string): Promise<KResult<null>>;
	};
}

type KResult<T> = { ok: true; value: T } | { ok: false; code: KErrorCode; message: string };

type KErrorCode =
	/** The app has no permission for this, or the person hasn't allowed it */
	| 'not_allowed'
	/** No database is connected yet */
	| 'not_connected'
	/** No row or page with that id */
	| 'not_found'
	/** The call doesn't fit, such as a property the database doesn't have; the message says which */
	| 'invalid'
	/** The page is read-only here, such as in a review */
	| 'read_only'
	/** The call isn't available where the app shows, such as `block` in a view */
	| 'unavailable'
	/** A request failed on its way */
	| 'network'
	/** Kioku didn't answer in time */
	| 'timeout';

type KData = { [key: string]: unknown };

interface KContext {
	api: 1;
	app: { id: string; name: string; version: string };
	/** Where this page shows: a block on a page, or a view of a database */
	instance:
		/**
		 * `identity` is the block's kind as its fence names it, such as `acme.reading-log.bars@1`, the same for every such
		 * block. `id` names this one block, its page and anchor, `notes/plan.md#^code`, `null` until `block.id()` gives it
		 * one; it stays as the block is edited or moved within its page.
		 */
		| { kind: 'block'; name: string; identity: string; id: string | null }
		| { kind: 'view'; name: string; view: string }
		/** A job's run, and what ran it: `schedule`, `change`, `manual` or `agent` */
		| { kind: 'job'; name: string; trigger: 'schedule' | 'change' | 'manual' | 'agent' };
	/** The page holding the block, or the database's page for a view */
	page: { id: string; title: string } | null;
	/** The connected database, the first of a block's several, `null` until the person connects one */
	database: KDatabase | null;
	/** Every connected database, by its key in app.yaml's `databases:` */
	databases: Record<string, KDatabase>;
	theme: 'light' | 'dark';
	/** Whether writes are refused here */
	readOnly: boolean;
	/** Today in the person's time zone, `YYYY-MM-DD` */
	today: string;
}

interface KDatabase {
	id: string;
	name: string;
	properties: KProperty[];
}

interface KProperty {
	name: string;
	/** Kioku's property type, such as `text`, `number`, `select`, `status`, `date`, `checkbox`, `relation` */
	type: string;
	/** A select's or status's options, in order */
	options?: string[];
	/** A status's options by their group: not started, in progress or complete, such as `{ Done: 'done' }` */
	groups?: Record<string, 'todo' | 'doing' | 'done'>;
}

interface KRow {
	/** The row's page, which `update` and `open` take */
	id: string;
	title: string;
	/** By property name: a date as `"2026-12-11"` (or `{ start, end }` for a range), a checkbox as a boolean */
	values: Record<string, unknown>;
}

interface KRows {
	rows: KRow[];
	/** Rows matching, of which `rows` holds `limit` from `offset` on */
	matching: number;
	offset: number;
}

interface KQuery {
	/** The database's key in app.yaml, for a block of several databases */
	database?: string;
	filter?: KFilter[];
	sort?: KSort[];
	/** At most this many rows, 100 without it, 1,000 at most; page with `offset` */
	limit?: number;
	offset?: number;
}

/** A filter as a view's: one property's, or `any` or `all` of a list of them */
type KFilter = KPropertyFilter | { any: KFilter[] } | { all: KFilter[] };

interface KPropertyFilter {
	/** A property's name, `null` for the title */
	property: string | null;
	/**
	 * `in_group` takes a status group, `todo`, `doing` or `done`; `within` a span from today, such as `today`,
	 * `this_week`, `past_7_days` or `next_30_days`; `between` two days, `{ start: '2026-12-01', end: '2026-12-31' }`
	 */
	op:
		| 'is'
		| 'is_not'
		| 'contains'
		| 'does_not_contain'
		| 'starts_with'
		| 'ends_with'
		| 'above'
		| 'below'
		| 'on_or_after'
		| 'on_or_before'
		| 'is_empty'
		| 'is_not_empty'
		| 'in_group'
		| 'within'
		| 'between';
	value?: unknown;
}

interface KSort {
	property: string | null;
	direction?: 'ascending' | 'descending';
}

interface KRequestInit {
	method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
	headers?: Record<string, string>;
	body?: string;
}

interface KResponse {
	status: number;
	/** By lowercase name */
	headers: Record<string, string>;
	text: string;
	/** The body read as JSON; throws when it isn't */
	json<T = unknown>(): T;
}
