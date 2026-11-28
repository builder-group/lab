import type { Node } from '@milkdown/kit/prose/model';
import { Plugin, PluginKey } from '@milkdown/kit/prose/state';
import { Decoration, DecorationSet, type EditorView } from '@milkdown/kit/prose/view';

/**
 * Syntax colours for code blocks, from Shiki in a worker. A block shows as plain text first and takes its colours
 * when the worker answers, in the same font, so nothing moves. While the person types, the colours already shown
 * move with the text until the new ones arrive, so a block never flashes back to plain.
 */
export function codeHighlight(nodeName: string): Plugin {
	return new Plugin<DecorationSet>({
		key: HIGHLIGHT_KEY,
		state: {
			init: () => DecorationSet.empty,
			apply: (tr, decorations) => {
				let next = decorations.map(tr.mapping, tr.doc);
				const results = tr.getMeta(HIGHLIGHT_KEY) as THighlightResult[] | undefined;
				for (const result of results ?? []) {
					const to = result.pos + result.node.nodeSize;
					next = next.remove(next.find(result.pos, to)).add(
						tr.doc,
						result.spans.map(([start, end, style]) =>
							Decoration.inline(result.pos + 1 + start, result.pos + 1 + end, { style })
						)
					);
				}
				return next;
			}
		},
		props: {
			decorations: (state) => HIGHLIGHT_KEY.getState(state)
		},
		view: (view) => new HighlightView(view, nodeName)
	});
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

/** A coloured run of a block's text: its start and end offsets and its inline style */
export type TTokenSpan = [start: number, end: number, style: string];

const HIGHLIGHT_KEY = new PluginKey<DecorationSet>('kioku-code-highlight');

interface THighlightResult {
	node: Node;
	pos: number;
	spans: TTokenSpan[];
}

/** Asks for the colours of every block whose text or language changed, and applies them as they arrive */
class HighlightView {
	// Nodes are immutable and shared between documents, so a node seen before is a block that didn't change
	private readonly asked = new WeakSet<Node>();
	private arrived: { node: Node; spans: TTokenSpan[] }[] = [];
	private flushTimer: number | null = null;
	private isDestroyed = false;

	constructor(
		private readonly view: EditorView,
		private readonly nodeName: string
	) {
		this.scan(view.state.doc);
	}

	update(view: EditorView, previous: { doc: Node }): void {
		if (view.state.doc !== previous.doc) {
			this.scan(view.state.doc);
		}
	}

	destroy(): void {
		this.isDestroyed = true;
		if (this.flushTimer != null) {
			window.clearTimeout(this.flushTimer);
		}
	}

	private scan(doc: Node): void {
		doc.descendants((node) => {
			if (node.type.name !== this.nodeName) {
				return !node.isTextblock;
			}
			if (!this.asked.has(node)) {
				this.asked.add(node);
				void tokenize(node.textContent, String(node.attrs['language'] ?? '')).then((spans) => {
					this.arrived.push({ node, spans });
					// Blocks answered together, such as on opening a page, apply in one transaction
					this.flushTimer ??= window.setTimeout(() => this.flush(), 16);
				});
			}
			return false;
		});
	}

	private flush(): void {
		this.flushTimer = null;
		const arrived = new Map(this.arrived.map((entry) => [entry.node, entry.spans]));
		this.arrived = [];
		if (this.isDestroyed) {
			return;
		}
		// Blocks edited since they were asked for are left to the newer answer
		const results: THighlightResult[] = [];
		this.view.state.doc.descendants((node, pos) => {
			const spans = arrived.get(node);
			if (spans != null) {
				results.push({ node, pos, spans });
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
let hasFailed = false;
let nextId = 1;
const waiting = new Map<number, (spans: TTokenSpan[]) => void>();
// Recent answers, so a page opened again shows its colours at once
const cache = new Map<string, TTokenSpan[]>();
const CACHE_SIZE = 200;

/** The colour spans of `code`, none when the language is unknown or highlighting isn't available */
function tokenize(code: string, language: string): Promise<TTokenSpan[]> {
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
	const id = nextId++;
	return new Promise((resolve) => {
		waiting.set(id, (spans) => {
			cache.set(key, spans);
			if (cache.size > CACHE_SIZE) {
				cache.delete(cache.keys().next().value ?? '');
			}
			resolve(spans);
		});
		highlighter.postMessage({
			id,
			code,
			language: language.toLowerCase()
		} satisfies THighlightRequest);
	});
}

function startWorker(): Worker | null {
	if (worker != null || hasFailed || typeof Worker === 'undefined') {
		return worker;
	}
	try {
		worker = new Worker(new URL('./shiki.worker.ts', import.meta.url), { type: 'module' });
	} catch {
		return null;
	}
	worker.onmessage = (event: MessageEvent<THighlightResponse>) => {
		waiting.get(event.data.id)?.(event.data.spans);
		waiting.delete(event.data.id);
	};
	// Blocks stay plain for the session when highlighting fails to start
	worker.onerror = () => {
		hasFailed = true;
		worker?.terminate();
		worker = null;
		waiting.forEach((resolve) => resolve([]));
		waiting.clear();
	};
	return worker;
}
