import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

/**
 * Times one action on a copy of a big workspace through the real Rust commands, the way the window calls them, with
 * each step's time as Rust's debug build prints it (`common::timing`), see docs/testing.md.
 *
 * ```sh
 * node scripts/time-action.ts <workspace> <action> … [--rounds 2] [--port 1470] [--release] [--binary <kioku>]
 * ```
 *
 * `--release` runs the bridge built in the `bench-bridge` profile, the release build's optimizations with the laps,
 * as the benchmark does, rather than the debug build. `--binary` runs a `kioku` built before instead of building one,
 * such as a copy of the build before a change, to time the two against each other.
 *
 * The workspace is a git repository, given as the first argument or as `KIOKU_TIMING_WORKSPACE`. It is cloned into
 * a folder of its own under `.local/` first, so its own files and records are never touched, and the clone is
 * deleted at the end. Its git index is refreshed, as a version leaves the person's, so git's status goes by the files'
 * times rather than reading them again. Its first open builds Kioku's index, which every action but `start` does
 * before it is timed.
 */

type TCall = (command: string, args: Record<string, unknown>) => Promise<unknown>;

interface TRun {
	call: TCall;
	root: string;
	args: string[];
	rounds: number;
	/** Starts the bridge again, as a new launch of the app, on the clone with its index */
	relaunch: () => Promise<void>;
}

interface TAction {
	usage: string;
	run: (run: TRun) => Promise<void>;
}

interface TPage {
	path: string;
}

interface TDatabase {
	folder: string;
	properties: { name: string; type: string }[];
	reverse: { name: string; type: string }[];
	views: {
		name: string;
		type?: string;
		sorts?: { property: string | null; descending: boolean }[];
	}[];
}

interface TBlockView {
	database: string | null;
	limit?: number | null;
}

interface TRowQuery {
	groupBy: unknown;
	limit: number;
	offset: number;
	sorts: { property: string | null; descending: boolean }[];
}

interface TRowPage {
	matching: number;
	groups: { count: number }[] | null;
}

// The day the window passes as its own
const TODAY = '2026-12-05';
// The rows a table fetches at first, and the most a board's column shows before it scrolls
const TABLE_ROWS = 100;
const BOARD_ROWS = 50;

const ACTIONS: Record<string, TAction> = {
	'start': {
		usage:
			'start: launching into the workspace, its first open building the index, then a launch with it',
		run: async ({ call, root, relaunch }) => {
			console.log('First open, building the index:');
			await launch(call, root);
			console.log('\nA launch with the index:');
			await relaunch();
			await launch(call, root);
		}
	},
	'open': {
		usage: 'open <page>: opening a page in a tab, with its view blocks',
		run: async ({ call, root, args: [page], rounds }) => {
			const file = need(page, 'open needs a page');
			for (let round = 1; round <= rounds; round++) {
				await openPage(call, root, file);
			}
		}
	},
	'database': {
		usage: "database <folder> [view]: a database's view, a table's first rows or a board's columns",
		run: async ({ call, root, args: [folder, view], rounds }) => {
			const database = need(folder, 'database needs a folder');
			for (let round = 1; round <= rounds; round++) {
				const read = (await call('read_database', { rootPath: root, database })) as TDatabase;
				await call('database_templates', { rootPath: root, database });
				const shown = read.views.find((v) => v.name === view) ?? read.views[0];
				const query = await viewQuery(call, read, { kind: 'shown', view: shown });
				await viewRows(call, root, query);
			}
		}
	},
	'scroll': {
		usage: "scroll <folder>: a table scrolled through its first view's rows, window after window",
		run: async ({ call, root, args: [folder] }) => {
			const database = need(folder, 'scroll needs a folder');
			const read = (await call('read_database', { rootPath: root, database })) as TDatabase;
			const query = await viewQuery(call, read, {
				kind: 'saved',
				name: read.views[0]?.name ?? null
			});
			for (let offset = 0; offset < 600; offset += TABLE_ROWS) {
				await call('query_rows', {
					rootPath: root,
					query: { ...query, offset, limit: TABLE_ROWS }
				});
			}
		}
	},
	'sort': {
		usage: "sort <folder>: the first view's first sort flipped, then back, as its menu does",
		run: async ({ call, root, args: [folder], rounds }) => {
			const database = need(folder, 'sort needs a folder');
			const read = (await call('read_database', { rootPath: root, database })) as TDatabase;
			const view = read.views[0];
			if (view == null) {
				throw new Error(`${database} has no view`);
			}
			const sorts = view.sorts?.length ? view.sorts : [{ property: null, descending: false }];
			for (let round = 1; round <= rounds * 2; round++) {
				// Flipped in odd rounds, back as it was in even ones
				const flipped = sorts.map((s, i) =>
					i === 0 && round % 2 === 1 ? { ...s, descending: !s.descending } : s
				);
				const query = await viewQuery(call, read, {
					kind: 'shown',
					view: { ...view, sorts: flipped }
				});
				await call('query_rows', {
					rootPath: root,
					query: { ...query, offset: 0, limit: TABLE_ROWS }
				});
				await call('edit_database', {
					rootPath: root,
					database,
					edit: { kind: 'setView', name: view.name, patch: { sorts: flipped } }
				});
				await windowReads(call, root, 'names');
			}
		}
	},
	'filter': {
		usage:
			'filter <folder> <property> [op value]: a filter on the first view, Is not empty or the one given, such as on_or_after today, added as typed, then taken off',
		run: async ({ call, root, args: [folder, property, op, value], rounds }) => {
			const database = need(folder, 'filter needs a folder');
			const read = (await call('read_database', { rootPath: root, database })) as TDatabase;
			const view = read.views[0];
			if (view == null) {
				throw new Error(`${database} has no view`);
			}
			for (let round = 1; round <= rounds; round++) {
				for (const filters of [
					[{ property: property ?? null, op: op ?? 'is_not_empty', value: value ?? null }],
					[]
				]) {
					const query = await viewQuery(call, read, { kind: 'shown', view: { ...view, filters } });
					await call('query_rows', {
						rootPath: root,
						query: { ...query, offset: 0, limit: TABLE_ROWS }
					});
				}
			}
		}
	},
	'type': {
		usage:
			'type <page>: typing saved in a page, then its undo, each with what the window reads after a save',
		run: async ({ call, root, args: [page], rounds }) => {
			const file = need(page, 'type needs a page');
			let text = (await call('read_text', { rootPath: root, path: file })) as string;
			for (let round = 1; round <= rounds; round++) {
				const typed = `${text.trimEnd()}\n\nTyped ${String(round)}\n`;
				console.log('Typing:');
				await saved(call, root, file, typed, text);
				console.log('Undo:');
				await saved(call, root, file, text, typed);
				text = (await call('read_text', { rootPath: root, path: file })) as string;
			}
		}
	},
	'search': {
		usage:
			"search <text>: ⌘K's text search, each key's prefix of the text, as @ and [[ ask the same index",
		run: async ({ call, root, args }) => {
			const text = need(args.join(' ') || undefined, 'search needs text');
			for (let end = 1; end <= text.length; end++) {
				await call('search', { rootPath: root, text: text.slice(0, end), limit: 20 });
			}
		}
	},
	'new-page': {
		usage: 'new-page: ⌘N, a page at the top level, then its delete',
		run: async ({ call, root, rounds }) => {
			for (let round = 1; round <= rounds; round++) {
				const made = (await call('create_page', {
					rootPath: root,
					folder: '',
					title: '',
					text: '',
					lastAmong: null,
					links: null
				})) as TPage;
				await windowReads(call, root, 'taken');
				await openPage(call, root, made.path);
				await call('remove_path', { rootPath: root, path: made.path });
				await windowReads(call, root, 'taken');
			}
		}
	},
	'inline-database': {
		usage:
			"inline-database <page>: Database - Inline typed in a page, its typing saved first, the block's YAML and what the block reads to show, then its delete",
		run: async ({ call, root, args: [page], rounds }) => {
			const file = need(page, 'inline-database needs a page');
			const folder = file.replace(/\.md$/, '');
			for (let round = 1; round <= rounds; round++) {
				const text = (await call('read_text', { rootPath: root, path: file })) as string;
				// The / typed and taken out again, which the parent's typing saves before Rust writes its order
				await call('save_page', {
					rootPath: root,
					path: file,
					content: `${text.trimEnd()}\n\nTyped ${String(round)}\n`,
					base: text
				});
				const made = (await call('create_database', {
					rootPath: root,
					folder,
					title: '',
					lastAmong: null
				})) as TPage;
				const source = (await call('with_view_block', {
					rootPath: root,
					source: '',
					edit: { kind: 'setDatabase', database: made.path }
				})) as string;
				await call('read_view_block', { rootPath: root, source });
				await call('find_databases', { rootPath: root, names: [made.path] });
				const read = (await call('read_database', {
					rootPath: root,
					database: made.path
				})) as TDatabase;
				const query = await viewQuery(call, read, { kind: 'shown', view: read.views[0] }, file);
				await call('query_rows', { rootPath: root, query: { ...query, offset: 0, limit: 10 } });
				await call('remove_path', { rootPath: root, path: made.path });
				await windowReads(call, root, 'taken');
			}
		}
	},
	'new-row': {
		usage:
			"new-row <folder>: New in a database's first view, from its default template, while the view queries its rows again, then its delete",
		run: async ({ call, root, args: [folder], rounds }) => {
			const database = need(folder, 'new-row needs a folder');
			const read = (await call('read_database', { rootPath: root, database })) as TDatabase;
			const query = await viewQuery(call, read, {
				kind: 'saved',
				name: read.views[0]?.name ?? null
			});
			for (let round = 1; round <= rounds; round++) {
				await call('new_row_values', {
					rootPath: root,
					place: { database, filters: [], today: TODAY }
				});
				// As in the window, where the last write's change has the view query its rows again meanwhile
				const requery = call('query_rows', {
					rootPath: root,
					query: { ...query, offset: 0, limit: TABLE_ROWS }
				});
				const made = (await call('create_from_template', {
					rootPath: root,
					args: { database, alwaysNew: true, at: TODAY }
				})) as TPage;
				await requery;
				await windowReads(call, root, 'taken');
				await openPage(call, root, made.path);
				await call('remove_path', { rootPath: root, path: made.path });
				await windowReads(call, root, 'taken');
			}
		}
	},
	'rename': {
		usage: 'rename <page> <title>: a new title for a page, which its links follow, then its undo',
		run: async ({ call, root, args: [page, ...title], rounds }) => {
			const file = need(page, 'rename needs a page');
			const titles = (await call('page_titles', { rootPath: root, today: TODAY })) as {
				shown: Record<string, string>;
				written: Record<string, string>;
			};
			const was = titles.written[file] ?? titles.shown[file] ?? '';
			const renamed = need(title.join(' ') || undefined, 'rename needs a title');
			let at = file;
			for (let round = 1; round <= rounds; round++) {
				for (const next of [{ text: renamed }, { written: was }]) {
					const moved = (await call('retitle_page', {
						rootPath: root,
						path: at,
						title: next
					})) as TPage;
					at = moved.path;
					await windowReads(call, root, 'moved');
				}
			}
		}
	},
	'delete': {
		usage:
			'delete <page>: a page moved to Trash, then its undo, then moved to Trash and restored from Trash',
		run: async ({ call, root, args: [page], rounds }) => {
			const file = need(page, 'delete needs a page');
			for (let round = 1; round <= rounds; round++) {
				console.log('Delete, then Undo:');
				const removed = (await call('remove_path', { rootPath: root, path: file })) as {
					files: string[];
				};
				await windowReads(call, root, 'taken');
				await call('bring_back', { rootPath: root, paths: removed.files });
				await windowReads(call, root, 'taken');
				console.log('Delete, then restore from Trash:');
				await call('remove_path', { rootPath: root, path: file });
				await windowReads(call, root, 'taken');
				const items = (await call('trash_items', { rootPath: root })) as {
					path: string;
					version: string | null;
				}[];
				const item = items.find((i) => i.path === file);
				await call('restore_from_trash', {
					rootPath: root,
					path: file,
					version: item?.version ?? null
				});
				await windowReads(call, root, 'taken');
			}
		}
	},
	'version': {
		usage: 'version <page>: Changes with a typed page, its review, and a version made of it',
		run: async ({ call, root, args: [page], rounds }) => {
			const file = need(page, 'version needs a page');
			for (let round = 1; round <= rounds; round++) {
				const text = (await call('read_text', { rootPath: root, path: file })) as string;
				await call('save_page', {
					rootPath: root,
					path: file,
					content: `${text}\nVersioned ${String(round)}\n`,
					base: text
				});
				await call('changes', { rootPath: root });
				await call('change_parts', { rootPath: root, path: file });
				await call('version_message', { rootPath: root });
				await call('make_version', { rootPath: root, name: null });
				await call('changes', { rootPath: root });
				await call('versions', { rootPath: root, path: null, before: null, limit: 50 });
			}
		}
	},
	'history': {
		usage:
			"history <page>: the page's History in its panel, then each of its first versions opened in place, and its header's last edit",
		run: async ({ call, root, args: [page], rounds }) => {
			const file = need(page, 'history needs a page');
			for (let round = 1; round <= rounds; round++) {
				await call('last_edit', { rootPath: root, path: file });
				const listed = (await call('versions', {
					rootPath: root,
					path: file,
					before: null,
					limit: 50
				})) as { id: string }[];
				for (const { id } of listed.slice(0, 2)) {
					const version = (await call('version', { rootPath: root, id, path: file })) as {
						files: { path: string; from: string | null }[];
					} | null;
					const shown = version?.files[0];
					if (shown == null) {
						continue;
					}
					await Promise.all([
						call('read_blob', { rootPath: root, spec: `${id}:${shown.path}` }),
						call('read_blob', { rootPath: root, spec: `${id}^:${shown.from ?? shown.path}` }),
						call('read_text', { rootPath: root, path: file })
					]);
				}
			}
		}
	},
	'home': {
		usage: "home <page> …: Home's card of the workspace with the pages visited, and Recent",
		run: async ({ call, root, args, rounds }) => {
			for (let round = 1; round <= rounds; round++) {
				await call('workspace_glimpse', { folder: root, pages: args, today: TODAY });
			}
		}
	},
	'move': {
		usage:
			'move <page> <folder>: Move to of a page into a folder, an empty one for the top level, then back',
		run: async ({ call, root, args: [page, folder], rounds }) => {
			if (page == null || folder == null) {
				throw new Error('move needs a page and a folder');
			}
			for (let round = 1; round <= rounds; round++) {
				const moved = (await call('move_path', { rootPath: root, path: page, folder })) as TPage;
				await windowReads(call, root, 'moved');
				await call('rename_path', { rootPath: root, from: moved.path, to: page });
				await windowReads(call, root, 'moved');
			}
		}
	}
};

function need(value: string | undefined, message: string): string {
	if (value == null) {
		throw new Error(message);
	}
	return value;
}

// What the window reads at launch: the workspace, the repeats due, the file tree, then what the shell shows
async function launch(call: TCall, root: string): Promise<void> {
	await call('open_workspace', { path: root, start: null });
	await call('run_repeats', { rootPath: root, now: `${TODAY}T09:00` });
	await treeReads(call, root);
	await Promise.all([
		call('read_databases', { rootPath: root }),
		call('changes', { rootPath: root }),
		call('sync_status', { rootPath: root })
	]);
}

/**
 * What the window reads after a write, then the change list: nothing more of the tree after a write whose answer says
 * how the list changed (`taken`), the titles, icons and settings after a move or rename (`moved`) and after a write of
 * what is in files (`names`), and the whole list after a write that doesn't say (`list`), see `WriteGateway.refresh`
 */
async function windowReads(
	call: TCall,
	root: string,
	answered: 'taken' | 'moved' | 'names' | 'list'
): Promise<void> {
	if (answered === 'list') {
		await treeReads(call, root);
	} else if (answered !== 'taken') {
		await nameReads(call, root);
	}
	await call('changes', { rootPath: root });
}

async function nameReads(call: TCall, root: string): Promise<void> {
	await Promise.all([
		call('page_icons', { rootPath: root }),
		call('page_titles', { rootPath: root, today: TODAY }),
		call('read_settings', { rootPath: root })
	]);
}

async function treeReads(call: TCall, root: string): Promise<void> {
	await Promise.all([
		call('file_entries', { rootPath: root }),
		call('page_icons', { rootPath: root }),
		call('page_titles', { rootPath: root, today: TODAY }),
		call('read_settings', { rootPath: root })
	]);
}

// A typing save as the window makes it, and what it reads after one
async function saved(
	call: TCall,
	root: string,
	file: string,
	content: string,
	base: string
): Promise<void> {
	await call('save_page', { rootPath: root, path: file, content, base });
	await Promise.all([
		call('changes', { rootPath: root }),
		call('version_message', { rootPath: root }),
		call('last_edit', { rootPath: root, path: file })
	]);
}

// A page opened in a tab: its file split and parsed, who edited it last, and each view block's first rows
async function openPage(call: TCall, root: string, file: string): Promise<void> {
	const [text] = (await Promise.all([
		call('read_text', { rootPath: root, path: file }),
		call('last_edit', { rootPath: root, path: file })
	])) as [string, unknown];
	await call('read_page_file', { text });
	await call('parse_page', { text });
	const sources = [...text.matchAll(/^```kioku.view\S*\n([\s\S]*?)^```/gm)].map((m) => m[1] ?? '');
	if (sources.length === 0) {
		return;
	}
	// A block with tabs shows its first
	const blocks = (
		(await call('read_view_blocks', { sources })) as {
			view: TBlockView;
			tabs?: { view: TBlockView }[] | null;
		}[]
	).map((block) => block.tabs?.[0]?.view ?? block.view);
	const names = blocks.map((view) => view.database ?? '');
	const folders = (await call('find_databases', { rootPath: root, names })) as (string | null)[];
	for (const [i, folder] of folders.entries()) {
		if (folder == null) {
			continue;
		}
		const read = (await call('read_database', { rootPath: root, database: folder })) as TDatabase;
		const query = await viewQuery(call, read, { kind: 'block', block: blocks[i] }, file);
		await call('query_rows', {
			rootPath: root,
			query: { ...query, offset: 0, limit: blocks[i]?.limit ?? 10 }
		});
	}
}

// The rows' query of a view, as `view_queries` answers the window
async function viewQuery(
	call: TCall,
	read: TDatabase,
	source: unknown,
	page: string | null = null
): Promise<TRowQuery> {
	const database = { properties: read.properties, reverse: read.reverse, views: read.views };
	const [answer] = (await call('view_queries', {
		requests: [{ folder: read.folder, database, source, this: page, today: TODAY, search: null }]
	})) as { query: TRowQuery }[];
	if (answer == null) {
		throw new Error('view_queries answered nothing');
	}
	return answer.query;
}

// A view's first rows: a table's first window, or a board's counts, then each column's first cards at once
async function viewRows(call: TCall, root: string, query: TRowQuery): Promise<void> {
	if (query.groupBy == null) {
		await call('query_rows', { rootPath: root, query: { ...query, offset: 0, limit: TABLE_ROWS } });
		return;
	}
	const counted = (await call('query_rows', {
		rootPath: root,
		query: { ...query, offset: 0, limit: 0 }
	})) as TRowPage;
	let offset = 0;
	const columns = (counted.groups ?? []).map((group) => {
		const at = offset;
		offset += group.count;
		return { offset: at, limit: Math.min(group.count, BOARD_ROWS) };
	});
	await call('query_rows_many', {
		rootPath: root,
		queries: columns.map((window) => ({ ...query, ...window }))
	});
}

const APP = path.join(import.meta.dirname, '..');
const options = parseOptions(process.argv.slice(2));
const first = options.positional[0];
const isSourceGiven = first != null && !Object.hasOwn(ACTIONS, first);
// eslint-disable-next-line turbo/no-undeclared-env-vars -- a developer's own path, never a build input
const source = isSourceGiven ? first : process.env['KIOKU_TIMING_WORKSPACE'];
const [name, ...actionArgs] = options.positional.slice(isSourceGiven ? 1 : 0);
const action = name == null ? undefined : ACTIONS[name];
if (source == null || action == null) {
	console.error(
		`Usage: node scripts/time-action.ts <workspace> <action> …, or KIOKU_TIMING_WORKSPACE=<workspace>\n${Object.values(
			ACTIONS
		)
			.map((a) => `  ${a.usage}`)
			.join('\n')}`
	);
	process.exit(2);
}

mkdirSync(path.join(APP, '.local'), { recursive: true });
const scratch = mkdtempSync(path.join(APP, '.local', 'timing-'));
const copy = path.join(scratch, 'workspace');
const stateDir = mkdtempSync(path.join(tmpdir(), 'kioku-timing-state-'));
let bridge: ReturnType<typeof spawn> | null = null;
const steps: string[] = [];
try {
	run('git', ['clone', '--local', '--quiet', path.resolve(source), copy]);
	// Git's index as a version leaves it, with every file's time, so status doesn't read again on every call the
	// files the clone wrote in the same second as its index
	run('git', ['-C', copy, 'update-index', '-q', '--refresh']);
	if (options.binary == null) {
		run('cargo', [
			'build',
			'--quiet',
			'--manifest-path',
			'src-tauri/Cargo.toml',
			...(options.isRelease ? ['--profile', 'bench-bridge'] : [])
		]);
	}
	const call = bridgeCall(options.port, steps);
	bridge = await startBridge();
	if (name !== 'start') {
		await call('open_workspace', { path: copy, start: null });
		// The index's first build, which every action after it would otherwise wait for
		await call('file_entries', { rootPath: copy });
	}
	console.log('\nThe action:');
	await action.run({
		call,
		root: copy,
		args: actionArgs,
		rounds: options.rounds,
		relaunch: async () => {
			bridge?.kill();
			await new Promise((resolve) => bridge?.once('exit', resolve));
			bridge = await startBridge();
		}
	});
} finally {
	bridge?.kill();
	// A version may have started git's gc in the copy, in a process of its own that still writes there
	const deadline = Date.now() + 120_000;
	while (existsSync(path.join(copy, '.git', 'gc.pid')) && Date.now() < deadline) {
		await new Promise((resolve) => setTimeout(resolve, 200));
	}
	rmSync(scratch, { recursive: true, force: true, maxRetries: 5 });
	rmSync(stateDir, { recursive: true, force: true });
}

// Starts the debug build's bridge with the steps' times on, and waits until it answers
async function startBridge(): Promise<ReturnType<typeof spawn>> {
	const bridge = spawn(
		options.binary ??
			path.join(APP, 'target', options.isRelease ? 'bench-bridge' : 'debug', 'kioku'),
		['serve', '--port', String(options.port)],
		{
			cwd: APP,
			env: { ...process.env, KIOKU_TRACE_TIMING: '1', KIOKU_STATE_DIR: stateDir },
			stdio: ['ignore', 'ignore', 'pipe']
		}
	);
	// The output arrives in chunks that may end inside a line
	let partial = '';
	bridge.stderr?.setEncoding('utf8').on('data', (chunk: string) => {
		const lines = (partial + chunk).split('\n');
		partial = lines.pop() ?? '';
		steps.push(...lines.filter((line) => line.startsWith('[timing] ')));
	});
	await waitForBridge(options.port);
	return bridge;
}

// Calls a command through the bridge and prints its time, with the steps Rust timed meanwhile
function bridgeCall(port: number, steps: string[]): TCall {
	return async (command, args) => {
		const started = performance.now();
		const response = await fetch(`http://127.0.0.1:${port}/invoke/${command}`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(args)
		});
		const body: unknown = await response.json();
		const ms = performance.now() - started;
		if (!response.ok) {
			throw new Error(`${command} failed: ${JSON.stringify(body)}`);
		}
		// Rust prints a step's time before it answers, and the pipe brings it a moment later
		await new Promise((resolve) => setTimeout(resolve, 20));
		console.log(`${command.padEnd(32)} ${ms.toFixed(0).padStart(7)} ms`);
		for (const step of steps.splice(0)) {
			console.log(`  ${step.slice('[timing] '.length)}`);
		}
		return body;
	};
}

async function waitForBridge(port: number): Promise<void> {
	for (let tries = 0; tries < 100; tries++) {
		try {
			await fetch(`http://127.0.0.1:${port}/`);
			return;
		} catch {
			await new Promise((resolve) => setTimeout(resolve, 100));
		}
	}
	throw new Error(`The bridge didn't start on port ${port}`);
}

function run(command: string, args: string[]): void {
	const result = spawnSync(command, args, { cwd: APP, stdio: 'inherit' });
	if (result.status !== 0) {
		throw new Error(`${command} ${args.join(' ')} failed`);
	}
}

function parseOptions(args: string[]): {
	positional: string[];
	rounds: number;
	port: number;
	isRelease: boolean;
	binary: string | null;
} {
	const positional: string[] = [];
	let rounds = 2;
	let port = 1470;
	let isRelease = false;
	let binary: string | null = null;
	for (let i = 0; i < args.length; i++) {
		const arg = args[i] ?? '';
		if (arg === '--rounds') {
			rounds = Number(args[++i]);
		} else if (arg === '--port') {
			port = Number(args[++i]);
		} else if (arg === '--release') {
			isRelease = true;
		} else if (arg === '--binary') {
			binary = path.resolve(args[++i] ?? '');
		} else {
			positional.push(arg);
		}
	}
	return { positional, rounds, port, isRelease, binary };
}
