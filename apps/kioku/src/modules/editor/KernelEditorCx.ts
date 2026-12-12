import { dropCursor } from 'prosemirror-dropcursor';
import { history } from 'prosemirror-history';
import { Fragment, Slice, type Node } from 'prosemirror-model';
import {
	EditorState,
	NodeSelection,
	Selection,
	TextSelection,
	type Plugin,
	type Transaction
} from 'prosemirror-state';
import { Mapping } from 'prosemirror-transform';
import type { Decoration, EditorView } from 'prosemirror-view';
import { busyUntil, fileName, scrollParent, TYPING_SAVE_MS, watchBusy } from '@/lib';
import { copyPlugin, isPageMarkdown, ownCopy } from './clipboard/clipboard';
import { htmlToBlocks } from './clipboard/from-html';
import { bulletsAsMarkdown, isBullet } from './clipboard/plain-text';
import type { TMdBlock, TMdDocument } from './markdown/ast';
import type { TMarkdownHost } from './markdown/host';
import { AttrsStep } from './model/attrs-step';
import { sliceBytes, spanText } from './model/bytes';
import { oursByContent, planExternal, type TExternalPlan } from './model/external';
import { headingKeys, PageOutline, wordCount } from './model/outline';
import { PageSource, PLACED, shownBlocks, titleBlocks } from './model/page-source';
import { emptyBlock, readBlock, readDocument } from './model/read';
import { rebind } from './model/rebind';
import {
	blockAttrs,
	isTextLine,
	linkTo,
	markType,
	nodeType,
	schema,
	spanAt,
	SPANNED
} from './model/schema';
import { blockAround, insertAt, newBlock, type TDropTarget } from './ops/blocks';
import { cellSelectionPlugin, pasteCells } from './ops/cell-selection';
import { holdersPlugin } from './ops/holders';
import { keysPlugin } from './ops/keys';
import { autolinkPlugin, webAddress } from './ops/links';
import { marksPlugins } from './ops/marks';
import { tableKeysPlugin } from './ops/table';
import { type TBlockHost } from './spec/host';
import type { BlockRegistry } from './spec/registry';
import type { TBlockAttrs, TBlockDefinition, TBlockPlace, TOutlineHeading } from './spec/types';
import {
	isClosed,
	keepOpenByKey,
	rememberOpen,
	setOpen,
	viewStatePlugin
} from './state/view-state';
import { arrivalsPlugin, markArrived } from './view/arrivals';
import { BlockView } from './view/block-view';
import { type BlockPortals } from './view/BlockPortals';
import { changesPlugin } from './view/changes';
import { decorationsPlugin } from './view/decorations';
import { codeHighlight } from './view/highlight';
import { inlineInputRules, inlineViews, linkClicks } from './view/inline-views';
import { LineView } from './view/line-view';
import { PageEditorView } from './view/PageEditorView';
import { TableView } from './view/table-view';
import { WRITING_ATTRIBUTES } from './view/writing-attributes';

/**
 * One page's editor on the kernel: the ProseMirror view over the page's blocks, saving and outside changes.
 *
 * - **Saving.** Each change is written by the Markdown engine a moment after it, one save at a time; the answer's
 *   spans go into the document without parsing the page again, and `onChange` gets the new text. `settle` waits for
 *   the saves typing still needs, for a flush as the page closes. A refused save reads the page again and saves the
 *   person's edits against that reading, see `save`.
 * - **Outside changes.** `receive` takes the file's text when it changed on disk. Blocks whose bytes are the same
 *   keep their nodes, so the caret, scroll, open toggles and undo stay; the others are replaced in one step outside
 *   the undo history, except blocks the person changed since the last save. The editor is never remounted.
 *   `receiveStep` takes a change the person asked of the app, which Rust wrote, the same way but as a step of the
 *   history, so ⌘Z takes it back.
 */
/** Where `focus` puts the caret, see there */
export type TFocusAt = 'start' | 'top' | 'end' | { text: string; offset: number; pos?: number };

export class KernelEditorCx {
	private view: EditorView | null = null;
	private state: EditorState | null = null;
	private readonly source: PageSource;
	private timer = 0;
	private saving: Promise<void> | null = null;
	private savingMapping: Mapping | null = null;
	private isDirty = false;
	// The engine refused the edits waiting in `isDirty` again after the editor recovered, see `save`
	private isRefused = false;
	// The last save wrote a block as plain text, see `save`
	private isPlain = false;
	private isDisposed = false;
	private reported: string | null = null;
	private receiving: Promise<void> = Promise.resolve();
	private isReceiving = false;
	// Ties to a text asked for and not done yet, which no save starts before, see `tieTo`
	private tying = 0;
	// Saves wait while Rust writes in the page and the editor hasn't taken what it wrote yet, see `holdSaves`
	private holds = 0;
	private readonly docListeners = new Set<() => void>();
	private readonly outlineListeners = new Set<() => void>();
	private readonly pageOutline: PageOutline;
	// The headings the outline's listeners were last told of
	private toldOutline: readonly TOutlineHeading[] | null = null;
	private readying: Promise<void> = Promise.resolve();

	constructor(private readonly options: TKernelEditorOptions) {
		this.source = new PageSource(options.registry);
		this.pageOutline = new PageOutline(options.registry);
	}

	/** Reads `initial` and shows it in `root`, see `ready` */
	mount(root: HTMLElement, initial: string): () => void {
		const stopBusy = watchBusy('an editor', () => this.isBusy());
		const before = this.options.changes?.before;
		this.readying = Promise.all([
			this.parse(initial),
			before != null ? this.parse(before) : null
		]).then(([document, beforeDocument]) => {
			if (this.isDisposed) {
				return;
			}
			this.create(root, document, initial, beforeDocument);
		});
		return () => {
			this.isDisposed = true;
			const view = this.view;
			if (view != null) {
				if (this.options.rememberAs != null) {
					rememberOpen(this.options.rememberAs, view.state);
				}
				view.destroy();
				this.view = null;
			}
			// A change typed just now still saves, from the last state
			this.flushSoon(0);
			stopBusy();
			void busyUntil('a closed editor saving', Promise.resolve(this.saving));
		};
	}

	// Typing waiting for its save, a save or a reading on its way, or a hold Rust's write ends, for the e2e tests'
	// `whenIdle`; edits the engine refused wait for the person
	private isBusy(): boolean {
		return (
			(this.isDirty && !this.isRefused) ||
			this.saving != null ||
			this.isReceiving ||
			this.tying > 0 ||
			this.holds > 0
		);
	}

	/** Resolves once the editor `mount` made is ready */
	ready(): Promise<void> {
		return this.readying;
	}

	private create(
		root: HTMLElement,
		document: TMdDocument,
		text: string,
		before: TMdDocument | null
	): void {
		const { registry } = this.options;
		const doc = this.source.read(document, text);
		const changes = this.options.changes;
		const beforeDoc =
			changes != null && before != null
				? readDocument({ ...before, blocks: shownBlocks(before) }, changes.before, registry, -1)
				: null;
		const views = this.options.views;
		this.state = EditorState.create({
			doc,
			plugins: [
				...this.options.plugins,
				// Before the keys, so Enter links an address before it starts a line
				autolinkPlugin(),
				copyPlugin(registry),
				...tableKeysPlugin(),
				cellSelectionPlugin(),
				...keysPlugin(registry, { onLeaveTop: this.options.onLeaveTop }),
				holdersPlugin(registry),
				...marksPlugins(),
				history(),
				dropCursor({ color: false }),
				viewStatePlugin(this.options.rememberAs),
				decorationsPlugin(registry),
				arrivalsPlugin(),
				...inlineInputRules((text) => this.options.host.parse(text)),
				...(changes != null && beforeDoc != null ? [changesPlugin(beforeDoc, changes.mark)] : []),
				...(views != null
					? [
							linkClicks(
								(target, press) => views.host.links.openPage(target, press),
								(url) => views.host.links.openUrl(url),
								(target) => views.host.links.readPageAhead?.(target)
							),
							codeHighlight({ read: (node) => codeOf(node, registry) })
						]
					: [])
			]
		});
		const env = {
			registry,
			portals: views?.portals ?? null,
			host: views?.host ?? null,
			imageUrl: views?.imageUrl ?? ((src: string) => src),
			outline: {
				headings: () => this.outline(),
				watch: (listener: () => void) => this.onOutlineChange(listener),
				reveal: (index: number) => this.revealHeading(index),
				keys: headingKeys
			},
			settle: () => this.settle(),
			placeOf: (node: Node) => this.placeOf(node)
		};
		// Built apart from the window and put in once whole: WebKit's work for each node put into a shown page grows with
		// the page, and a page of 2,000 blocks put in node by node took it half a second more
		const dom = globalThis.document.createElement('div');
		this.view = new PageEditorView(
			{ mount: dom },
			{
				state: this.state,
				editable: () => !this.options.isReadOnly(),
				attributes: {
					...WRITING_ATTRIBUTES,
					'role': 'textbox',
					'aria-multiline': 'true',
					'aria-label': this.options.label
				},
				nodeViews: {
					block: (node, view, getPos, decorations) =>
						new BlockView(node, view, getPos, env, decorations),
					table: (node, view, getPos) => new TableView(node, view, getPos, env.portals),
					line: (node) => new LineView(node, 'div', 'kk-line'),
					table_row: (node) => new LineView(node, 'tr'),
					table_cell: (node) => new LineView(node, 'td'),
					...(views != null ? inlineViews({ host: views.host, portals: views.portals }) : {})
				},
				handlePaste: (view, event) => this.paste(view, event),
				handleDrop: (view, event) => this.dropFiles(view, event),
				dispatchTransaction: (tr) => this.apply(tr)
			}
		);
		root.append(dom);
	}

	private apply(tr: Transaction): void {
		const state = this.state;
		if (state == null) {
			return;
		}
		const next = state.apply(tr);
		this.state = next;
		this.view?.updateState(next);
		if (tr.docChanged) {
			this.docListeners.forEach((listener) => listener());
			this.tellOutline();
		}
		if (tr.docChanged && tr.getMeta(PLACED) == null) {
			this.savingMapping?.appendMapping(tr.mapping);
			this.isDirty = true;
			this.isRefused = false;
			this.flushSoon(TYPING_SAVE_MS);
		}
	}

	// MARK: - Saving

	/** The page's text as last saved, `null` before the person changed anything */
	currentText(): string | null {
		return this.reported;
	}

	/**
	 * Waits until every change so far is saved and reported. Edits the engine refused are tried once more, as before a
	 * read or as the page closes, and stay waiting when it refuses them again.
	 */
	async settle(): Promise<void> {
		this.isRefused = false;
		for (
			let i = 0;
			i < 20 &&
			((this.isDirty && !this.isRefused && this.holds === 0) ||
				this.saving != null ||
				this.isReceiving ||
				this.tying > 0);
			i++
		) {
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

	/**
	 * Saves the document through the engine. A refused save means the document's ties to the text, its spans and
	 * the nodes counted as unchanged, no longer hold, whichever bug broke them, and every later save would be refused
	 * too: the editor recovers once, see `recover`, and saves again, plainly: an edit the engine can't write as its
	 * block is, by a bug of its own, is saved as plain text, which `onSavedPlain` tells. The editor keeps the block,
	 * with no place in the text, so the next save tries to write it as it is. A save the engine can't do even so is
	 * told through `onSaveRefused`, and the edits stay waiting, unsaved, until the next change or `settle` saves them.
	 */
	private save(): void {
		const isWaiting = (this.isReceiving || this.tying > 0 || this.holds > 0) && !this.isDisposed;
		if (this.saving != null || this.state == null || !this.isDirty || this.isRefused || isWaiting) {
			return;
		}
		this.isDirty = false;
		this.saving = this.write()
			.catch(async () => {
				await this.recover();
				await this.write(true);
			})
			.catch((error: unknown) => {
				this.isDirty = true;
				this.isRefused = true;
				this.options.onSaveRefused(error);
			})
			.finally(() => {
				this.saving = null;
				this.savingMapping = null;
				if (this.isDirty && !this.isRefused) {
					this.flushSoon(TYPING_SAVE_MS);
				}
			});
	}

	/**
	 * Holds the typing back from saves until the answered function is called, while Rust writes in the page, such as a
	 * block's anchor: a save sent before the editor took what Rust wrote would merge the typing over it, typing first,
	 * and lose it. Typed in the meantime, it stays in the editor, the reading takes the anchor under it (`applyExternal`),
	 * and it saves once the hold ends. `settle` doesn't wait for it meanwhile.
	 */
	holdSaves(): () => void {
		this.holds += 1;
		let isHeld = true;
		return () => {
			if (!isHeld) {
				return;
			}
			isHeld = false;
			this.holds -= 1;
			if (this.isDirty && this.holds === 0) {
				this.flushSoon(0);
			}
		};
	}

	/** Whether edits wait that the engine refused, see `save` */
	get hasRefused(): boolean {
		return this.isRefused;
	}

	private async write(isPlainly = false): Promise<void> {
		const state = this.state;
		if (state == null) {
			return;
		}
		const started = performance.now();
		const save = this.source.write(state.doc);
		const sent = performance.now();
		const mapping = new Mapping();
		this.savingMapping = mapping;
		const output = await this.options.host.serialize(save.edit, save.original, isPlainly);
		const answered = performance.now();
		const current = this.state;
		if (current == null) {
			return;
		}
		const tr = current.tr.setMeta(PLACED, true).setMeta('addToHistory', false);
		const unchanged = this.source.place(tr, save, output, mapping);
		this.source.settle(this.applyPlaced(current, tr).doc, unchanged);
		// From the edit tree to its answer in the document, and the editor's part of it without the engine's, which
		// `tests/e2e/editor/perf.e2e.ts` observes; only the last are kept
		const editorPart = sent - started + (performance.now() - answered);
		performance.clearMeasures(SAVE_MEASURE);
		performance.clearMeasures(SAVE_EDITOR_MEASURE);
		performance.measure(SAVE_MEASURE, { start: started });
		performance.measure(SAVE_EDITOR_MEASURE, { start: started, duration: editorPart });
		if (output.text !== this.reported) {
			this.reported = output.text;
			this.options.onChange(output.text);
		}
		const wasPlain = this.isPlain;
		this.isPlain = output.is_plain === true;
		if (this.isPlain && !wasPlain) {
			this.options.onSavedPlain?.();
		}
	}

	/**
	 * Ties the document to the page again after a refused save: reads the page as it is on disk (`readText`, else
	 * the text the editor last read or saved), and takes it in as an outside change whose blocks are matched by
	 * what they show rather than by their spans (`applyExternal` with `before`). Blocks the person didn't change take
	 * the new reading's spans; the person's edits keep no ties, so the next save writes them out new against the
	 * fresh reading. Where the page on disk changed the same blocks, the person's text stays, and the page view's
	 * write merges it with that change as any typing's is.
	 */
	private async recover(): Promise<void> {
		this.savingMapping = null;
		const read = await (this.options.readText?.() ?? Promise.resolve(null)).catch(() => null);
		const text = read ?? this.source.text;
		const [base, document] = await Promise.all([this.parse(this.source.text), this.parse(text)]);
		await this.whenNotComposing();
		const state = this.state;
		if (state != null) {
			this.applyExternal(state, document, text, {
				before: { document: base, text: this.source.text }
			});
		}
	}

	private applyPlaced(state: EditorState, tr: Transaction): EditorState {
		const next = state.apply(tr);
		this.state = next;
		this.view?.updateState(next);
		if (tr.docChanged) {
			this.docListeners.forEach((listener) => listener());
			this.tellOutline();
		}
		return next;
	}

	// MARK: - Outside changes

	/**
	 * Takes the page's text on disk, when it may differ from what the editor last read or wrote. The caller read
	 * `text` after writing `written`, the text the editor had reported then, which is the one it reports now unless
	 * said. If the editor has reported another by the time it would apply `text`, the answer is `stale`, and the caller
	 * writes that one and reads the file again. The blocks of a change from outside the app, `isOutside`, such as an
	 * agent's, are tinted for a moment where they stand. See `TReceived`.
	 */
	receive(
		text: string,
		written: string | null = this.reported,
		options: { step?: TStepMark; isOutside?: boolean } = {}
	): Promise<TReceived> {
		const received = this.receiving.then(async (): Promise<TReceived> => {
			if (this.isDisposed || this.state == null || text === this.source.text) {
				return 'unchanged';
			}
			// No save starts until the change is in, so none reports text the caller hasn't written
			this.isReceiving = true;
			try {
				const document = await this.parse(text);
				// One on its way when the call came reports first
				await this.saving;
				await this.whenNotComposing();
				if (this.isDisposed || this.state == null) {
					return 'unchanged';
				}
				if (this.reported !== written) {
					return 'stale';
				}
				return this.applyExternal(this.state, document, text, options);
			} finally {
				this.isReceiving = false;
				if (this.isDirty) {
					this.flushSoon(TYPING_SAVE_MS);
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
	 * Takes `text`, the page's text after a change the person asked of the app and Rust wrote, such as a synced block's
	 * unsync, as `receive` takes an outside change but as one step of the history, which `step` marks, given the text
	 * the editor held before. ⌘Z and ⌘⇧Z of the step tie the document to the text of its side again (`tieTo`), and
	 * their save writes it as it was. The page learns of the text as one its file holds, through `onWritten`, so the
	 * save of a ⌘Z right after starts from it. Typing saved since the change was written, which the file holds with
	 * it, goes into the step too. Resolves to whether the editor took the text, `false` once gone or when it holds the
	 * text already.
	 */
	async receiveStep(text: string, step: TStepMark): Promise<boolean> {
		let next: string | null = text;
		for (let tries = 0; tries < 3 && next != null; tries++) {
			const received = await this.receive(next, this.reported, { step });
			if (received === 'applied') {
				(this.options.onWritten ?? this.options.onChange)(next);
				return true;
			}
			if (received !== 'stale') {
				return received === 'conflict';
			}
			next = await (this.options.readText?.() ?? Promise.resolve(null)).catch(() => null);
		}
		return false;
	}

	/**
	 * Reads the page again and takes it in as an outside change, for a change the app wrote that `receiveStep` didn't
	 * take, so the page shows what its file holds
	 */
	async reload(): Promise<void> {
		const text = await (this.options.readText?.() ?? Promise.resolve(null)).catch(() => null);
		if (text != null) {
			await this.receive(text);
		}
	}

	/**
	 * Ties the document to `text`, a text of the page it shows, such as the text a step `receiveStep` took had before
	 * once ⌘Z took the step back: each block showing as a block of `text` does takes that block's spans, so the save
	 * that follows writes those blocks' bytes as they were, their anchors included, and the others anew. No save starts
	 * before it is done.
	 */
	tieTo(text: string): void {
		this.tying += 1;
		const tied = this.receiving.then(async () => {
			try {
				const document = await this.parse(text);
				await this.saving;
				await this.whenNotComposing();
				const state = this.state;
				if (this.isDisposed || state == null) {
					return;
				}
				// The page holds the text it had until the save that follows writes this one
				const reported = this.reported;
				this.applyExternal(state, document, text, { before: { document, text } });
				this.reported = reported;
			} finally {
				this.tying -= 1;
				if (this.isDirty) {
					this.flushSoon(0);
				}
			}
		});
		this.receiving = tied.then(
			() => undefined,
			() => undefined
		);
	}

	/**
	 * Puts a new reading of the page into the document per top-level block, in one step outside the undo history, so undo
	 * maps the person's own steps past it (`planExternal`), or with `step` as a step of the history it marks. Blocks it
	 * keeps stay the same nodes, with their caret, open toggles and undo; blocks the person changed since the last save
	 * stay as typed.
	 *
	 * Which of the editor's blocks the person changed since the last save comes from their spans, or with `before`, a
	 * text their blocks show as, such as the text they were last read or saved from read again, or the page's text
	 * before a step ⌘Z took back, from what they show (`oursByContent`): a refused save or an undo leaves spans that
	 * can't be trusted. Then the blocks kept take the new reading's spans (`rebind`) rather than moving their own, so
	 * the save that follows copies their bytes, a table's padding included.
	 */
	private applyExternal(
		state: EditorState,
		document: TMdDocument,
		text: string,
		options: {
			before?: { document: TMdDocument; text: string };
			step?: TStepMark;
			isOutside?: boolean;
		}
	): TReceived {
		const { before, step, isOutside = false } = options;
		const doc = state.doc;
		const source = this.source;
		const old: { pos: number; node: Node }[] = [];
		doc.forEach((node, pos) => old.push({ pos, node }));
		const shown = shownBlocks(document);
		const read =
			before != null ? { blocks: shownBlocks(before.document), text: before.text } : null;
		const ours =
			read != null
				? oursByContent(
						old.map(({ node }) => node),
						// Read from the text `before` was parsed from, which its spans count in
						read.blocks.map((block) => readBlock(block, read.text, this.options.registry, -1))
					)
				: old.map(({ node }) => ({
						base: source.baseIndex(node),
						isChanged: source.bytesOf(node) == null
					}));
		const base =
			read != null
				? read.blocks.map((block) => spanText(read.text, block.span))
				: source.blocks.map((span) => spanText(source.text, span));
		const theirs = shown.map((block) => spanText(text, block.span));
		// The empty line of an empty page is no block of the person's
		const only = old.length === 1 ? old[0]?.node : null;
		const isBlank =
			base.length === 0 && only != null && only.childCount === 1 && only.textContent === '';
		const plan: TExternalPlan = isBlank
			? {
					kept: [],
					replace: [{ from: 0, to: 1, theirs: [0, theirs.length] }],
					conflicts: 0,
					clashes: []
				}
			: planExternal(base, theirs, ours);
		const oldRev = source.rev;
		const oldText = source.text;
		const oldSpans = source.blocks;
		source.next(text, document.frontmatter?.span ?? null, shown, titleBlocks(document));
		const placed = state.tr.setMeta(PLACED, true);
		const tr = keepOpenByKey(step != null ? placed : placed.setMeta('addToHistory', false));
		// Kept blocks first, which keeps every position, then the replaced runs from the end
		const pristine: number[] = [];
		const shifts = new Map<number, Record<string, unknown>>();
		for (const { ours: index, theirs: at } of plan.kept) {
			const block = old[index];
			const from = ours[index]?.base;
			const reading = shown[at];
			const was = from != null ? oldSpans[from] : null;
			if (block == null || reading == null) {
				continue;
			}
			if (read != null) {
				const fresh = source.readBlocks([reading])[0];
				if (fresh != null && rebind(tr, shifts, block.pos, block.node, fresh)) {
					pristine.push(block.pos);
				}
				continue;
			}
			if (was == null) {
				continue;
			}
			shiftSpans(shifts, block.pos, block.node, reading.span[0] - was[0], oldRev, source.rev);
			if (ours[index]?.isChanged === false) {
				pristine.push(block.pos);
			}
		}
		// A block the person is typing in that the new text gave only an anchor, as Rust gives a synced block made from
		// / while it is typed in: it keeps the typing and takes the new reading's origin, whose lead line holds the
		// anchor, so the save writes both. The window never writes an anchor itself.
		let anchored = 0;
		for (const clash of plan.clashes) {
			const block = old[clash.ours];
			const reading = shown[clash.theirs];
			const was = base[clash.base];
			if (block == null || reading == null || was == null || block.node.attrs['anchor'] != null) {
				continue;
			}
			if (withoutAnchor(text, reading) !== was) {
				continue;
			}
			const fresh = source.readBlocks([reading])[0];
			if (fresh == null || fresh.attrs['kind'] !== block.node.attrs['kind']) {
				continue;
			}
			const { span, rev, read: form, attrsOrigin, anchor } = fresh.attrs;
			shifts.set(block.pos, { ...block.node.attrs, span, rev, read: form, attrsOrigin, anchor });
			anchored += 1;
		}
		if (shifts.size > 0) {
			tr.step(new AttrsStep(shifts));
		}
		const replace = [...plan.replace].sort((a, b) => b.from - a.from);
		const arrived = new Set<Node>();
		const { selection } = state;
		// The caret in a block the reading replaces, which stays where it was when the new blocks read the same, such as
		// a synced block that only took its anchor; else it would map past them
		let caret: { anchor: number; head: number; after: number } | null = null;
		for (const run of replace) {
			const from = old[run.from]?.pos ?? doc.content.size;
			const to = old[run.to]?.pos ?? doc.content.size;
			const blocks = source.readBlocks(shown.slice(...run.theirs));
			blocks.forEach((block) => arrived.add(block));
			const isCaretInside =
				selection instanceof TextSelection && selection.from > from && selection.to < to;
			const isSame = isCaretInside && readsTheSame(doc.slice(from, to).content, blocks);
			tr.replaceWith(from, to, blocks);
			if (isSame) {
				caret = { anchor: selection.anchor, head: selection.head, after: tr.steps.length };
			}
		}
		if (caret != null) {
			const later = tr.mapping.slice(caret.after);
			tr.setSelection(TextSelection.create(tr.doc, later.map(caret.anchor), later.map(caret.head)));
		}
		// What arrived from outside the app shows for a moment where it stands, unless it fills a page that was empty
		if (isOutside && !isBlank) {
			markArrived(tr, arrived);
		}
		if (tr.doc.childCount === 0) {
			tr.insert(0, emptyBlock(this.options.registry.defaultBlock.id));
		}
		const now = this.applyPlaced(state, step != null ? step(tr, oldText, text) : tr).doc;
		for (const pos of pristine) {
			const node = now.nodeAt(tr.mapping.map(pos, 1));
			if (node != null) {
				source.rememberAll(node);
			}
		}
		if (plan.conflicts > anchored) {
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
	 * What a paste makes, first match first:
	 *
	 * - files are saved beside the page and become blocks
	 * - in code, the plain text
	 * - a page's Copy link becomes a link to the page, as a Notion page link does
	 * - a web address alone links the selected text, or goes in as a link
	 * - in a table cell, copied cells as cells, else the plain text on one line
	 * - cells or text copied in this window, with everything they had
	 * - Markdown as a page's file has it, from Kioku's copied blocks or from Notion
	 * - a web page's HTML, as blocks with its headings, lists, quotes, code, tables and formatting
	 * - plain text with more than one line, or a block's syntax, as Markdown, whose list items other apps' bullets are too
	 *
	 * Markdown is read by the engine, as the file would be, and HTML by `htmlToBlocks`. Blocks go in place of an empty
	 * line, else below the caret's block, and a single paragraph goes into the line at the caret. Any other plain text
	 * goes in as it reads.
	 */
	private paste(view: EditorView, event: ClipboardEvent): boolean {
		const data = event.clipboardData;
		const files = this.filesOf(data);
		if (files.length > 0) {
			event.preventDefault();
			void this.insertFiles(files, view.state.selection.from);
			return true;
		}
		const { selection } = view.state;
		const parent = selection.$from.parent.type.name;
		if (data == null || parent === 'code_text') {
			return false;
		}
		const text = data.getData('text/plain');
		const html = data.getData('text/html');
		const linked = /^\S+$/.test(text.trim())
			? (this.options.linkForUrl?.(text.trim()) ?? null)
			: null;
		const link = linked != null ? linkTo(linked) : null;
		if (link != null) {
			event.preventDefault();
			view.dispatch(
				view.state.tr.replaceSelectionWith(nodeType('wiki_link').create(link)).scrollIntoView()
			);
			return true;
		}
		const address = webAddress(text);
		if (address != null) {
			event.preventDefault();
			// Over selected text it links the text, and a table's cell holds no blocks
			const canOffer =
				selection.empty && isTextLine(selection.$from.parent) && parent !== 'table_cell';
			const from = view.state.selection.from;
			view.dispatch(pasteAddress(view.state, address).scrollIntoView());
			if (canOffer && /^https?:\/\//i.test(address)) {
				this.options.onPasteUrl?.(from, view.state.selection.from, address);
			}
			return true;
		}
		const own = ownCopy(data);
		const blocks =
			own == null && html !== '' && !isPageMarkdown(data)
				? htmlToBlocks(html, this.options.registry)
				: closedBlocks(own);
		// In a cell, copied cells go in cell by cell, and text as it reads, its lines joined by spaces; Shift+Enter is
		// what breaks a cell's line
		if (parent === 'table_cell') {
			event.preventDefault();
			const only = blocks.length === 1 ? blocks[0]?.firstChild : null;
			const cells = only?.type.name === 'table' ? pasteCells(view.state, only) : null;
			view.dispatch(
				cells ?? view.state.tr.insertText(text.trim().replace(/\s*\n\s*/g, ' ')).scrollIntoView()
			);
			return true;
		}
		if (blocks.length > 0) {
			event.preventDefault();
			this.pasteBlocks(view, blocks);
			return true;
		}
		if (own != null) {
			event.preventDefault();
			view.dispatch(view.state.tr.replaceSelection(own).scrollIntoView());
			return true;
		}
		// A page link alone, such as a copied link to a block, goes in as a link, and an embed alone, a synced block's
		// copy, as its block
		const isBlocks =
			text.trim().includes('\n') ||
			BLOCK_START.test(text.trim()) ||
			LINK_ALONE.test(text.trim()) ||
			isBullet(text);
		const isMarkdown = isPageMarkdown(data);
		if (!isBlocks && !(isMarkdown && text !== '')) {
			return false;
		}
		event.preventDefault();
		void this.pasteMarkdown(isMarkdown ? text : bulletsAsMarkdown(text));
		return true;
	}

	/**
	 * The page's text as the crate reads it, with `leading_heading` only while that heading is the page's title. The
	 * editor holds only the text after the frontmatter, and the crate reports a leading level-1 heading either way,
	 * so whether it is the title comes from `isHeadingTitle` (the format's COMPATIBILITY, "Titles").
	 */
	private async parse(text: string): Promise<TMdDocument> {
		const document = await this.options.host.parse(text);
		if (this.options.isHeadingTitle?.() === true) {
			return document;
		}
		const { leading_heading: _heading, ...rest } = document;
		return rest;
	}

	private async pasteMarkdown(text: string): Promise<void> {
		const document = await this.options.host.parse(text);
		const current = this.view;
		if (current == null) {
			return;
		}
		// Read without spans: pasted blocks are new to the page
		const pasted = readDocument(document, text, this.options.registry, -1);
		const blocks: Node[] = [];
		pasted.forEach((block) => blocks.push(block));
		this.pasteBlocks(current, blocks);
	}

	/** Pasted blocks in place of an empty line, else below the caret's block; a single paragraph into the line */
	private pasteBlocks(current: EditorView, blocks: readonly Node[]): void {
		const tr = current.state.tr;
		const only = blocks.length === 1 ? blocks[0] : null;
		const isParagraph =
			only != null &&
			this.options.registry.isDefault(blockAttrs(only).kind) &&
			only.childCount === 1;
		if (isParagraph && isTextLine(tr.selection.$from.parent)) {
			const line = only.firstChild?.content ?? Fragment.empty;
			current.dispatch(tr.replaceSelection(new Slice(line, 0, 0)).scrollIntoView());
			return;
		}
		if (!tr.selection.empty) {
			tr.deleteSelection();
		}
		if (insertBlocks(tr, tr.selection.from, blocks)) {
			current.dispatch(tr.scrollIntoView());
		}
	}

	/** Files dropped from outside the app, such as from Finder, are saved beside the page and go in where they fall */
	private dropFiles(view: EditorView, event: DragEvent): boolean {
		const files = this.filesOf(event.dataTransfer);
		if (!files.length) {
			return false;
		}
		event.preventDefault();
		void this.insertFiles(files, { x: event.clientX, y: event.clientY });
		return true;
	}

	/**
	 * The files of a paste or a drop that make blocks, each with the first block whose `files.accept` takes it, as an
	 * image's takes a photo and a file's a PDF; none where files can't be saved
	 */
	private filesOf(data: DataTransfer | null): TAcceptedFile[] {
		if (this.options.addFile == null) {
			return [];
		}
		return clipboardFiles(data).flatMap((file) => {
			const spec = this.options.registry.specs.find(
				(s) => s.files != null && isAccepted(file, s.files.accept)
			);
			return spec != null ? [{ file, spec }] : [];
		});
	}

	/**
	 * Saves files through `addFile` and inserts a block for each at `place`, in their order: where the drop line
	 * shows at a drop's point once they are saved, else below the block at a position, in place of an empty line. A file
	 * refused, as one too large for the backup is, makes no block, and one that fails to save is told without
	 * holding up the others.
	 */
	private async insertFiles(
		files: readonly TAcceptedFile[],
		place: number | { x: number; y: number }
	): Promise<void> {
		const addFile = this.options.addFile;
		if (addFile == null) {
			return;
		}
		const saved = await Promise.allSettled(files.map(({ file }) => addFile(file)));
		const view = this.view;
		if (view == null || this.isDisposed) {
			return;
		}
		const blocks = files.flatMap(({ spec }, i) => {
			const result = saved[i];
			if (result?.status === 'rejected') {
				(this.options.onFileError ?? ((_, error) => this.options.onError(error)))(
					files[i]?.file.name ?? 'the file',
					result.reason
				);
			}
			const src = result?.status === 'fulfilled' ? result.value : null;
			return src != null ? [newBlock(spec, fileAttrs(spec, src))] : [];
		});
		if (blocks.length === 0) {
			return;
		}
		const tr = view.state.tr;
		const target = typeof place === 'number' ? null : this.options.dropTarget?.(place.x, place.y);
		if (target != null) {
			const { to } = insertAt(tr, target, blocks);
			view.dispatch(tr.setSelection(Selection.near(tr.doc.resolve(to), -1)).scrollIntoView());
			return;
		}
		const at =
			typeof place === 'number'
				? place
				: (view.posAtCoords({ left: place.x, top: place.y })?.pos ?? view.state.selection.from);
		if (insertBlocks(tr, Math.min(at, tr.doc.content.size), blocks)) {
			view.dispatch(tr.scrollIntoView());
		}
	}

	// MARK: - Focus

	/**
	 * Focuses the editor with the caret at `at`: a text line at the top, the page's first block when that is an empty
	 * one or a new one above it, as Enter in Notion's title makes; `top`, the start of the first block as it is; the
	 * end; or `offset` characters into the text block at `pos` reading `text`, else the first reading `text`. `null`
	 * keeps the selection. `typed`, keys held meanwhile, is typed there as if pressed, a `\n` as Enter; with
	 * `isCaretBefore` it is text put there as it reads with the caret before it, as the rest of a title split by Enter.
	 */
	focus(at: TFocusAt | null, typed = '', isCaretBefore = false): void {
		const view = this.view;
		if (view == null) {
			return;
		}
		const { tr } = view.state;
		if (at === 'start') {
			const first = tr.doc.firstChild;
			const isEmptyText =
				first != null &&
				this.options.registry.isDefault(first.attrs['kind']) &&
				first.childCount === 1 &&
				first.firstChild?.type.name === 'line' &&
				first.firstChild.content.size === 0;
			if (!isEmptyText) {
				tr.insert(0, emptyBlock(this.options.registry.defaultBlock.id));
			}
			// Inside the first block, then inside its line
			view.dispatch(tr.setSelection(TextSelection.create(tr.doc, 2)).scrollIntoView());
		} else if (at === 'top') {
			view.dispatch(tr.setSelection(Selection.atStart(tr.doc)).scrollIntoView());
		} else if (at === 'end') {
			view.dispatch(tr.setSelection(Selection.atEnd(tr.doc)));
		} else if (at != null) {
			const pos = caretPos(view.state.doc, at) ?? textPos(view.state.doc, at.text, at.offset);
			if (pos != null) {
				view.dispatch(tr.setSelection(TextSelection.create(tr.doc, pos)).scrollIntoView());
			}
		}
		if (typed !== '' && isCaretBefore) {
			// Text moved here rather than typed, which stays as it reads
			const from = view.state.selection.from;
			const typing = view.state.tr.insertText(typed);
			view.dispatch(typing.setSelection(TextSelection.create(typing.doc, from)).scrollIntoView());
		} else if (typed !== '') {
			view.focus();
			this.type(view, typed);
		}
		view.focus();
	}

	/*
	 * Types keys held while the page wasn't ready as if they were pressed now: each character through the text input
	 * handlers, so Markdown shortcuts such as `## ` and the `/` menu apply, and each `\n` as Enter through the key
	 * handlers, which also pick a `/` menu entry
	 */
	private type(view: EditorView, typed: string): void {
		for (const char of typed) {
			if (char === '\n') {
				const enter = new KeyboardEvent('keydown', {
					key: 'Enter',
					bubbles: true,
					cancelable: true
				});
				const isHandled =
					view.someProp('handleDOMEvents', (handlers) => handlers.keydown?.(view, enter)) ===
						true || view.someProp('handleKeyDown', (handle) => handle(view, enter)) === true;
				if (!isHandled) {
					view.dispatch(view.state.tr.split(view.state.selection.from).scrollIntoView());
				}
				continue;
			}
			const { from, to } = view.state.selection;
			const insert = (): Transaction => view.state.tr.insertText(char, from, to);
			const isHandled = view.someProp('handleTextInput', (handle) =>
				handle(view, from, to, char, insert)
			);
			if (isHandled !== true) {
				view.dispatch(insert().scrollIntoView());
			}
		}
	}

	/**
	 * Where the caret is while the editor has focus, for `focus` to put it back in the same page read again. An empty
	 * text line at the top, which the file keeps only above other blocks, is `start`.
	 */
	caret(): Exclude<TFocusAt, 'end' | 'top'> | null {
		const view = this.view;
		if (view == null || !view.hasFocus()) {
			return null;
		}
		const { $from, empty } = view.state.selection;
		if (!empty || !$from.parent.isTextblock) {
			return null;
		}
		const block = $from.depth >= 2 ? $from.node(1) : null;
		const isEmptyTop =
			$from.index(0) === 0 &&
			$from.depth === 2 &&
			block != null &&
			this.options.registry.isDefault(block.attrs['kind']) &&
			block.childCount === 1 &&
			$from.parent.content.size === 0;
		if (isEmptyTop) {
			return 'start';
		}
		return { text: $from.parent.textContent, offset: $from.parentOffset, pos: $from.pos };
	}

	/** Shows the editable state again, after `isReadOnly` changed */
	refresh(): void {
		this.view?.setProps({});
	}

	// MARK: - Outline

	/**
	 * The page's headings as the editor holds them now, typing included: the same array while no heading's level, text
	 * or order changes, see `PageOutline`
	 */
	outline(): readonly TOutlineHeading[] {
		return this.state != null ? this.pageOutline.read(this.state.doc) : [];
	}

	/** Calls `listener` after every change of `outline`, not of the rest of the page; returns what stops it */
	onOutlineChange(listener: () => void): () => void {
		if (!this.outlineListeners.size) {
			this.toldOutline = this.outline();
		}
		this.outlineListeners.add(listener);
		return () => void this.outlineListeners.delete(listener);
	}

	/** The element of the heading at `index` of `outline` */
	headingElement(index: number): HTMLElement | null {
		const pos = this.headingPos(index);
		return pos != null ? this.blockElement(pos) : null;
	}

	/** Shows the heading at `index` of `outline`, see `reveal` */
	revealHeading(index: number): void {
		const pos = this.headingPos(index);
		if (pos != null) {
			this.reveal(pos);
		}
	}

	private headingPos(index: number): number | null {
		return this.state != null
			? (this.pageOutline.positionsIn(this.state.doc)[index] ?? null)
			: null;
	}

	// Tells the outline's listeners when a change of the document changed the headings
	private tellOutline(): void {
		if (!this.outlineListeners.size) {
			return;
		}
		const headings = this.outline();
		if (headings !== this.toldOutline) {
			this.toldOutline = headings;
			this.outlineListeners.forEach((listener) => listener());
		}
	}

	/** How many words the page's text has as the editor holds it now */
	words(): number {
		return this.state != null ? wordCount(this.state.doc) : 0;
	}

	/** Calls `listener` after every change of the document: typing, a save's answer or an outside change */
	onDocChange(listener: () => void): () => void {
		this.docListeners.add(listener);
		return () => void this.docListeners.delete(listener);
	}

	/** The element a block at `pos` is drawn as, such as a heading `outline` lists */
	blockElement(pos: number): HTMLElement | null {
		const node = this.view?.nodeDOM(pos);
		return node instanceof HTMLElement ? node : null;
	}

	/**
	 * Shows the block at `pos`, such as a heading picked in Contents: opens the toggles it is in, then scrolls its
	 * scrolling parent smoothly so the block sits `offset` pixels under that parent's top. The caret and the focus stay
	 * where they are, as in Notion.
	 */
	reveal(pos: number, offset = 24): void {
		const view = this.view;
		if (view == null || pos < 0 || pos >= view.state.doc.content.size) {
			return;
		}
		const $pos = view.state.doc.resolve(pos);
		const closed: number[] = [];
		for (let depth = $pos.depth; depth >= 1; depth--) {
			const node = $pos.node(depth);
			const at = $pos.before(depth);
			if (
				node.type.name === 'block' &&
				isClosed(view.state, { pos: at, node }, this.options.registry)
			) {
				closed.push(at);
			}
		}
		if (closed.length > 0) {
			view.dispatch(setOpen(view.state.tr, closed, true));
		}
		const element = this.blockElement(pos);
		const scroller = element != null ? scrollParent(element) : null;
		if (element == null || scroller == null) {
			return;
		}
		const top =
			scroller.scrollTop +
			element.getBoundingClientRect().top -
			scroller.getBoundingClientRect().top -
			offset;
		scroller.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
	}

	/** The engine's Markdown for blocks, written over the page as last saved */
	async writeBlocks(nodes: readonly Node[]): Promise<string> {
		const doc = nodeType('doc').create(null, nodes);
		const save = this.source.write(doc, false);
		const edit = { blocks: save.edit.blocks };
		const output = await this.options.host.serialize(edit, save.original, true);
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
		return from <= to ? sliceBytes(this.source.text, from, to) : null;
	}

	/** Where a block is in the page's text as last saved, `null` for one not saved yet */
	placeOf(node: Node): TBlockPlace | null {
		const span = spanAt(node, this.source.rev);
		return span != null ? { span, text: this.source.text } : null;
	}

	/**
	 * Where runs of blocks, each by its blocks' positions, are in the page's text once every change is saved: of each
	 * run the first and the last block the text holds, so not an empty line at an end. A save moves no block, so the
	 * positions hold through it.
	 */
	async placesAt(runs: readonly (readonly number[])[]): Promise<TBlockPlace[]> {
		await this.settle();
		const doc = this.state?.doc;
		return runs.flatMap((positions) => {
			const places = positions.flatMap((pos) => {
				const node = doc != null && pos < doc.content.size ? doc.nodeAt(pos) : null;
				const place = node?.type.name === 'block' ? this.placeOf(node) : null;
				return place != null ? [place] : [];
			});
			const first = places[0];
			const last = places.at(-1);
			return first != null && last != null ? [first, last] : [];
		});
	}

	/**
	 * Selects the block anchored `anchor`, compared without case, and scrolls to it, opening the toggles it is in, as a
	 * link to the block opens it; `false` when the page has no such block
	 */
	revealAnchor(anchor: string): boolean {
		const view = this.view;
		if (view == null) {
			return false;
		}
		const wanted = anchor.toLowerCase();
		let found: number | null = null;
		view.state.doc.descendants((node, pos) => {
			if (found != null || node.type.name !== 'block') {
				return found == null && node.type.name !== 'line';
			}
			if (blockAttrs(node).anchor?.toLowerCase() === wanted) {
				found = pos;
				return false;
			}
			return true;
		});
		if (found == null) {
			return false;
		}
		this.reveal(found, 96);
		const node = view.state.doc.nodeAt(found);
		if (node != null) {
			const tr = view.state.tr.setSelection(NodeSelection.create(view.state.doc, found));
			view.dispatch(tr);
		}
		return true;
	}

	/** The lines, counted from 1, that blocks take in the page as last saved */
	linesOf(nodes: readonly Node[]): { text: string; from: number; to: number } | null {
		const bytes = this.bytesOf(nodes);
		const first = nodes[0];
		if (bytes == null || first == null) {
			return null;
		}
		const start = (first.attrs['span'] as [number, number])[0];
		const from = sliceBytes(this.source.text, 0, start).split('\n').length;
		return { text: this.source.text, from, to: from + bytes.split('\n').length - 1 };
	}
}

/**
 * Marks the transaction `receiveStep` takes its text in as a step of the history, given the text held before it and
 * the one it takes, which is the page read again when the text asked for came while the editor saved other typing
 */
export type TStepMark = (tr: Transaction, before: string, after: string) => Transaction;

/**
 * What became of a text `receive` took:
 *
 * - `applied`: the editor shows it, with the person's typing since the last save kept.
 * - `unchanged`: the editor had it already.
 * - `conflict`: applied, except where the person changed the same blocks since the last save, which stay as typed.
 *   The caller writes the next save from the text it had before this one, so the save merges with it and the typing
 *   takes those lines, as `save_page` does (answering `replaced`).
 * - `stale`: not applied, since the editor reported text the caller hadn't written when it read the file. The caller
 *   writes it and reads again.
 */
export type TReceived = 'applied' | 'unchanged' | 'conflict' | 'stale';

export interface TKernelEditorOptions {
	registry: BlockRegistry;
	host: TMarkdownHost;
	/** What the page's open toggles are kept by on this device, `null` to keep none, as for a part in review */
	rememberAs: string | null;
	label: string;
	/** The chrome's plugins, which handle keys before the editor's own */
	plugins: Plugin[];
	isReadOnly: () => boolean;
	/**
	 * Whether the text's leading level-1 heading is the page's title, as on a page without `title:`, which the page
	 * shows as its title instead of as a block (the format's COMPATIBILITY, "Titles"). Rust decides it,
	 * `PageFile.isHeadingTitle`; left out or false, a leading heading is a block like any other, so a part of a page,
	 * such as a review's section past the body's start or a card's start, never loses its first heading.
	 */
	isHeadingTitle?: () => boolean;
	/** Hands the caret to the page's title, see `TKeysEnv` */
	onLeaveTop?: () => boolean;
	onChange: (text: string) => void;
	/**
	 * The page's text after a change Rust wrote in it, which `receiveStep` took as a step, so the file holds it
	 * already; left out, `onChange` gets it as a save
	 */
	onWritten?: (text: string) => void;
	/** A save wrote a block as plain text, which the engine refused to write as it is, and the one before didn't */
	onSavedPlain?: () => void;
	/**
	 * The engine refused a save again after the editor recovered from a refusal; the edits wait until the next change
	 * or `settle` saves them
	 */
	onSaveRefused: (error: unknown) => void;
	/** A file pasted or dropped into the page couldn't be added, unless `onFileError` takes it */
	onError: (error: unknown) => void;
	/**
	 * The page's text on disk, without its frontmatter, once every text `onChange` reported is written, for a save to
	 * recover from a refusal against; `null` when it can't be read. Left out, the text the editor last read or saved
	 * stands in.
	 */
	readText?: () => Promise<string | null>;
	/** A file pasted or dropped into the page, called `name`, couldn't be saved */
	onFileError?: (name: string, error: unknown) => void;
	/**
	 * Saves a file pasted or dropped into the page beside it and answers how the page links it, such as
	 * `Trip/photo.png`; left out, files can't be pasted
	 */
	addFile?: (file: File) => Promise<string | null>;
	/** Where files dropped at a point land, as the chrome's drop line shows; left out, below the block there */
	dropTarget?: (x: number, y: number) => TDropTarget | null;
	/**
	 * A web address was pasted alone on an empty line and went in as a link from `from` to `to`, which the chrome's
	 * paste menu offers to turn into a mention, a bookmark or an embed
	 */
	onPasteUrl?: (from: number, to: number, url: string) => void;
	/**
	 * The page link a pasted URL names, written as between `[[` and `]]`, such as a page's Copy link; `null` for a URL
	 * that names no page, which pastes as text
	 */
	linkForUrl?: (url: string) => string | null;
	/**
	 * Marks what changed against `before`, the page part's text before a change, for review: `mark` gets both
	 * documents without the editor's bookkeeping, so only what shows counts, and decorates the second
	 */
	changes?: { before: string; mark: (before: Node, after: Node) => Decoration[] };
	/** What block and inline views render with; left out, blocks show without their React parts */
	views?: {
		host: TBlockHost;
		portals: BlockPortals;
		imageUrl: (src: string) => string;
	};
}

/** The code a code block's colors are for: plain code only, not Mermaid's or an equation's source */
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

/** A pasted or dropped file and the block it makes */
interface TAcceptedFile {
	file: File;
	spec: TBlockDefinition;
}

/**
 * The files a paste or a drop carries, each with a name to save it under. An image copied from a screenshot or
 * another app may come only as an item, or without a name or extension, so it is named for its type, `image.png`,
 * as Notion names a pasted image.
 */
function clipboardFiles(data: DataTransfer | null): File[] {
	if (data == null) {
		return [];
	}
	const listed = Array.from(data.files);
	const files = listed.length
		? listed
		: Array.from(data.items).flatMap((item) => {
				const file = item.kind === 'file' ? item.getAsFile() : null;
				return file != null ? [file] : [];
			});
	return files.map((file) => {
		if (/\.[a-z\d]+$/i.test(file.name)) {
			return file;
		}
		const subtype = file.type.split('/')[1]?.replace(/\+.*$/, '').replace('jpeg', 'jpg') ?? '';
		const base = file.name !== '' ? file.name : file.type.startsWith('image/') ? 'image' : 'file';
		const name = subtype !== '' ? `${base}.${subtype}` : base;
		return new File([file], name, { type: file.type, lastModified: file.lastModified });
	});
}

/** Whether `accept`, as an `<input>`'s, takes a file: `image/*`, `application/pdf`, `.pdf`, or `*` for any */
function isAccepted(file: File, accept: string): boolean {
	const name = file.name.toLowerCase();
	const type = file.type.toLowerCase();
	return accept.split(',').some((part) => {
		const pattern = part.trim().toLowerCase();
		if (pattern === '*') {
			return true;
		}
		if (pattern.startsWith('.')) {
			return name.endsWith(pattern);
		}
		return pattern.endsWith('/*') ? type.startsWith(pattern.slice(0, -1)) : type === pattern;
	});
}

/**
 * Puts blocks in place of the empty line at `pos`, else below its block, with the caret after them. Returns `false`
 * when there is no block at `pos`.
 */
function insertBlocks(tr: Transaction, pos: number, blocks: readonly Node[]): boolean {
	const block = blockAround(tr.doc, pos);
	if (block == null) {
		return false;
	}
	const line = block.node.firstChild;
	const isEmptyLine =
		line?.type.name === 'line' && line.content.size === 0 && block.node.childCount === 1;
	const at = isEmptyLine ? block.pos : block.pos + block.node.nodeSize;
	tr.replaceWith(at, isEmptyLine ? block.pos + block.node.nodeSize : at, blocks);
	const end = at + blocks.reduce((sum, b) => sum + b.nodeSize, 0);
	tr.setSelection(Selection.near(tr.doc.resolve(end), -1));
	return true;
}

/**
 * A web address pasted alone: over selected text in one line it links the text, as in Notion; elsewhere it goes in
 * as a link, written as the address itself. The chrome's paste menu then offers a mention, a bookmark or an embed,
 * through `onPasteUrl`.
 */
function pasteAddress(state: EditorState, address: string): Transaction {
	const { selection } = state;
	const type = markType('link');
	const isOneLine = selection.$from.sameParent(selection.$to) && isTextLine(selection.$from.parent);
	if (!selection.empty && isOneLine) {
		return state.tr
			.removeMark(selection.from, selection.to, type)
			.addMark(selection.from, selection.to, type.create({ url: address }));
	}
	const marks = selection.$from.marks().filter((m) => m.type !== type && m.type.name !== 'origin');
	return state.tr.replaceSelectionWith(
		schema.text(address, [...marks, type.create({ url: address, autolink: true })]),
		false
	);
}

/** The blocks of a copied slice that holds them whole, as selected cells' does; none for a slice of text */
function closedBlocks(slice: Slice | null): Node[] {
	const blocks: Node[] = [];
	if (slice?.openStart === 0) {
		slice.content.forEach((node) => {
			if (node.type.name === 'block') {
				blocks.push(node);
			}
		});
	}
	return blocks;
}

// Text that starts a block other than a paragraph, which pastes as blocks even on one line
const BLOCK_START = /^(#{1,6} |[-*+] |\d+[.)] |> |:::|```|\$\$|---$)/;
// `[[page#^id]]` or `![[page#^id]]` and nothing else
const LINK_ALONE = /^!?\[\[[^\n\]]+\]\]$/;

/** The `performance` measure of each save, from writing the edit tree to placing the answer */
const SAVE_MEASURE = 'kioku-kernel-save';
const SAVE_EDITOR_MEASURE = 'kioku-kernel-save-editor';

// An outside change waits at most a minute, in checks 50 ms apart, for an IME to end its composition
const COMPOSING_CHECKS = 1200;

/**
 * Moves the spans of a block whose bytes moved unchanged to the next revision of the text, and those of everything in
 * it, as updates for one `AttrsStep`. Only spans of revision `from` move: a part with an older one, such as a block
 * undo brought back, stays written out rather than copied.
 */
/**
 * Whether `blocks` read as the run `was` does, the same nodes and text whatever their attributes, so every position
 * in one stands for the same place in the other
 */
/**
 * A block's text in `text` without its anchor, ` ^id` ending its lead line, as it read before Rust gave it the anchor;
 * `null` for a block without one
 */
function withoutAnchor(text: string, block: TMdBlock): string | null {
	const anchor = 'anchor' in block ? block.anchor : null;
	if (anchor == null) {
		return null;
	}
	const before = spanText(text, [block.span[0], anchor.span[0]]);
	if (!before.endsWith(' ')) {
		return null;
	}
	return before.slice(0, -1) + spanText(text, [anchor.span[1], block.span[1]]);
}

function readsTheSame(was: Fragment, blocks: readonly Node[]): boolean {
	const same = (a: Node, b: Node): boolean => {
		if (a.type !== b.type || a.childCount !== b.childCount) {
			return false;
		}
		if (a.isText) {
			return a.text === b.text;
		}
		for (let i = 0; i < a.childCount; i++) {
			if (!same(a.child(i), b.child(i))) {
				return false;
			}
		}
		return true;
	};
	return was.childCount === blocks.length && blocks.every((block, i) => same(was.child(i), block));
}

function shiftSpans(
	updates: Map<number, Record<string, unknown>>,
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
			updates.set(at, {
				...attrs,
				span: move(attrs['span']),
				rev,
				attrsOrigin: origin != null ? { ...origin, span: move(origin.span) } : null
			});
		} else if (SPANNED.has(child.type.name)) {
			updates.set(at, { ...attrs, span: move(attrs['span']), rev });
		}
	};
	update(pos, node);
	node.descendants((child, offset) => {
		update(pos + 1 + offset, child);
		return !isTextLine(child);
	});
}

/** The nearest ancestor that scrolls vertically, the page's scrolling panel in the app */
/** `at.pos` when it is still `at.offset` into a text block reading `at.text` */
function caretPos(doc: Node, at: { text: string; offset: number; pos?: number }): number | null {
	if (at.pos == null || at.pos > doc.content.size) {
		return null;
	}
	const $pos = doc.resolve(at.pos);
	const isSame =
		$pos.parent.isTextblock &&
		$pos.parent.textContent === at.text &&
		$pos.parentOffset === at.offset;
	return isSame ? at.pos : null;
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

/** The attributes of a block `spec` makes for a file saved as `src`: its path, and its name where the spec puts it */
function fileAttrs(spec: TBlockDefinition, src: string): TBlockAttrs {
	const nameAs = spec.files?.nameAs;
	return nameAs != null ? { src, [nameAs]: fileName(src) } : { src };
}
