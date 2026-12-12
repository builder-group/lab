import type { Node } from 'prosemirror-model';
import { Plugin, PluginKey } from 'prosemirror-state';
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view';
import { changedRanges } from '../ops/changed-ranges';

/**
 * Syntax colors for code blocks, from Shiki in a worker. A block shows as plain text first and takes its colors
 * when the worker answers, in the same font, so nothing moves. While the person types, the colors already shown
 * move with the text until the new ones arrive, so a block never flashes back to plain. `tokenize` stands in for
 * the worker in tests.
 */
export function codeHighlight(
	target: string | THighlightTarget,
	tokenize: (code: string, language: string) => Promise<TTokenSpan[]> = tokenizeInWorker
): Plugin {
	const read = typeof target === 'string' ? nodeTarget(target) : target.read;
	return new Plugin<THighlightState>({
		key: HIGHLIGHT_KEY,
		state: {
			init: () => ({ decorations: DecorationSet.empty, changes: [], serial: 0 }),
			apply: (tr, state) => {
				let next = state.decorations.map(tr.mapping, tr.doc);
				const results = tr.getMeta(HIGHLIGHT_KEY) as THighlightResult[] | undefined;
				for (const result of results ?? []) {
					const to = result.pos + result.node.nodeSize;
					const at = result.pos + result.offset;
					next = next.remove(next.find(result.pos, to)).add(
						tr.doc,
						result.spans.map(([start, end, style]) =>
							Decoration.inline(at + start, at + end, { style })
						)
					);
				}
				if (!tr.docChanged) {
					return { ...state, decorations: next };
				}
				const serial = state.serial + 1;
				const changes = state.changes
					.filter((change) => change.serial > serial - KEPT_CHANGES)
					.map((change) => ({
						serial: change.serial,
						from: tr.mapping.map(change.from, -1),
						to: tr.mapping.map(change.to, 1)
					}));
				for (const [from, to] of changedRanges([tr])) {
					changes.push({ serial, from, to });
				}
				return { decorations: next, changes, serial };
			}
		},
		props: {
			decorations: (state) => HIGHLIGHT_KEY.getState(state)?.decorations
		},
		view: (view) => new HighlightView(view, read, tokenize)
	});
}

/** Which nodes are code to color: their text, language and where the text starts inside them */
export interface THighlightTarget {
	read: (node: Node) => { code: string; language: string; offset: number } | null;
}

function nodeTarget(nodeName: string): THighlightTarget['read'] {
	return (node) =>
		node.type.name === nodeName
			? { code: node.textContent, language: String(node.attrs['language'] ?? ''), offset: 1 }
			: null;
}

/** What the worker is asked: a block's text and its language as written */
export interface THighlightRequest {
	id: number;
	code: string;
	language: string;
}

export interface THighlightResponse {
	id: number;
	spans: TTokenSpan[];
}

/** A colored run of a block's text: its start and end offsets and its inline style */
export type TTokenSpan = [start: number, end: number, style: string];

const HIGHLIGHT_KEY = new PluginKey<THighlightState>('kioku-code-highlight');

/**
 * The colors shown, and what the last transactions changed, by their serial, so the view reads only the blocks a
 * key changed rather than the whole page
 */
interface THighlightState {
	decorations: DecorationSet;
	changes: { serial: number; from: number; to: number }[];
	serial: number;
}

// How many transactions' changes are kept for the view, which reads them after each update, so it falls behind only
// when many apply at once; then it reads the whole page
const KEPT_CHANGES = 20;

// How many blocks' colors are kept by their text
const KNOWN_CODES = 2000;

interface THighlightResult {
	node: Node;
	pos: number;
	offset: number;
	spans: TTokenSpan[];
}

/**
 * Asks for the colors of every block whose text or language changed, and applies them as they arrive. A block
 * that is the same node as one already colored but shows none, such as one moved, duplicated or brought back by
 * undo, whose colors were deleted with it, takes the known colors again.
 */
class HighlightView {
	// Nodes are immutable and shared between documents, so a node seen before is a block that didn't change
	private readonly asked = new WeakSet<Node>();
	private readonly answers = new WeakMap<Node, TTokenSpan[]>();
	// The same answers by language and text, for a block that is a new node with the same code, such as one whose
	// bookkeeping a save changed; the oldest go first past `KNOWN_CODES`
	private readonly byCode = new Map<string, TTokenSpan[]>();
	private arrived: { node: Node; offset: number; spans: TTokenSpan[] }[] = [];
	private flushTimer: number | null = null;
	private isDestroyed = false;
	// The serial of the changes read so far, see `THighlightState`
	private scanned: number;

	constructor(
		private readonly view: EditorView,
		private readonly read: THighlightTarget['read'],
		private readonly tokenize: (code: string, language: string) => Promise<TTokenSpan[]>
	) {
		this.scanned = HIGHLIGHT_KEY.getState(view.state)?.serial ?? 0;
		this.scan(view.state.doc);
	}

	update(view: EditorView): void {
		const state = HIGHLIGHT_KEY.getState(view.state);
		if (state == null || state.serial === this.scanned) {
			return;
		}
		// Fell behind, or a new state whose serials started again
		const isBehind = state.serial < this.scanned || state.serial - this.scanned > KEPT_CHANGES;
		const since = state.changes.filter((change) => change.serial > this.scanned);
		this.scanned = state.serial;
		if (isBehind) {
			this.scan(view.state.doc);
			return;
		}
		const doc = view.state.doc;
		const shown = state.decorations;
		for (const { from, to } of since) {
			doc.nodesBetween(
				Math.min(from, doc.content.size),
				Math.min(to, doc.content.size),
				(node, pos) => this.visit(node, pos, shown)
			);
		}
	}

	destroy(): void {
		this.isDestroyed = true;
		if (this.flushTimer != null) {
			window.clearTimeout(this.flushTimer);
		}
	}

	private scan(doc: Node): void {
		const shown = HIGHLIGHT_KEY.getState(this.view.state)?.decorations;
		doc.descendants((node, pos) => this.visit(node, pos, shown));
	}

	/** Asks for the colors of `node` at `pos` if it is code that changed; answers whether to look inside it */
	private visit(node: Node, pos: number, shown: DecorationSet | undefined): boolean {
		const code = this.read(node);
		if (code == null) {
			return !node.isTextblock;
		}
		const known = this.answers.get(node);
		if (known != null) {
			const isPlain = !shown?.find(pos + 1, pos + node.nodeSize - 1).length;
			if (known.length > 0 && isPlain) {
				this.apply(node, code.offset, known);
			}
		} else if (!this.asked.has(node)) {
			this.asked.add(node);
			const key = `${code.language}\n${code.code}`;
			const same = this.byCode.get(key);
			if (same != null) {
				this.answers.set(node, same);
				const isPlain = !shown?.find(pos + 1, pos + node.nodeSize - 1).length;
				if (same.length > 0 && isPlain) {
					this.apply(node, code.offset, same);
				}
				return false;
			}
			void this.tokenize(code.code, code.language).then((spans) => {
				this.answers.set(node, spans);
				this.byCode.set(key, spans);
				if (this.byCode.size > KNOWN_CODES) {
					const oldest = this.byCode.keys().next().value;
					if (oldest != null) {
						this.byCode.delete(oldest);
					}
				}
				this.apply(node, code.offset, spans);
			});
		}
		return false;
	}

	// Blocks answered together, such as on opening a page, apply in one transaction
	private apply(node: Node, offset: number, spans: TTokenSpan[]): void {
		this.arrived.push({ node, offset, spans });
		this.flushTimer ??= window.setTimeout(() => this.flush(), 16);
	}

	private flush(): void {
		this.flushTimer = null;
		const arrived = new Map(this.arrived.map((entry) => [entry.node, entry]));
		this.arrived = [];
		if (this.isDestroyed) {
			return;
		}
		// Blocks edited since they were asked for are left to the newer answer. A node at two places, such as a
		// duplicated block, takes its colors at both.
		const results: THighlightResult[] = [];
		this.view.state.doc.descendants((node, pos) => {
			const entry = arrived.get(node);
			if (entry != null) {
				results.push({ node, pos, offset: entry.offset, spans: entry.spans });
			}
			return !node.isTextblock;
		});
		if (results.length > 0) {
			this.view.dispatch(
				this.view.state.tr.setMeta(HIGHLIGHT_KEY, results).setMeta('addToHistory', false)
			);
		}
	}
}

// MARK: - Worker

let worker: Worker | null = null;
// Starts so far; the worker is started once more after it fails, then blocks stay plain for the session
let starts = 0;
let nextId = 1;
const waiting = new Map<
	number,
	{ request: THighlightRequest; resolve: (spans: TTokenSpan[]) => void }
>();
// Recent answers, so a page opened again shows its colors at once
const cache = new Map<string, TTokenSpan[]>();
const CACHE_SIZE = 200;

/** The color spans of `code`, none when the language is unknown or highlighting isn't available */
function tokenizeInWorker(code: string, language: string): Promise<TTokenSpan[]> {
	const key = `${language}\n${code}`;
	const cached = cache.get(key);
	if (language === '' || language === 'text' || code === '') {
		return Promise.resolve([]);
	}
	if (cached != null) {
		return Promise.resolve(cached);
	}
	const highlighter = startWorker();
	if (highlighter == null) {
		return Promise.resolve([]);
	}
	const request: THighlightRequest = { id: nextId++, code, language: language.toLowerCase() };
	return new Promise((resolve) => {
		waiting.set(request.id, {
			request,
			resolve: (spans) => {
				cache.set(key, spans);
				if (cache.size > CACHE_SIZE) {
					cache.delete(cache.keys().next().value ?? '');
				}
				resolve(spans);
			}
		});
		highlighter.postMessage(request);
	});
}

function startWorker(): Worker | null {
	if (worker != null || starts >= 2 || typeof Worker === 'undefined') {
		return worker;
	}
	starts += 1;
	try {
		worker = new Worker(new URL('./shiki.worker.ts', import.meta.url), { type: 'module' });
	} catch {
		return null;
	}
	worker.onmessage = (event: MessageEvent<THighlightResponse>) => {
		waiting.get(event.data.id)?.resolve(event.data.spans);
		waiting.delete(event.data.id);
	};
	// A worker that fails to load, such as while the dev server is still bundling Shiki on a first open, is started
	// once more with the blocks still waiting, so they don't stay plain for the session
	worker.onerror = () => {
		worker?.terminate();
		worker = null;
		const retry = startWorker();
		waiting.forEach(({ request, resolve }) => {
			if (retry != null) {
				retry.postMessage(request);
			} else {
				resolve([]);
			}
		});
		if (retry == null) {
			waiting.clear();
		}
	};
	return worker;
}
