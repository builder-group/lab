// @vitest-environment happy-dom
import fs from 'node:fs';
import path from 'node:path';
import type { Node } from 'prosemirror-model';
import type { EditorView } from 'prosemirror-view';
import { describe, expect, it } from 'vitest';
import { BUILT_IN_BLOCKS } from '../blocks';
import { KernelEditorCx } from '../KernelEditorCx';
import { sliceBytes } from '../model/bytes';
import { readDocument } from '../model/read';
import { blockAttrs } from '../model/schema';
import { outdent, shiftRange, turnInto, type TBlock } from '../ops/blocks';
import { BlockRegistry } from '../spec/registry';
import { crateHost } from './crate-host';

/*
 * The editor's dry run over a folder of real pages: each page opens through the editor's mapping and is saved by its
 * real save path, with the crate answering over the same calls as in the app. Per page:
 *
 * - saved untouched, it must come back byte for byte
 * - one character added at the deepest line must change that line only
 * - a top-level block moved down, and a list moved out of its item, must pass the write guard and read back as moved
 * - a to-do checked, a paragraph turned into a heading and a bullet into a to-do must change that block's lines only
 *
 * Every save after the first starts from the text the one before wrote, as in a session of edits, and each must read
 * back as the editor's document, with every block's span where a new reading puts it. Prints counts, failures by cause
 * with example pages, and timings. The pages stay outside the repository, so it runs only with KIOKU_PAGES, after
 * building the crate's example:
 *
 *   cargo build --release --example json -p kioku-markdown
 *   KIOKU_PAGES=/path/to/workspace pnpm vitest run src/modules/editor/testing/dry-run.test.ts
 *
 * KIOKU_DRY_RUN_ONLY runs the pages whose path holds it, KIOKU_DRY_RUN_LIMIT the first pages only, KIOKU_DRY_RUN_OUT
 * writes the results as JSON, and KIOKU_DRY_RUN_DUMP names a folder for the last save asked of the crate on each
 * failure, which holds the page's text: keep it outside the repository.
 */

/* eslint-disable turbo/no-undeclared-env-vars */
const PAGES = process.env['KIOKU_PAGES'];
const LIMIT = Number(process.env['KIOKU_DRY_RUN_LIMIT'] ?? Infinity);
const OUT = process.env['KIOKU_DRY_RUN_OUT'];
const DUMP = process.env['KIOKU_DRY_RUN_DUMP'];
const ONLY = process.env['KIOKU_DRY_RUN_ONLY'];
/* eslint-enable turbo/no-undeclared-env-vars */

const registry = new BlockRegistry(BUILT_IN_BLOCKS);

describe.runIf(PAGES != null)('kernel dry run', () => {
	it(
		'should save real pages through the kernel as they were and as edited',
		{ timeout: 4 * 3600_000 },
		async () => {
			// Prepare
			const root = PAGES ?? '';
			const pages = collect(root)
				.filter((page) => ONLY == null || page.includes(ONLY))
				.slice(0, LIMIT);
			const host = crateHost();
			const run = new Run();
			const started = performance.now();

			// Act
			for (const page of pages) {
				const name = path.relative(root, page);
				// The body after the frontmatter, where the engine ends it
				const text = fs.readFileSync(page, 'utf8');
				const front = (await host.parse(text)).frontmatter;
				const body = front == null ? text : sliceBytes(text, front.span[1]);
				await dryRun(name, body, host, run);
			}
			host.close();

			// Assert
			const report = run.report(pages.length, performance.now() - started);
			// Written straight out, since the runner keeps a passing test's console to itself
			process.stdout.write(`${report.text}\n`);
			if (OUT != null) {
				fs.writeFileSync(OUT, `${JSON.stringify(report.json, null, '\t')}\n`);
			}
			expect(run.failed('untouched')).toBe(0);
		}
	);
});

// MARK: - One page

type TStep = 'untouched' | 'deepest' | 'move' | 'lift' | 'todo' | 'heading' | 'bullet-to-todo';

/** Opens a page and runs every step that applies to it, each saving from the text the one before wrote */
async function dryRun(
	name: string,
	body: string,
	host: ReturnType<typeof crateHost>,
	run: Run
): Promise<void> {
	let page = await Page.open(body, host, run);
	let text = body;
	const steps: [TStep, (page: Page, text: string) => Promise<TOutcome>][] = [
		['untouched', untouched],
		['deepest', deepest],
		['move', moveDown],
		['lift', liftList],
		['todo', checkTodo],
		['heading', (p, t) => turn(p, t, 'text', 'h2')],
		['bullet-to-todo', (p, t) => turn(p, t, 'bullet', 'todo')]
	];
	for (const [step, act] of steps) {
		let outcome: TOutcome;
		try {
			outcome = await act(page, text);
		} catch (error) {
			outcome = { error: error instanceof Error ? error.message : String(error) };
		}
		if (outcome === 'skipped') {
			continue;
		}
		if ('error' in outcome) {
			run.fail(step, name, outcome.error);
			if (DUMP != null) {
				const file = path.join(DUMP, `${name.replaceAll('/', '~')}.${step}.json`);
				fs.writeFileSync(file, host.last());
			}
			// The next steps start again from the last text saved
			page.close();
			page = await Page.open(text, host, run);
			continue;
		}
		run.pass(step);
		text = outcome.text;
	}
	page.close();
}

type TOutcome = 'skipped' | { text: string } | { error: string };

class Page {
	error: string | null = null;

	private constructor(
		readonly editor: KernelEditorCx,
		readonly view: EditorView,
		private readonly unmount: () => void,
		private readonly host: ReturnType<typeof crateHost>,
		private readonly run: Run
	) {}

	static async open(text: string, host: ReturnType<typeof crateHost>, run: Run): Promise<Page> {
		let page: Page | null = null;
		const editor = new KernelEditorCx({
			registry,
			host,
			rememberAs: 'Page.md',
			label: 'Page text',
			plugins: [],
			isReadOnly: () => false,
			onChange: () => undefined,
			onSaveRefused: (error) => {
				if (page != null) {
					page.error = error instanceof Error ? error.message : String(error);
				}
			},
			onError: (error) => {
				throw error;
			}
		});
		const root = document.createElement('div');
		document.body.append(root);
		const started = performance.now();
		const mounted = editor.mount(root, text);
		await mounted.ready;
		run.time('open', performance.now() - started);
		const view = (editor as unknown as { view: EditorView }).view;
		page = new Page(
			editor,
			view,
			() => {
				mounted.unmount();
				root.remove();
			},
			host,
			run
		);
		return page;
	}

	/** Saves through the editor's own save path and answers the text it wrote */
	async save(): Promise<string> {
		this.error = null;
		const started = performance.now();
		// A save without a change, as an untouched page would get one
		(this.editor as unknown as { isDirty: boolean }).isDirty = true;
		await this.editor.settle();
		this.run.time('save', performance.now() - started);
		if (this.error != null) {
			throw new Error(this.error);
		}
		const text = this.editor.currentText();
		if (text == null) {
			throw new Error('nothing saved');
		}
		return text;
	}

	/** Whether the saved text reads back as the editor's document */
	async readsBack(text: string): Promise<string | null> {
		const document = await this.host.parse(text);
		const reread = readDocument(document, text, registry, 0);
		const difference = differs(shape(this.view.state.doc), shape(reread), '');
		if (difference != null) {
			return `reads back differently: ${difference}`;
		}
		const misplaced = spansDiffer(this.view.state.doc, reread, '');
		return misplaced != null ? `a span the save placed is off: ${misplaced}` : null;
	}

	close(): void {
		this.unmount();
	}
}

// MARK: - Steps

async function untouched(page: Page, text: string): Promise<TOutcome> {
	const saved = await page.save();
	if (saved !== text) {
		return { error: `changed from line ${lineOfDifference(text, saved)}` };
	}
	return { text: saved };
}

/** One character at the end of the deepest line with text, the last of them */
async function deepest(page: Page, text: string): Promise<TOutcome> {
	const { doc } = page.view.state;
	let best: { end: number; depth: number; last: string } | null = null;
	doc.descendants((node, pos) => {
		if (node.type.name === 'line' && node.textContent.trim() !== '') {
			const depth = doc.resolve(pos).depth;
			if (best == null || depth >= best.depth) {
				best = { end: pos + 1 + node.content.size, depth, last: node.textContent.at(-1) ?? '' };
			}
			return false;
		}
		return true;
	});
	const found = best as { end: number; depth: number; last: string } | null;
	if (found == null) {
		return 'skipped';
	}
	// After a letter or digit, so the text before keeps what it reads as, such as a date before a full stop
	const add = /[\p{L}\p{N}]/u.test(found.last) ? 'x' : ' x';
	page.view.dispatch(page.view.state.tr.insertText(add, found.end));
	return check(page, text, { lines: 1 });
}

/** The first top-level block that has one after it moves below that one, as ⌘⇧↓ does */
async function moveDown(page: Page, text: string): Promise<TOutcome> {
	const { doc } = page.view.state;
	if (doc.childCount < 2) {
		return 'skipped';
	}
	const first = doc.child(0);
	const tr = page.view.state.tr;
	if (shiftRange(tr, { from: 0, to: first.nodeSize }, 1) == null) {
		return { error: 'could not move' };
	}
	page.view.dispatch(tr);
	return check(page, text, {});
}

/** The nested blocks of the first list item that holds a list move out, right after it, as Shift+Tab does */
async function liftList(page: Page, text: string): Promise<TOutcome> {
	const { doc } = page.view.state;
	let found: TBlock | null = null;
	doc.descendants((node, pos) => {
		if (found != null) {
			return false;
		}
		const group = node.type.name === 'block' && node.childCount > 1 ? node.child(1) : null;
		if (isItem(node) && group?.firstChild != null && isItem(group.firstChild)) {
			found = { pos, node };
			return false;
		}
		return true;
	});
	const item = found as TBlock | null;
	if (item == null) {
		return 'skipped';
	}
	const groupPos = item.pos + 1 + item.node.child(0).nodeSize;
	const group = item.node.child(1);
	const tr = page.view.state.tr;
	if (outdent(tr, { from: groupPos + 1, to: groupPos + group.nodeSize - 1 }) == null) {
		return { error: 'could not move' };
	}
	page.view.dispatch(tr);
	return check(page, text, {});
}

/** The first to-do checked or unchecked, as a click on its box does */
async function checkTodo(page: Page, text: string): Promise<TOutcome> {
	const block = firstBlock(page.view.state.doc, 'todo');
	if (block == null) {
		return 'skipped';
	}
	const attrs = blockAttrs(block.node);
	const data = { ...attrs.data, checked: attrs.data['checked'] !== true };
	page.view.dispatch(page.view.state.tr.setNodeMarkup(block.pos, undefined, { ...attrs, data }));
	return check(page, text, { lines: 1 });
}

/** The first block of `kind` turned into the `/` menu's `to`, as Turn into does */
async function turn(page: Page, text: string, kind: string, to: string): Promise<TOutcome> {
	const block = firstBlock(page.view.state.doc, kind);
	const target = registry.slash(to);
	if (block == null || target == null) {
		return 'skipped';
	}
	const span = block.node.attrs['span'] as [number, number] | null;
	const rev = (page.editor as unknown as { source: { rev: number } }).source.rev;
	if (block.node.attrs['rev'] !== rev) {
		return { error: `stale span: rev ${String(block.node.attrs['rev'])} of ${rev}` };
	}
	const tr = page.view.state.tr;
	if (!turnInto(tr, block.pos, target.spec, target.attrs, registry)) {
		return 'skipped';
	}
	page.view.dispatch(tr);
	// An empty line has an empty span where it wrote nothing, so the change has no block lines to stay in
	return check(page, text, { within: span != null && span[0] < span[1] ? span : null });
}

/**
 * Saves, then checks the save: it passed the write guard, reads back as the editor's document, and changed `lines`
 * lines, or only lines within the span `within` of the text before
 */
async function check(
	page: Page,
	text: string,
	expected: { lines?: number; within?: [number, number] | null }
): Promise<TOutcome> {
	const saved = await page.save();
	const differs = await page.readsBack(saved);
	if (differs != null) {
		return { error: differs };
	}
	if (expected.lines != null) {
		const changed = changedLines(text, saved);
		if (changed !== expected.lines) {
			return {
				error: `${changed ?? 'a different number of'} lines changed, not ${expected.lines}`
			};
		}
	}
	if (expected.within != null) {
		const [from, to] = changedRange(text, saved);
		const first = lineAt(text, expected.within[0]);
		const last = lineAt(text, expected.within[1]);
		if (from < first || to > last + 1) {
			return {
				error: `lines ${from + 1} to ${to} changed, outside the block's ${first + 1} to ${last + 1}`
			};
		}
	}
	return { text: saved };
}

// MARK: - Reading the document

/** The document as it shows: each block's kind, attributes, text and nested blocks, without bookkeeping */
function shape(doc: Node): unknown[] {
	const blocks: unknown[] = [];
	doc.forEach((block) => blocks.push(blockShape(block)));
	return blocks;
}

function blockShape(node: Node): unknown {
	const attrs = blockAttrs(node);
	// A numbered item's number follows from the items before it
	const { number: _number, ...data } = attrs.data;
	const first = node.firstChild;
	const content =
		first == null
			? ''
			: first.type.name === 'atom'
				? String(first.attrs['text'] ?? '')
				: first.textBetween(0, first.content.size, '\n', '\u{fffc}');
	const children: unknown[] = [];
	node.maybeChild(1)?.forEach((child) => children.push(blockShape(child)));
	return { kind: attrs.kind, data, content, children };
}

function isItem(node: Node): boolean {
	const kind = node.type.name === 'block' ? blockAttrs(node).kind : '';
	return kind === 'bullet' || kind === 'numbered' || kind === 'todo';
}

function firstBlock(doc: Node, kind: string): TBlock | null {
	let found: TBlock | null = null;
	doc.descendants((node, pos) => {
		if (found != null) {
			return false;
		}
		if (node.type.name === 'block' && blockAttrs(node).kind === kind) {
			found = { pos, node };
			return false;
		}
		return node.type.name === 'block' || node.type.name === 'group';
	});
	return found;
}

// MARK: - Comparing texts

function changedLines(a: string, b: string): number | null {
	const x = a.split('\n');
	const y = b.split('\n');
	return x.length === y.length ? x.filter((line, i) => line !== y[i]).length : null;
}

/** The lines of `a` that differ from `b`, from the first to the one after the last, by common start and end */
function changedRange(a: string, b: string): [number, number] {
	const x = a.split('\n');
	const y = b.split('\n');
	let start = 0;
	while (start < x.length && start < y.length && x[start] === y[start]) {
		start++;
	}
	let end = 0;
	while (
		end < x.length - start &&
		end < y.length - start &&
		x[x.length - 1 - end] === y[y.length - 1 - end]
	) {
		end++;
	}
	return [start, x.length - end];
}

/** The line, counted from 0, of a byte offset */
function lineAt(text: string, offset: number): number {
	return sliceBytes(text, 0, offset).split('\n').length - 1;
}

function lineOfDifference(a: string, b: string): number {
	return changedRange(a, b)[0] + 1;
}

/**
 * Where two shapes first differ, as a path of block indices and the field, with the kinds of the blocks there but
 * none of the page's words, so failures can be reported without the page's content
 */
function differs(a: unknown, b: unknown, at: string): string | null {
	if (Array.isArray(a) && Array.isArray(b)) {
		for (let i = 0; i < Math.max(a.length, b.length); i++) {
			const found = differs(a[i], b[i], `${at}${at === '' ? '' : ' › '}${i}`);
			if (found != null) {
				return found;
			}
		}
		return null;
	}
	const x = a as TShape | undefined;
	const y = b as TShape | undefined;
	if (x == null || y == null) {
		return `${at}: ${x?.kind ?? 'nothing'} read back as ${y?.kind ?? 'nothing'}`;
	}
	if (x.kind !== y.kind) {
		return `${at}: ${x.kind} read back as ${y.kind}`;
	}
	if (JSON.stringify(x.data) !== JSON.stringify(y.data)) {
		const keys = new Set([...Object.keys(x.data), ...Object.keys(y.data)]);
		const changed = [...keys].filter(
			(key) => JSON.stringify(x.data[key]) !== JSON.stringify(y.data[key])
		);
		return `${at}: ${x.kind}'s ${changed.join(', ')} read back differently`;
	}
	if (x.content !== y.content) {
		return `${at}: ${x.kind}'s text read back differently`;
	}
	return differs(x.children, y.children, at);
}

/**
 * Where a block's span after the save differs from the same block's in a new reading of the text, when both shapes
 * are the same. A block keeps its span to be copied by while unchanged, so a wrong one would copy other bytes.
 */
function spansDiffer(ours: Node, theirs: Node, at: string): string | null {
	for (let i = 0; i < Math.min(ours.childCount, theirs.childCount); i++) {
		const a = ours.child(i);
		const b = theirs.child(i);
		const path = `${at}${at === '' ? '' : ' › '}${i}`;
		if (a.type.name === 'block') {
			const x = a.attrs['span'] as [number, number] | null;
			const y = b.attrs['span'] as [number, number] | null;
			// An empty paragraph writes nothing and has no span of its own
			const isEmpty = x != null && x[0] === x[1];
			if (!isEmpty && JSON.stringify(x) !== JSON.stringify(y)) {
				return `${path}: ${blockAttrs(a).kind} at ${JSON.stringify(x)}, read at ${JSON.stringify(y)}`;
			}
			const group = a.maybeChild(1);
			const other = b.maybeChild(1);
			if (group != null && other != null) {
				const found = spansDiffer(group, other, path);
				if (found != null) {
					return found;
				}
			}
		}
	}
	return null;
}

interface TShape {
	kind: string;
	data: Record<string, unknown>;
	content: string;
	children: TShape[];
}

function collect(dir: string): string[] {
	const out: string[] = [];
	for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
		if (entry.name.startsWith('.')) {
			continue;
		}
		const file = path.join(dir, entry.name);
		if (entry.isDirectory()) {
			out.push(...collect(file));
		} else if (entry.name.endsWith('.md')) {
			out.push(file);
		}
	}
	return out.sort();
}

// MARK: - Results

class Run {
	private passed = new Map<TStep, number>();
	private failures = new Map<string, { step: TStep; pages: string[]; first: string }>();
	private times = new Map<string, number[]>();

	pass(step: TStep): void {
		this.passed.set(step, (this.passed.get(step) ?? 0) + 1);
	}

	fail(step: TStep, page: string, error: string): void {
		// One cause per message, without its line numbers and offsets
		const cause = `${step}: ${error.replace(/\d+/g, 'N')}`;
		const entry = this.failures.get(cause) ?? { step, pages: [], first: error };
		entry.pages.push(page);
		this.failures.set(cause, entry);
	}

	failed(step: TStep): number {
		let count = 0;
		this.failures.forEach((entry) => {
			count += entry.step === step ? entry.pages.length : 0;
		});
		return count;
	}

	time(what: string, ms: number): void {
		const list = this.times.get(what) ?? [];
		list.push(ms);
		this.times.set(what, list);
	}

	report(pages: number, ms: number): { text: string; json: unknown } {
		const steps: TStep[] = [
			'untouched',
			'deepest',
			'move',
			'lift',
			'todo',
			'heading',
			'bullet-to-todo'
		];
		const lines = [`${pages} pages in ${(ms / 1000).toFixed(1)} s`];
		const counts = steps.map((step) => {
			const ok = this.passed.get(step) ?? 0;
			const failed = this.failed(step);
			lines.push(`${step}: ${ok} of ${ok + failed} passed`);
			return { step, ok, failed };
		});
		const causes = [...this.failures.entries()]
			.sort((a, b) => b[1].pages.length - a[1].pages.length)
			.map(([cause, entry]) => ({
				cause,
				count: entry.pages.length,
				first: entry.first,
				examples: entry.pages.slice(0, 5)
			}));
		for (const { cause, count, first, examples } of causes) {
			lines.push(`  ${count}× ${cause}`, `    first: ${first}`);
			examples.forEach((page) => lines.push(`      ${page}`));
		}
		const timings = [...this.times.entries()].map(([what, list]) => {
			const sorted = [...list].sort((a, b) => a - b);
			const at = (q: number): number => sorted[Math.round((sorted.length - 1) * q)] ?? 0;
			const timing = { what, count: sorted.length, p50: at(0.5), p95: at(0.95), max: at(1) };
			lines.push(
				`${what}: ${timing.count}, median ${timing.p50.toFixed(1)} ms, p95 ${timing.p95.toFixed(1)} ms, max ${timing.max.toFixed(0)} ms`
			);
			return timing;
		});
		return { text: lines.join('\n'), json: { pages, ms, counts, causes, timings } };
	}
}
