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
import { PageSource, PLACED } from './model/page-source';
import { emptyBlock, readDocument } from './model/read';
import { blockAttrs, nodeType } from './model/schema';
import { blockAround } from './ops/blocks';
import { keysPlugin } from './ops/keys';
import { marksPlugins } from './ops/marks';
import type { BlockRegistry } from './spec/registry';
import { rememberOpen, viewStatePlugin } from './state/view-state';
import { BlockView } from './view/block-view';
import { decorationsPlugin } from './view/decorations';
import { inlineInputRules, inlineViews, linkClicks } from './view/inline-views';

/**
 * One page's editor on the kernel: the ProseMirror view over the page's blocks, saving and outside changes.
 *
 * - **Saving.** Each change is written by the Markdown engine a moment after it, one save at a time; the answer's
 *   spans go into the document without parsing the page again, and `onChange` gets the new text. `settle` waits for
 *   the saves typing still needs, for a flush as the page closes.
 * - **Outside changes.** `receive` takes the file's text when it changed on disk. Blocks whose bytes are the same
 *   keep their nodes, so the caret, scroll, open toggles and undo stay; the others are replaced in one step outside
 *   the undo history. The editor is never remounted.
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
	private receiving: Promise<void> = Promise.resolve();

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
		for (let i = 0; i < 20 && (this.isDirty || this.saving != null); i++) {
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
		if (this.saving != null || state == null || !this.isDirty) {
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

	/** The page's text on disk, when it may differ from what the editor last read or wrote */
	receive(text: string): void {
		// Text the editor already had when it was handed this one is no change, but a read of the file from before a
		// save still on its way, such as the page view reloading while the engine writes. Taking it would undo the save.
		const known = this.source.text;
		const isNew = (): boolean => text !== this.source.text && text !== known;
		this.receiving = this.receiving.then(async () => {
			await this.saving;
			if (this.isDisposed || this.state == null || !isNew()) {
				return;
			}
			const document = await this.options.host.parse(text);
			await this.whenNotComposing();
			if (!this.isDisposed && this.state != null && isNew()) {
				this.applyExternal(this.state, document, text);
			}
		});
	}

	/**
	 * Replaces the blocks that differ from a new reading of the page, keeping the nodes of the blocks before and after
	 * them whose bytes are the same. Note: blocks typed into since the last save count as different; merging those
	 * with the outside change is the save path's, see `docs/architecture.md`.
	 */
	private applyExternal(state: EditorState, document: TMdDocument, text: string): void {
		const doc = state.doc;
		const old: { pos: number; node: Node; bytes: string | null }[] = [];
		doc.forEach((node, pos) => old.push({ pos, node, bytes: this.source.bytesOf(node) }));
		const fresh = document.blocks.map((block) => text.slice(block.span[0], block.span[1]));
		let start = 0;
		while (start < old.length && start < fresh.length && old[start]?.bytes === fresh[start]) {
			start++;
		}
		let end = 0;
		while (
			end < old.length - start &&
			end < fresh.length - start &&
			old[old.length - 1 - end]?.bytes === fresh[fresh.length - 1 - end]
		) {
			end++;
		}
		this.source.next(text, document.frontmatter?.span ?? null);
		const tr = state.tr.setMeta(PLACED, true).setMeta('addToHistory', false);
		const kept: number[] = [];
		const respan = (index: number, freshIndex: number): void => {
			const block = old[index];
			const span = document.blocks[freshIndex]?.span;
			if (block == null || span == null) {
				return;
			}
			const delta = span[0] - (block.node.attrs['span'] as [number, number])[0];
			shiftSpans(tr, block.pos, block.node, delta, this.source.rev);
			kept.push(block.pos);
		};
		for (let i = 0; i < start; i++) {
			respan(i, i);
		}
		for (let i = 0; i < end; i++) {
			respan(old.length - 1 - i, fresh.length - 1 - i);
		}
		const from = old[start]?.pos ?? doc.content.size;
		const to = end > 0 ? (old[old.length - end]?.pos ?? doc.content.size) : doc.content.size;
		const blocks = this.source.readBlocks(document.blocks.slice(start, fresh.length - end));
		const isEmpty = blocks.length === 0 && start === 0 && end === 0;
		tr.replaceWith(from, to, isEmpty ? [emptyBlock()] : blocks);
		const now = this.applyPlaced(state, tr).doc;
		for (const pos of kept) {
			const node = now.nodeAt(tr.mapping.map(pos, 1));
			if (node != null) {
				this.source.rememberAll(node);
			}
		}
	}

	private async whenNotComposing(): Promise<void> {
		for (let i = 0; i < 50 && this.view?.composing === true; i++) {
			await new Promise((resolve) => window.setTimeout(resolve, 100));
		}
	}

	// MARK: - Paste

	/**
	 * Pasted Markdown with more than one line, or a block's syntax, becomes blocks: in place of an empty line, else
	 * below the caret's block. The engine reads it, so it reads as the file would.
	 */
	private paste(view: EditorView, event: ClipboardEvent): boolean {
		const text = event.clipboardData?.getData('text/plain') ?? '';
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
	return { code: node.firstChild?.textContent ?? '', language: info.split(/\s+/)[0] ?? '', offset: 2 };
}

// Text that starts a block other than a paragraph, which pastes as blocks even on one line
const BLOCK_START = /^(#{1,6} |[-*+] |\d+[.)] |> |:::|```|\$\$|---$)/;

// Typing batches into one save; the page view waits its own delay before writing to disk
const SAVE_DELAY_MS = 40;

/** Moves a block's spans, and those of everything in it, by `delta`, as for a block whose bytes moved unchanged */
function shiftSpans(tr: Transaction, pos: number, node: Node, delta: number, rev: number): void {
	const move = (span: unknown): unknown =>
		Array.isArray(span) ? [(span[0] as number) + delta, (span[1] as number) + delta] : span;
	const update = (at: number, child: Node): void => {
		const attrs = child.attrs;
		if (child.type.name === 'block') {
			const origin = attrs['attrsOrigin'] as { span: [number, number] } | null;
			tr.setNodeMarkup(at, undefined, {
				...attrs,
				span: move(attrs['span']),
				rev,
				attrsOrigin: origin != null ? { ...origin, span: move(origin.span) } : null
			});
		} else if (child.type.name === 'line') {
			tr.setNodeMarkup(at, undefined, { ...attrs, span: move(attrs['span']), rev });
		}
	};
	update(pos, node);
	node.descendants((child, offset) => {
		update(pos + 1 + offset, child);
		return child.type.name !== 'line';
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
