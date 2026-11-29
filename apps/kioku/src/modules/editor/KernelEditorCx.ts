import { dropCursor } from '@milkdown/kit/prose/dropcursor';
import { history } from '@milkdown/kit/prose/history';
import type { Node } from '@milkdown/kit/prose/model';
import {
	EditorState,
	Selection,
	TextSelection,
	type Plugin,
	type Transaction
} from '@milkdown/kit/prose/state';
import { Mapping } from '@milkdown/kit/prose/transform';
import { EditorView } from '@milkdown/kit/prose/view';
import { codeHighlight, type BlockPortals, type TBlockHost } from '../blocks';
import type { TMdDocument } from './markdown/ast';
import type { TMarkdownHost } from './markdown/host';
import { planExternal, type TExternalPlan } from './model/external';
import { PageSource, PLACED } from './model/page-source';
import { emptyBlock, readDocument } from './model/read';
import { blockAttrs, isTextLine, nodeType, SPANNED } from './model/schema';
import { blockAround } from './ops/blocks';
import { keysPlugin } from './ops/keys';
import { tableKeysPlugin } from './ops/table';
import { marksPlugins } from './ops/marks';
import type { BlockRegistry } from './spec/registry';
import { keepOpenByKey, rememberOpen, viewStatePlugin } from './state/view-state';
import { BlockView } from './view/block-view';
import { decorationsPlugin } from './view/decorations';
import { TableView } from './view/table-view';
import { inlineInputRules, inlineViews, linkClicks } from './view/inline-views';

/**
 * One page's editor on the kernel: the ProseMirror view over the page's blocks, saving and outside changes.
 *
 * - **Saving.** Each change is written by the Markdown engine a moment after it, one save at a time; the answer's
 *   spans go into the document without parsing the page again, and `onChange` gets the new text. `settle` waits for
 *   the saves typing still needs, for a flush as the page closes.
 * - **Outside changes.** `receive` takes the file's text when it changed on disk. Blocks whose bytes are the same
 *   keep their nodes, so the caret, scroll, open toggles and undo stay; the others are replaced in one step outside
 *   the undo history, except blocks the person changed since the last save. The editor is never remounted.
 */
export class KernelEditorCx {
	private view: EditorView | null = null;
	private state: EditorState | null = null;
	private readonly source: PageSource;
	private timer = 0;
	private saving: Promise<void> | null = null;
	private savingMapping: Mapping | null = null;
	private isDirty = false;
	private isDisposed = false;
	private reported: string | null = null;
	// How often `onChange` was called, which tells `receive` the caller may hold text the file it read lacks
	private reports = 0;
	private receiving: Promise<void> = Promise.resolve();
	private isReceiving = false;

	constructor(private readonly options: TKernelEditorOptions) {
		this.source = new PageSource(options.registry);
	}

	/** Reads `initial` and shows it in `root`; resolves once the editor is ready */
	mount(root: HTMLElement, initial: string): { ready: Promise<void>; unmount: () => void } {
		const ready = this.options.host.parse(initial).then((document) => {
			if (this.isDisposed) {
				return;
			}
			this.create(root, document, initial);
		});
		return {
			ready,
			unmount: () => {
				this.isDisposed = true;
				const view = this.view;
				if (view != null) {
					rememberOpen(this.options.path, view.state);
					view.destroy();
					this.view = null;
				}
				// A change typed just now still saves, from the last state
				this.flushSoon(0);
			}
		};
	}

	private create(root: HTMLElement, document: TMdDocument, text: string): void {
		const { registry } = this.options;
		const doc = this.source.read(document, text);
		const views = this.options.views;
		this.state = EditorState.create({
			doc,
			plugins: [
				...this.options.plugins,
				...tableKeysPlugin(),
				...keysPlugin(registry),
				...marksPlugins(),
				history(),
				dropCursor({ color: false }),
				viewStatePlugin(this.options.path),
				decorationsPlugin(registry),
				inlineInputRules(),
				...(views != null
					? [
							linkClicks((value) => views.host.openLink(value)),
							codeHighlight({ read: (node) => codeOf(node, registry) })
						]
					: [])
			]
		});
		const env = {
			registry,
			portals: views?.portals ?? null,
			imageUrl: views?.imageUrl ?? ((src: string) => src)
		};
		this.view = new EditorView(root, {
			state: this.state,
			editable: () => !this.options.isReadOnly(),
			attributes: {
				'role': 'textbox',
				'aria-multiline': 'true',
				'aria-label': this.options.label
			},
			nodeViews: {
				block: (node, view, getPos, decorations) =>
					new BlockView(node, view, getPos, env, decorations),
				table: (node, view, getPos) => new TableView(node, view, getPos, env.portals),
				...(views != null ? inlineViews({ host: views.host, portals: views.portals }) : {})
			},
			handlePaste: (view, event) => this.paste(view, event),
			dispatchTransaction: (tr) => this.apply(tr)
		});
	}

	private apply(tr: Transaction): void {
		const state = this.state;
		if (state == null) {
			return;
		}
		const next = state.apply(tr);
		this.state = next;
		this.view?.updateState(next);
		if (tr.docChanged && tr.getMeta(PLACED) == null) {
			this.savingMapping?.appendMapping(tr.mapping);
			this.isDirty = true;
			this.flushSoon(SAVE_DELAY_MS);
		}
	}

	// MARK: - Saving

	/** The page's text as last saved, `null` before the person changed anything */
	currentText(): string | null {
		return this.reported;
	}

	/** Waits until every change so far is saved and reported */
	async settle(): Promise<void> {
		for (let i = 0; i < 20 && (this.isDirty || this.saving != null || this.isReceiving); i++) {
			await this.receiving;
			this.flushSoon(0);
			await this.saving;
		}
	}

	private flushSoon(delay: number): void {
		window.clearTimeout(this.timer);
		if (delay === 0) {
			this.save();
		} else {
			this.timer = window.setTimeout(() => this.save(), delay);
		}
	}

	private save(): void {
		const state = this.state;
		const isWaiting = this.isReceiving && !this.isDisposed;
		if (this.saving != null || state == null || !this.isDirty || isWaiting) {
			return;
		}
		this.isDirty = false;
		const save = this.source.write(state.doc);
		const mapping = new Mapping();
		this.savingMapping = mapping;
		this.saving = this.options.host
			.serialize(save.edit, save.original)
			.then(
				(output) => {
					const current = this.state;
					if (current == null) {
						return;
					}
					const tr = current.tr.setMeta(PLACED, true).setMeta('addToHistory', false);
					const unchanged = this.source.place(tr, save, output, mapping);
					this.source.settle(this.applyPlaced(current, tr).doc, unchanged);
					if (output.text !== this.reported) {
						this.reported = output.text;
						this.reports += 1;
						this.options.onChange(output.text);
					}
				},
				(error: unknown) => this.options.onError(error)
			)
			.finally(() => {
				this.saving = null;
				this.savingMapping = null;
				if (this.isDirty) {
					this.flushSoon(SAVE_DELAY_MS);
				}
			});
	}

	private applyPlaced(state: EditorState, tr: Transaction): EditorState {
		const next = state.apply(tr);
		this.state = next;
		this.view?.updateState(next);
		return next;
	}

	// MARK: - Outside changes

	/**
	 * Takes the page's text on disk, when it may differ from what the editor last read or wrote. The caller read
	 * `text` after writing every text the editor reported; if the editor reports another before it applies `text`,
	 * the answer is `stale`, and the caller writes that one and reads the file again. See `TReceived`.
	 */
	receive(text: string): Promise<TReceived> {
		const reports = this.reports;
		const received = this.receiving.then(async (): Promise<TReceived> => {
			if (this.isDisposed || this.state == null || text === this.source.text) {
				return 'unchanged';
			}
			// No save starts until the change is in, so none reports text the caller hasn't written
			this.isReceiving = true;
			try {
				const document = await this.options.host.parse(text);
				// One on its way when the call came reports first
				await this.saving;
				await this.whenNotComposing();
				if (this.isDisposed || this.state == null) {
					return 'unchanged';
				}
				if (this.reports !== reports) {
					return 'stale';
				}
				return this.applyExternal(this.state, document, text);
			} finally {
				this.isReceiving = false;
				if (this.isDirty) {
					this.flushSoon(SAVE_DELAY_MS);
				}
			}
		});
		this.receiving = received.then(
			() => undefined,
			() => undefined
		);
		return received;
	}

	/**
	 * Puts a new reading of the page into the document per top-level block, in one step outside the undo history, so
	 * undo maps the person's own steps past it (`planExternal`). Blocks it keeps stay the same nodes, with their
	 * caret, open toggles and undo; blocks the person changed since the last save stay as typed.
	 */
	private applyExternal(state: EditorState, document: TMdDocument, text: string): TReceived {
		const doc = state.doc;
		const source = this.source;
		const old: { pos: number; node: Node }[] = [];
		doc.forEach((node, pos) => old.push({ pos, node }));
		const ours = old.map(({ node }) => ({
			base: source.baseIndex(node),
			isChanged: source.bytesOf(node) == null
		}));
		const base = source.blocks.map((span) => source.text.slice(span[0], span[1]));
		const theirs = document.blocks.map((block) => text.slice(block.span[0], block.span[1]));
		// The empty line of an empty page is no block of the person's
		const only = old.length === 1 ? old[0]?.node : null;
		const isBlank =
			base.length === 0 && only != null && only.childCount === 1 && only.textContent === '';
		const plan: TExternalPlan = isBlank
			? { kept: [], replace: [{ from: 0, to: 1, theirs: [0, theirs.length] }], conflicts: 0 }
			: planExternal(base, theirs, ours);
		const oldRev = source.rev;
		const oldSpans = source.blocks;
		source.next(text, document.frontmatter?.span ?? null, document.blocks);
		const tr = keepOpenByKey(state.tr.setMeta(PLACED, true).setMeta('addToHistory', false));
		// Kept blocks first, which keeps every position, then the replaced runs from the end
		const pristine: number[] = [];
		for (const { ours: index, theirs: at } of plan.kept) {
			const block = old[index];
			const from = ours[index]?.base;
			const span = document.blocks[at]?.span;
			const was = from != null ? oldSpans[from] : null;
			if (block == null || span == null || was == null) {
				continue;
			}
			shiftSpans(tr, block.pos, block.node, span[0] - was[0], oldRev, source.rev);
			if (ours[index]?.isChanged === false) {
				pristine.push(block.pos);
			}
		}
		const replace = [...plan.replace].sort((a, b) => b.from - a.from);
		for (const run of replace) {
			const from = old[run.from]?.pos ?? doc.content.size;
			const to = old[run.to]?.pos ?? doc.content.size;
			tr.replaceWith(from, to, source.readBlocks(document.blocks.slice(...run.theirs)));
		}
		if (tr.doc.childCount === 0) {
			tr.insert(0, emptyBlock());
		}
		const now = this.applyPlaced(state, tr).doc;
		for (const pos of pristine) {
			const node = now.nodeAt(tr.mapping.map(pos, 1));
			if (node != null) {
				source.rememberAll(node);
			}
		}
		if (plan.conflicts > 0) {
			return 'conflict';
		}
		// The editor now holds the text, typing since aside, which reports on the next save
		this.reported = text;
		return 'applied';
	}

	// An IME's composition would break if the document changed under it: wait for it to end, then a moment for the
	// view to read the composed text
	private async whenNotComposing(): Promise<void> {
		let waited = false;
		for (let i = 0; i < COMPOSING_CHECKS; i++) {
			if (this.view?.composing === true) {
				waited = true;
			} else if (!waited) {
				return;
			} else {
				waited = false;
			}
			await new Promise((resolve) => window.setTimeout(resolve, 50));
		}
	}

	// MARK: - Paste

	/**
	 * Pasted Markdown with more than one line, or a block's syntax, becomes blocks: in place of an empty line, else
	 * below the caret's block. The engine reads it, so it reads as the file would.
	 */
	private paste(view: EditorView, event: ClipboardEvent): boolean {
		const text = event.clipboardData?.getData('text/plain') ?? '';
		// A cell holds one line: pasted text goes in as it reads, its lines joined by spaces
		if (view.state.selection.$from.parent.type.name === 'table_cell') {
			event.preventDefault();
			view.dispatch(view.state.tr.insertText(text.trim().replace(/\s*\n\s*/g, ' ')).scrollIntoView());
			return true;
		}
		const isBlocks = text.trim().includes('\n') || BLOCK_START.test(text.trim());
		if (!isBlocks || view.state.selection.$from.parent.type.name === 'code_text') {
			return false;
		}
		event.preventDefault();
		void this.options.host.parse(text).then((document) => {
			const current = this.view;
			if (current == null) {
				return;
			}
			// Read without spans: pasted blocks are new to the page
			const pasted = readDocument(document, text, this.options.registry, -1);
			const blocks: Node[] = [];
			pasted.forEach((block) => blocks.push(block));
			const tr = current.state.tr;
			if (!tr.selection.empty) {
				tr.deleteSelection();
			}
			const block = blockAround(tr.doc, tr.selection.from);
			if (block == null) {
				return;
			}
			const line = block.node.firstChild;
			const isEmptyLine =
				line?.type.name === 'line' && line.content.size === 0 && block.node.childCount === 1;
			const at = isEmptyLine ? block.pos : block.pos + block.node.nodeSize;
			tr.replaceWith(at, isEmptyLine ? block.pos + block.node.nodeSize : at, blocks);
			const end = at + blocks.reduce((sum, b) => sum + b.nodeSize, 0);
			current.dispatch(tr.setSelection(Selection.near(tr.doc.resolve(end), -1)).scrollIntoView());
		});
		return true;
	}

	// MARK: - Focus

	focus(at: { text: string; offset: number } | 'end' | null): void {
		const view = this.view;
		if (view == null) {
			return;
		}
		const { tr } = view.state;
		if (at === 'end') {
			view.dispatch(tr.setSelection(Selection.atEnd(tr.doc)));
		} else if (at != null) {
			const pos = textPos(view.state.doc, at.text, at.offset);
			if (pos != null) {
				view.dispatch(tr.setSelection(TextSelection.create(tr.doc, pos)).scrollIntoView());
			}
		}
		view.focus();
	}

	/** Shows the editable state again, after `isReadOnly` changed */
	refresh(): void {
		this.view?.setProps({});
	}

	/** The engine's Markdown for blocks, written over the page as last saved */
	async writeBlocks(nodes: readonly Node[]): Promise<string> {
		const doc = nodeType('doc').create(null, nodes);
		const save = this.source.write(doc);
		const output = await this.options.host.serialize({ blocks: save.edit.blocks }, save.original);
		return output.text.trim();
	}

	/** The blocks' bytes in the file, when none changed since the last save and they stand together there */
	bytesOf(nodes: readonly Node[]): string | null {
		const first = nodes[0];
		const last = nodes.at(-1);
		if (first == null || last == null || nodes.some((node) => this.source.bytesOf(node) == null)) {
			return null;
		}
		const from = (first.attrs['span'] as [number, number])[0];
		const to = (last.attrs['span'] as [number, number])[1];
		return from <= to ? this.source.text.slice(from, to) : null;
	}

	/** The lines, counted from 1, that blocks take in the page as last saved */
	linesOf(nodes: readonly Node[]): { text: string; from: number; to: number } | null {
		const bytes = this.bytesOf(nodes);
		const first = nodes[0];
		if (bytes == null || first == null) {
			return null;
		}
		const start = (first.attrs['span'] as [number, number])[0];
		const from = this.source.text.slice(0, start).split('\n').length;
		return { text: this.source.text, from, to: from + bytes.split('\n').length - 1 };
	}
}

/**
 * What became of a text `receive` took:
 *
 * - `applied`: the editor shows it, with the person's typing since the last save kept.
 * - `unchanged`: the editor had it already.
 * - `conflict`: applied, except where the person changed the same blocks since the last save, which stay as typed.
 *   The caller writes the next save from the text it had before this one, so the save merges with it and the typing
 *   takes those lines, as `save_page` does (answering `replaced`).
 * - `stale`: not applied, since the editor reported text meanwhile that the caller may not have written when it read
 *   the file. The caller writes it and reads again.
 */
export type TReceived = 'applied' | 'unchanged' | 'conflict' | 'stale';

export interface TKernelEditorOptions {
	registry: BlockRegistry;
	host: TMarkdownHost;
	/** The page's path, which open toggles are kept by for the session */
	path: string;
	label: string;
	/** The chrome's plugins, which handle keys before the editor's own */
	plugins: Plugin[];
	isReadOnly: () => boolean;
	onChange: (text: string) => void;
	onError: (error: unknown) => void;
	/** What block and inline views render with; left out, blocks show without their React parts */
	views?: {
		host: TBlockHost;
		portals: BlockPortals;
		imageUrl: (src: string) => string;
	};
}

/** The code a code block's colours are for: plain code only, not Mermaid's or an equation's source */
function codeOf(
	node: Node,
	registry: BlockRegistry
): { code: string; language: string; offset: number } | null {
	if (node.type.name !== 'block') {
		return null;
	}
	const attrs = blockAttrs(node);
	const spec = registry.get(attrs.kind);
	if (spec == null || !('code' in spec.markdown) || spec.markdown.code !== '*') {
		return null;
	}
	const info = String(attrs.data['info'] ?? '');
	return {
		code: node.firstChild?.textContent ?? '',
		language: info.split(/\s+/)[0] ?? '',
		offset: 2
	};
}

// Text that starts a block other than a paragraph, which pastes as blocks even on one line
const BLOCK_START = /^(#{1,6} |[-*+] |\d+[.)] |> |:::|```|\$\$|---$)/;

// Typing batches into one save; the page view waits its own delay before writing to disk
const SAVE_DELAY_MS = 40;

// An outside change waits at most a minute, in checks 50 ms apart, for an IME to end its composition
const COMPOSING_CHECKS = 1200;

/**
 * Moves the spans of a block whose bytes moved unchanged to the next revision of the text, and those of everything in
 * it. Only spans of revision `from` move: a part with an older one, such as a block undo brought back, stays written
 * out rather than copied.
 */
function shiftSpans(
	tr: Transaction,
	pos: number,
	node: Node,
	delta: number,
	from: number,
	rev: number
): void {
	const move = (span: unknown): unknown =>
		Array.isArray(span) ? [(span[0] as number) + delta, (span[1] as number) + delta] : span;
	const update = (at: number, child: Node): void => {
		const attrs = child.attrs;
		if (attrs['rev'] !== from) {
			return;
		}
		if (child.type.name === 'block') {
			const origin = attrs['attrsOrigin'] as { span: [number, number] } | null;
			tr.setNodeMarkup(at, undefined, {
				...attrs,
				span: move(attrs['span']),
				rev,
				attrsOrigin: origin != null ? { ...origin, span: move(origin.span) } : null
			});
		} else if (SPANNED.has(child.type.name)) {
			tr.setNodeMarkup(at, undefined, { ...attrs, span: move(attrs['span']), rev });
		}
	};
	update(pos, node);
	node.descendants((child, offset) => {
		update(pos + 1 + offset, child);
		return !isTextLine(child);
	});
}

function textPos(doc: Node, text: string, offset: number): number | null {
	let found: number | null = null;
	doc.descendants((node, pos) => {
		if (found != null) {
			return false;
		}
		if (node.isTextblock) {
			if (node.textContent === text) {
				found = pos + 1 + Math.min(offset, node.content.size);
			}
			return false;
		}
		return true;
	});
	return found;
}
