import { Fragment, type Node } from 'prosemirror-model';
import { Selection, type Transaction } from 'prosemirror-state';
import { toasts } from '@/components';
import { errorMessage } from '@/lib';
import { blocksHtml, writeClipboard } from '../../clipboard/clipboard';
import { blockAttrs, linkOf, linkTo, nodeType } from '../../model/schema';
import {
	blockRange,
	duplicateRange,
	groupOf,
	newBlock,
	nextKind,
	rangeBlocks,
	removeRange,
	shiftRange,
	turnInto,
	type TBlock,
	type TBlockRange
} from '../../ops/blocks';
import { runBlockAction } from '../../spec/actions';
import { fenceWritten } from '../../spec/identity';
import { optionValue, settingChange, withOption, type TOptionValue } from '../../spec/options';
import { colorAttrs, shownColors, type BlockRegistry } from '../../spec/registry';
import type { TBlockAction, TBlockAttrs, TBlockDefinition, TBlockOption } from '../../spec/types';
import { rememberColor } from '../../state/last-color';
import { setOpen } from '../../state/view-state';
import { isLinkRow } from '../../view/decorations';
import type { MenuCatalog, TMenuEntry } from '../catalog';
import type { TBlockChromeEnv, TBlockChromeHost, TBlockEdit } from '../chrome-host';
import type { TColor, TColorAttrs } from '../colors';
import type { SlashMenuCx } from '../SlashMenuCx';
import type { TAttached } from './attached';
import type { BlockHistory } from './BlockHistory';
import { mapRun, setBlockSelection, type BlockSelection } from './BlockSelection';
import type { TBlockContext } from './context';

/**
 * What can be done to blocks, from the block menu, the gutter, the keys and the selection toolbar: what the menu shows
 * of them and its actions. An action on one of several selected runs acts on all of them, see
 * `BlockSelection.runsFor`. The block menu names blocks by the `/` menu's entries, matched by id. Copies hold the
 * blocks' Markdown as the file has it, and Move to and Turn into Page reach other pages through `host`, each one step
 * of the editor's history with what it changed there.
 */
export class BlockActions {
	private readonly attached: TAttached;
	private readonly registry: BlockRegistry;
	private readonly host: TBlockChromeHost;
	private readonly env: TBlockChromeEnv;
	private readonly selection: BlockSelection;
	private readonly history: BlockHistory;

	/** `menus` name the blocks as the `/` menu does, whose `slashMenu` Turn into a new block opens */
	constructor(
		context: TBlockContext,
		private readonly menus: MenuCatalog,
		private readonly slashMenu: SlashMenuCx
	) {
		({
			attached: this.attached,
			registry: this.registry,
			host: this.host,
			env: this.env,
			selection: this.selection,
			history: this.history
		} = context);
	}

	// MARK: - What the menu shows

	describe(range: TBlockRange): { block: TBlock; spec: TMenuEntry | null }[] {
		return this.selection.blocksOf(range).map((block) => ({ block, spec: this.menuSpec(block) }));
	}

	/** The block's own rows for the block menu, such as an image's Caption, when the range is one block */
	actionsOf(range: TBlockRange): TBlockAction[] {
		const only = this.onlyBlock(range);
		return only != null ? (this.registry.get(blockAttrs(only.node).kind)?.actions ?? []) : [];
	}

	/** Whether the block menu offers Copy link to block: for one block, where the page can give it an anchor */
	canCopyLink(range: TBlockRange): boolean {
		return this.env.references != null && this.onlyBlock(range) != null;
	}

	/** Whether the range is one simple table edited by cell, which Turn into database makes a database of */
	canTurnIntoDatabase(range: TBlockRange): boolean {
		const only = this.onlyBlock(range);
		return this.host.turnIntoDatabase != null && only?.node.firstChild?.type.name === 'table';
	}

	/** The block's options the block menu shows, those placed there, when the range is one block */
	optionsOf(range: TBlockRange): TBlockOption[] {
		const only = this.onlyBlock(range);
		const options = only != null ? this.registry.get(blockAttrs(only.node).kind)?.options : null;
		return (options ?? []).filter((option) => (option.place ?? 'menu') === 'menu');
	}

	/** The values of the block's options by key, those stored in a fence's YAML as the format reads it */
	async optionValues(range: TBlockRange): Promise<Record<string, TOptionValue>> {
		const only = this.onlyBlock(range);
		const options = this.optionsOf(range);
		if (only == null || !options.length) {
			return {};
		}
		const { data } = blockAttrs(only.node);
		const settings = options.some((option) => option.stored === 'setting')
			? await this.env.settings.read(settingsText(only.node))
			: null;
		return Object.fromEntries(
			options.map((option) => [option.key, optionValue(option, data, settings)])
		);
	}

	turnIntoTargets(range: TBlockRange): TMenuEntry[] {
		const blocks = this.selection.blocksOf(range);
		// Layouts, such as columns, hold blocks without a line of their own to turn
		const isText = blocks.every(
			(b) =>
				b.node.firstChild?.type.name !== 'atom' &&
				this.registry.get(blockAttrs(b.node).kind)?.traits?.layout == null
		);
		if (!isText) {
			return [];
		}
		const targets = this.menus.turnIntoTargets();
		// Notion's Page, after the headings, for one block on a page that can hold pages
		const page = this.menus.entries.find((entry) => entry.id === TURN_INTO_PAGE);
		if (blocks.length !== 1 || page == null || this.host.createPageFrom == null) {
			return targets;
		}
		const headings = targets.filter((entry) => /^h\d$/.test(entry.id)).length;
		const after = Math.max(1, targets.findIndex((entry) => /^h\d$/.test(entry.id)) + headings);
		return [...targets.slice(0, after), page, ...targets.slice(after)];
	}

	colorOf(range: TBlockRange): TColorAttrs | null {
		for (const block of this.selection.blocksOf(range)) {
			const attrs = blockAttrs(block.node);
			const spec = this.registry.get(attrs.kind);
			if (spec?.colors === true) {
				return shownColors(spec, attrs.data);
			}
		}
		return null;
	}

	lastEdit(range: TBlockRange): Promise<TBlockEdit | null> {
		return this.env.lastEdit(this.selection.blocksOf(range));
	}

	count(range: TBlockRange): { words: number; characters: number } {
		const text = this.selection.blocksOf(range).map((b) => b.node.textContent);
		return {
			words: text.reduce((sum, t) => sum + (t.match(/\S+/g)?.length ?? 0), 0),
			characters: text.reduce((sum, t) => sum + t.length, 0)
		};
	}

	// MARK: - Actions

	/** Has the block's parts carry out one of its actions; `false` when none did */
	runAction(range: TBlockRange, id: string): boolean {
		const dom = this.attached.view?.nodeDOM(range.from);
		return dom instanceof HTMLElement && runBlockAction(dom, id);
	}

	/**
	 * Notion's Copy link to block: gives the block an anchor, through the host, and copies the link to it,
	 * `[[page#^id]]`, which opens the page at the block
	 */
	async copyLink(range: TBlockRange): Promise<void> {
		const references = this.env.references;
		const block = this.onlyBlock(range);
		if (references == null || block == null) {
			return;
		}
		try {
			const anchor = await references.anchor(this.env.places([block]));
			references.copyLink({ anchor, isEmbed: false });
		} catch (error) {
			toasts.add({
				title: "Couldn't copy the link",
				description: errorMessage(error),
				type: 'error'
			});
		}
	}

	/** Runs the block's primary action, as an image's Full screen; `false` for a block without one or that refused */
	runPrimary(block: TBlock): boolean {
		const primary = this.registry.get(blockAttrs(block.node).kind)?.actions?.find((a) => a.primary);
		return primary != null && this.runAction(blockRange(block), primary.id);
	}

	/** Opens the page a line holding only a page link links to, `false` for any other block */
	openLinkRow(block: TBlock): boolean {
		const line = block.node.firstChild;
		if (
			!this.registry.isDefault(blockAttrs(block.node).kind) ||
			line?.type.name !== 'line' ||
			!isLinkRow(line)
		) {
			return false;
		}
		let value: string | null = null;
		line.forEach((child) => {
			if (child.type.name === 'wiki_link') {
				value = linkOf(child).target;
			}
		});
		if (value == null) {
			return false;
		}
		this.host.openLink(value);
		return true;
	}

	setColor(range: TBlockRange, key: 'color' | 'background', color: TColor): void {
		this.change(range, (tr, block) => {
			const attrs = blockAttrs(block.node);
			const spec = this.registry.get(attrs.kind);
			if (spec?.colors === true) {
				// Notion's choice: a text color or a background, never both; `default` clears both
				const value = color !== 'default' ? color : null;
				const data = {
					...attrs.data,
					...colorAttrs(spec, {
						color: key === 'color' ? value : null,
						background: key === 'background' ? value : null
					})
				};
				tr.setNodeMarkup(block.pos, undefined, { ...attrs, data });
			}
		});
		rememberColor(key, color);
	}

	/**
	 * Sets an option of the one block `range` holds: an attribute at once, or a key of the fence's YAML once the format
	 * has written it, while the block is still as it was
	 */
	setOption(range: TBlockRange, option: TBlockOption, value: TOptionValue): void {
		if (option.stored === 'attribute') {
			this.change(range, (tr, block) => {
				const attrs = blockAttrs(block.node);
				tr.setNodeMarkup(block.pos, undefined, {
					...attrs,
					data: withOption(attrs.data, option, value)
				});
			});
			return;
		}
		const only = this.onlyBlock(range);
		const spec = only != null ? this.registry.get(blockAttrs(only.node).kind) : null;
		const fence = spec != null ? fenceWritten(spec, null) : null;
		if (only == null || fence == null) {
			return;
		}
		this.env.settings
			.write(fence.name, settingsText(only.node), settingChange(option, value))
			.then((text) => {
				const view = this.attached.view;
				if (view?.state.doc.nodeAt(only.pos) === only.node) {
					view.dispatch(view.state.tr.setNodeMarkup(only.pos + 1, undefined, { text }));
				}
			})
			.catch((error: unknown) =>
				toasts.add({
					title: "Couldn't change the block",
					description: errorMessage(error),
					type: 'error'
				})
			);
	}

	/**
	 * The gutter's `+`: a block of the next kind below `block`, or above it, with the `/` menu open in it; on an empty
	 * text line, the `/` menu there
	 */
	addBlock(block: TBlock, isAbove: boolean): void {
		const view = this.attached.view;
		if (view == null) {
			return;
		}
		const isEmptyText =
			this.registry.isDefault(blockAttrs(block.node).kind) &&
			block.node.firstChild?.content.size === 0 &&
			block.node.childCount === 1;
		if (isEmptyText) {
			this.slashMenu.openAt(view, block.pos + 2);
			return;
		}
		const next = nextKind(this.registry, blockAttrs(block.node).kind);
		const made = newBlock(next.spec, next.attrs);
		const at = isAbove ? block.pos : block.pos + block.node.nodeSize;
		view.dispatch(view.state.tr.insert(at, made).scrollIntoView());
		this.slashMenu.openAt(view, at + 2);
	}

	turnInto(range: TBlockRange, spec: TMenuEntry): void {
		if (spec.id === TURN_INTO_PAGE) {
			void this.turnIntoPage(range);
			return;
		}
		const found = this.registry.slash(spec.id);
		if (found?.spec.traits?.synced === true) {
			void this.turnIntoSynced(range);
		} else if (found != null) {
			this.turnBlocks(range, found.spec, found.attrs);
		}
	}

	/**
	 * Notion's Turn into Synced block: the run's blocks go into one synced block, which the host writes with its
	 * anchor, as one step of the editor's history
	 */
	private async turnIntoSynced(range: TBlockRange): Promise<void> {
		const references = this.env.references;
		const doc = this.attached.view?.state.doc;
		const blocks = doc != null ? rangeBlocks(doc, range) : [];
		const first = blocks[0];
		const last = blocks.at(-1);
		if (references == null || first == null || last == null) {
			return;
		}
		try {
			await references.sync(this.env.places([first, last]));
		} catch (error) {
			toasts.add({
				title: "Couldn't turn the blocks into a synced block",
				description: errorMessage(error),
				type: 'error'
			});
		}
	}

	turnBlocks(range: TBlockRange, spec: TBlockDefinition, attrs: TBlockAttrs): void {
		const view = this.attached.view;
		if (view == null) {
			return;
		}
		const tr = view.state.tr;
		const turned = this.selection.runsFor(range).map((run) => {
			const from = tr.mapping.map(run.from);
			const blocks = rangeBlocks(tr.doc, { from, to: tr.mapping.map(run.to, -1) });
			// Bottom up, so the blocks above keep their positions
			for (const block of [...blocks].reverse()) {
				turnInto(tr, block.pos, spec, attrs, this.registry);
				if (spec.traits?.open?.whenNew === true) {
					setOpen(tr, [block.pos], true);
				}
			}
			return { from, to: endOfRun(tr, from, blocks.length) };
		});
		this.selection.dispatch(tr, turned);
	}

	duplicate(range: TBlockRange): void {
		const view = this.attached.view;
		if (view == null) {
			return;
		}
		const tr = view.state.tr;
		// Bottom up, each run's copies right after it; the copies above move the ones made below
		const made: { range: TBlockRange; steps: number }[] = [];
		for (const run of [...this.selection.runsFor(range)].reverse()) {
			made.push({ range: duplicateRange(tr, run), steps: tr.steps.length });
		}
		this.selection.dispatch(
			tr,
			made.reverse().map(({ range: copy, steps }) => mapRun(tr.mapping.slice(steps), copy))
		);
	}

	shift(range: TBlockRange, direction: -1 | 1): void {
		const view = this.attached.view;
		if (view == null) {
			return;
		}
		const tr = view.state.tr;
		const moved = shiftRange(tr, range, direction);
		if (moved != null) {
			this.selection.dispatch(tr, moved);
		}
	}

	remove(range: TBlockRange): void {
		const view = this.attached.view;
		if (view == null) {
			return;
		}
		// A synced block decides itself, so it can ask first while other pages show it
		const only = this.onlyBlock(range);
		const isSynced =
			only != null && this.registry.get(blockAttrs(only.node).kind)?.traits?.synced === true;
		if (isSynced && this.runAction(range, DELETE_ACTION)) {
			view.dispatch(setBlockSelection(view.state.tr, null));
			return;
		}
		const tr = view.state.tr;
		let at = range.from;
		for (const run of [...this.selection.runsFor(range)].reverse()) {
			at = removeRange(tr, run);
		}
		tr.setSelection(Selection.near(tr.doc.resolve(Math.min(at, tr.doc.content.size)), -1));
		setBlockSelection(tr, null);
		view.dispatch(tr.scrollIntoView());
		view.focus();
	}

	// MARK: - Markdown and other pages

	/** Copies the blocks as ⌘C does: their Markdown as text, and their HTML for apps that paste it formatted */
	copyAsMarkdown(range: TBlockRange): void {
		const html = blocksHtml(
			this.selection.blocksOf(range).map((b) => b.node),
			this.registry
		);
		writeClipboard(this.markdownOf(range), html).catch((error: unknown) =>
			toasts.add({ title: "Couldn't copy", description: errorMessage(error), type: 'error' })
		);
	}

	/**
	 * ⌘C and ⌘X, and Copy and Cut from the app menu, on selected blocks: their Markdown as the file has it, and their
	 * HTML for other apps; blocks changed since the last save are written by the engine first. `false` without
	 * selected blocks, for the editor's own copy.
	 */
	copySelected(event: ClipboardEvent | null, isCut: boolean): boolean {
		const range = this.selection.selected();
		const doc = this.attached.view?.state.doc;
		if (range == null || doc == null) {
			return false;
		}
		event?.preventDefault();
		const runs = this.selection.runsFor(range).map((run) => rangeBlocks(doc, run));
		const parts = runs.map((blocks) => this.env.bytesOf(blocks));
		const bytes = parts.every((part) => part != null) ? parts.join('\n\n') : null;
		const html = blocksHtml(
			runs.flat().map((b) => b.node),
			this.registry
		);
		if (bytes != null && event?.clipboardData != null) {
			event.clipboardData.setData('text/plain', bytes);
			event.clipboardData.setData('text/html', html);
		} else {
			writeClipboard(bytes ?? this.markdownOf(range), html).catch((error: unknown) =>
				toasts.add({ title: "Couldn't copy", description: errorMessage(error), type: 'error' })
			);
		}
		if (isCut) {
			this.remove(range);
		}
		return true;
	}

	/**
	 * Notion's Move to: every run of the blocks goes to the end of the page at `path`, in their order, with their
	 * anchors, and out of this one, as one step of the editor's history, whose undo, by ⌘Z or the toast, takes them out
	 * there and puts them back here
	 */
	async moveTo(range: TBlockRange, path: string): Promise<void> {
		const doc = this.attached.view?.state.doc;
		if (doc == null) {
			return;
		}
		// Each run by its first and last block
		const ends = this.selection.runsFor(range).flatMap((run) => {
			const blocks = rangeBlocks(doc, run);
			const first = blocks[0];
			const last = blocks.at(-1);
			return first != null && last != null ? [first, last] : [];
		});
		try {
			const moved = await this.host.moveTo(path, this.env.places(ends));
			await this.history.take(moved, { title: `Moved to ${moved.title}`, what: 'the move' });
		} catch (error) {
			toasts.add({
				title: "Couldn't move the blocks",
				description: errorMessage(error),
				type: 'error'
			});
		}
	}

	/**
	 * Notion's Turn into Page: the block's text becomes a new page's title and its nested blocks the page's text, and
	 * a link to the page takes the block's place. The page doesn't open. The turn is one step of the editor's history,
	 * whose undo, by ⌘Z or the toast, deletes the page and puts the block back.
	 */
	private async turnIntoPage(range: TBlockRange): Promise<void> {
		const view = this.attached.view;
		const create = this.host.createPageFrom;
		const block = this.selection.blocksOf(range)[0];
		if (view == null || create == null || block == null) {
			return;
		}
		const line = block.node.firstChild;
		const title = line?.type.name === 'line' ? line.textContent.trim() : '';
		const group = groupOf(block);
		const children =
			group != null
				? rangeBlocks(view.state.doc, {
						from: group.pos + 1,
						to: group.pos + group.node.nodeSize - 1
					})
				: [];
		try {
			const markdown = children.length > 0 ? await this.markdownOfBlocks(children) : '';
			const made = await create(title, markdown);
			// The block may have moved while the page was written, or taken new spans from a save, but must hold the same
			const at = this.attached.view === view ? sameBlockIn(view.state.doc, block) : null;
			if (at == null) {
				await made.undo();
				return;
			}
			const link = linkTo(made.link);
			if (link == null) {
				return;
			}
			const replacement = newBlock(
				this.registry.defaultBlock,
				{},
				Fragment.from(nodeType('wiki_link').create(link))
			);
			const tr = view.state.tr.replaceWith(at, at + block.node.nodeSize, replacement);
			// The caret after the link
			tr.setSelection(Selection.near(tr.doc.resolve(at + replacement.nodeSize), -1));
			this.history.dispatchTied(view, setBlockSelection(tr, null).scrollIntoView(), {
				change: made,
				title: 'Turned into a page',
				what: 'turning it into a page'
			});
		} catch (error) {
			toasts.add({
				title: "Couldn't turn it into a page",
				description: errorMessage(error),
				type: 'error'
			});
		}
	}

	/**
	 * Notion's Turn into database: the app makes a database inside the page of the table's rows, its first column
	 * their Name and the others text properties, and puts a view of it in the table's place, as one step of the
	 * editor's history, whose undo, by ⌘Z or the toast, deletes the database and puts the table back
	 */
	async turnIntoDatabase(range: TBlockRange): Promise<void> {
		const turn = this.host.turnIntoDatabase;
		const block = this.onlyBlock(range);
		if (turn == null || block == null) {
			return;
		}
		try {
			const change = await turn(this.env.places([block]));
			await this.history.take(change, {
				title: 'Turned into a database',
				what: 'turning it into a database'
			});
		} catch (error) {
			toasts.add({
				title: "Couldn't turn the table into a database",
				description: errorMessage(error),
				type: 'error'
			});
		}
	}

	/** The blocks' Markdown, each run's as the file has it, or written by the engine when it changed */
	private markdownOf(range: TBlockRange): Promise<string> {
		const doc = this.attached.view?.state.doc;
		const runs =
			doc != null ? this.selection.runsFor(range).map((run) => rangeBlocks(doc, run)) : [];
		return Promise.all(runs.map((blocks) => this.markdownOfBlocks(blocks))).then((parts) =>
			parts.join('\n\n')
		);
	}

	/** Blocks' Markdown: as the file has them, or written by the engine when they changed */
	private markdownOfBlocks(blocks: readonly TBlock[]): Promise<string> {
		const bytes = this.env.bytesOf(blocks);
		return bytes != null ? Promise.resolve(bytes) : this.env.writeBlocks(blocks);
	}

	/** Edits each block of the selection's runs in place, keeping their positions */
	private change(range: TBlockRange, edit: (tr: Transaction, block: TBlock) => void): void {
		const view = this.attached.view;
		if (view == null) {
			return;
		}
		const tr = view.state.tr;
		for (const block of this.selection.blocksOf(range)) {
			edit(tr, block);
		}
		this.selection.dispatch(tr, this.selection.runsFor(range));
	}

	private onlyBlock(range: TBlockRange): TBlock | null {
		const blocks = this.selection.blocksOf(range);
		return blocks.length === 1 ? (blocks[0] ?? null) : null;
	}

	private menuSpec(block: TBlock): TMenuEntry | null {
		const attrs = blockAttrs(block.node);
		const spec = this.registry.get(attrs.kind);
		return spec != null ? this.menus.entryOf(attrs.kind, attrs.data) : null;
	}
}

/** A fenced block's YAML, its atom's text */
function settingsText(block: Node): string {
	const first = block.firstChild;
	return first?.type.name === 'atom' ? String(first.attrs['text'] ?? '') : '';
}

/** The action a block with the `synced` trait hears for Delete, see `TBlockTraits.synced` */
const DELETE_ACTION = 'delete';

/** The `/` menu's Page, which Turn into offers too */
const TURN_INTO_PAGE = 'page';

function endOfRun(tr: Transaction, from: number, count: number): number {
	let pos = from;
	for (let i = 0; i < count; i++) {
		const node = tr.doc.nodeAt(pos);
		if (node == null) {
			break;
		}
		pos += node.nodeSize;
	}
	return pos;
}

/**
 * Where `block` stands in `doc` now: the same node, or at its old place a block of the same content, as a save leaves
 * it with new spans; `null` once it is gone or changed
 */
function sameBlockIn(doc: Node, block: TBlock): number | null {
	let found: number | null = null;
	doc.descendants((child, pos) => {
		if (found != null || child.isInline) {
			return false;
		}
		if (child === block.node) {
			found = pos;
			return false;
		}
		return !child.isTextblock;
	});
	if (found != null) {
		return found;
	}
	const there = block.pos < doc.content.size ? doc.nodeAt(block.pos) : null;
	const isSame =
		there?.type.name === 'block' &&
		blockAttrs(there).kind === blockAttrs(block.node).kind &&
		there.textContent === block.node.textContent;
	return isSame ? block.pos : null;
}
