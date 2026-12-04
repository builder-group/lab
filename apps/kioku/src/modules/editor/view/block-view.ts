import type { Node } from 'prosemirror-model';
import { NodeSelection, TextSelection } from 'prosemirror-state';
import type { Decoration, EditorView, NodeView } from 'prosemirror-view';
import { tellError } from '@/components';
import { blockAttrs } from '../model/schema';
import { blockFromUrl, flipCheck, removeRange } from '../ops/blocks';
import type { TBlockHost } from '../spec/host';
import { directiveName, isAnyDirective, type BlockRegistry } from '../spec/registry';
import {
	isTable,
	type TBlockAttrs,
	type TBlockDefinition,
	type TBlockPartProps,
	type TBlockPlace,
	type TBlockView,
	type TPageOutline,
	type TSetSourceOptions
} from '../spec/types';
import { toggleOpen } from '../state/view-state';
import { type BlockPortals, type TPortalContext, type TPortalHandle } from './BlockPortals';
import { TABLE_SOURCE_VIEW } from './TableSource';

/**
 * Every block's element: its lead left of the first line (a bullet, number, check box or triangle from its spec's
 * `view`, or its lead part, such as a callout's emoji), then its line or code and nested blocks, with the spec's
 * React parts around them: a header above, a preview below. It redraws only when what shows changes, so a save
 * updating a block's spans leaves the DOM, the caret and IME alone.
 */
export class BlockView implements NodeView {
	readonly dom: HTMLElement;
	readonly contentDOM: HTMLElement;
	private lead: HTMLElement | null = null;
	private shown: string;
	private parts: TParts | null = null;
	private decorations: readonly Decoration[];

	constructor(
		private node: Node,
		private readonly view: EditorView,
		private readonly getPos: () => number | undefined,
		private readonly env: TBlockViewEnv,
		decorations: readonly Decoration[]
	) {
		this.dom = document.createElement('div');
		this.contentDOM = document.createElement('div');
		this.contentDOM.className = 'kk-content';
		this.shown = '';
		this.decorations = decorations;
		this.render(decorations);
	}

	update(node: Node, decorations: readonly Decoration[]): boolean {
		if (node.type !== this.node.type) {
			return false;
		}
		// Another kind with other parts, such as code turned into Mermaid, gets a view of its own
		if (partsOf(this.env.registry, node) !== partsOf(this.env.registry, this.node)) {
			return false;
		}
		// A save moving the block's spans changes only bookkeeping, which shows nothing
		const isSameLook =
			node.attrs['kind'] === this.node.attrs['kind'] &&
			node.attrs['data'] === this.node.attrs['data'] &&
			node.attrs['extra'] === this.node.attrs['extra'] &&
			node.attrs['anchor'] === this.node.attrs['anchor'] &&
			node.childCount === this.node.childCount &&
			isSameFirst(node.firstChild, this.node.firstChild) &&
			sameDecorations(decorations, this.decorations);
		this.node = node;
		this.decorations = decorations;
		if (!isSameLook) {
			this.render(decorations);
		}
		return true;
	}

	destroy(): void {
		this.parts?.handles.forEach((handle) => handle.unmount());
		this.parts = null;
		this.leadHandle?.unmount();
		this.leadHandle = null;
	}

	/** Clicks on the lead and the parts act on the block; the editor never sees them, so the caret stays */
	stopEvent(event: Event): boolean {
		if (PASSED_EVENTS.has(event.type)) {
			return false;
		}
		return this.isChrome(event.target);
	}

	ignoreMutation(
		mutation: MutationRecord | { type: 'selection'; target: globalThis.Node }
	): boolean {
		// A column's width shown while its bar is dragged, before it is set
		const isWidth =
			mutation.type === 'attributes' &&
			mutation.target === this.dom &&
			mutation.attributeName === 'style';
		return isWidth || this.isChrome(mutation.target);
	}

	private isChrome(target: EventTarget | null): boolean {
		if (!(target instanceof globalThis.Node)) {
			return false;
		}
		const chrome = [this.lead, this.parts?.header, this.parts?.preview];
		return chrome.some((element) => element != null && element.contains(target));
	}

	private render(decorations: readonly Decoration[]): void {
		const attrs = blockAttrs(this.node);
		const spec = this.env.registry.get(attrs.kind);
		const isOpen = decorations.some((d) => (d.spec as { open?: boolean }).open === true);
		const hasChildren = this.node.childCount > 1;
		// A lead part draws the lead itself, as the callout's emoji
		const lead = spec?.view?.leadPart != null ? 'part' : (spec?.view?.lead ?? null);
		const isCells = isCellTable(this.node);
		const view = viewOf(spec, this.node);
		this.renderParts(view, decorations);
		const shown = JSON.stringify([
			attrs.kind,
			attrs.data,
			isOpen,
			hasChildren,
			attrs.extra.length,
			isCells,
			attrs.form['name']
		]);
		if (shown === this.shown) {
			return;
		}
		this.shown = shown;
		const dom = this.dom;
		const hasParts = view?.header != null || view?.preview != null;
		const className = isCells ? 'kk-table-block' : (view?.className ?? '');
		dom.className = ['kk-block', className, hasParts ? 'kk-stack' : ''].join(' ').trim();
		dom.dataset['kind'] = attrs.kind;
		setData(dom, 'type', view?.dataType ?? null);
		setData(dom, 'source', view?.source === 'popover' ? 'popover' : null);
		setData(dom, 'align', attrs.data['align'] || null);
		setData(dom, 'level', attrs.data['level']);
		// The name a frame of a block from elsewhere is labeled with, such as `acme-quiz@1`
		const isFrame = spec != null && isAnyDirective(spec);
		setData(dom, 'directive', isFrame ? directiveName(spec, attrs.form) : null);
		// Lists, to-dos and toggles sit closer to each other than other blocks, and a block's spacing depends on
		// whether its nested blocks show, see block-view.css
		const isList = lead != null && LIST_LEADS.has(lead) && attrs.data['level'] == null;
		setData(dom, 'list', isList ? '' : null);
		setData(dom, 'nested', hasChildren && (spec?.traits?.open == null || isOpen) ? '' : null);
		setData(dom, 'color', attrs.data['color'] || null);
		setData(dom, 'background', attrs.data['background'] || null);
		setData(dom, 'checked', isChecked(this.node, this.env.registry) ? '' : null);
		setData(dom, 'empty', hasChildren ? null : '');
		setData(dom, 'open', isOpen ? '' : null);
		// A column's share of its row
		const ratio = attrs.data['ratio'];
		if (spec?.traits?.layout === 'column' && typeof ratio === 'number') {
			dom.style.setProperty('--kk-width', String(ratio));
		} else {
			dom.style.removeProperty('--kk-width');
		}
		if (this.lead?.dataset['lead'] !== (lead ?? undefined)) {
			this.lead?.remove();
			this.lead = lead != null ? this.makeLead(lead) : null;
		}
		const children = [
			this.lead,
			this.parts?.header ?? null,
			this.contentDOM,
			this.parts?.preview ?? null
		].filter((child): child is HTMLElement => child != null);
		if (children.some((child, index) => dom.children[index] !== child)) {
			dom.replaceChildren(...children);
		}
		this.paintLead(isOpen);
	}

	// MARK: - Parts

	/** Mounts the spec's React parts once, and gives them the block's attributes and source as they change */
	private renderParts(view: TBlockView | undefined, decorations: readonly Decoration[]): void {
		const portals = this.env.portals;
		if (portals == null || view == null) {
			return;
		}
		const props = this.partProps(decorations);
		if (this.parts != null) {
			const { attrs, source, isSelected, anchor } = props;
			const last = this.parts.last;
			if (
				last.attrs !== attrs ||
				last.source !== source ||
				last.isSelected !== isSelected ||
				last.anchor !== anchor
			) {
				this.parts.last = { attrs, source, isSelected, anchor };
				this.parts.handles.forEach((handle) =>
					handle.update({ attrs, source, isSelected, anchor })
				);
				this.leadHandle?.update({ attrs, source, isSelected, anchor });
			}
			return;
		}
		const handles: THandle[] = [];
		const mount = (className: string, part: TBlockView['header']): HTMLElement | null => {
			if (part == null) {
				return null;
			}
			const element = document.createElement('div');
			element.className = className;
			element.contentEditable = 'false';
			handles.push(portals.mount(element, part, props));
			return element;
		};
		// The header's look is the block's, by its spec's `className`, such as `.kioku-code > .kk-header`
		const header = mount('kk-header', view.header);
		const preview = mount('kioku-source-preview', view.preview);
		// Clicking a source's preview, such as rendered math, edits its source
		preview?.addEventListener('mousedown', (event) => {
			const target = event.target as HTMLElement;
			const isSource = this.node.firstChild?.type.name === 'code_text';
			if (!isSource || event.button !== 0 || target.closest('button, a, input') != null) {
				return;
			}
			event.preventDefault();
			this.edit();
		});
		this.parts = {
			header,
			preview,
			handles,
			last: {
				attrs: props.attrs,
				source: props.source,
				isSelected: props.isSelected,
				anchor: props.anchor
			}
		};
	}

	private partProps(decorations: readonly Decoration[]): TOwnProps {
		return {
			attrs: blockAttrs(this.node).data,
			source: sourceOf(this.node),
			isSelected: decorations.some((d) => (d.spec as { selected?: boolean }).selected === true),
			setAttrs: (change) => this.setAttrs(change),
			setSource: (source, options) => this.setSource(source, options),
			remove: () => this.remove(),
			replaceFromUrl: (kind, url) => this.replaceFromUrl(kind, url),
			edit: () => this.edit(),
			select: () => this.select(),
			openMenu: (anchor) => this.openMenu(anchor),
			isNew: blockAttrs(this.node).span == null,
			imageUrl: (src) => this.env.imageUrl(src),
			outline: this.env.outline,
			anchor: blockAttrs(this.node).anchor,
			place: () => this.place()
		};
	}

	/** The block's place in the page's text once every change is saved; the view follows its node through the save */
	private async place(): Promise<readonly TBlockPlace[] | null> {
		await this.env.settle();
		const at = this.getPos() != null ? this.env.placeOf(this.node) : null;
		return at != null ? [at] : null;
	}

	private setAttrs(change: TBlockAttrs): void {
		const pos = this.getPos();
		if (pos == null || !this.view.editable) {
			return;
		}
		const attrs = blockAttrs(this.node);
		const data = { ...attrs.data, ...change };
		const spec = this.env.registry.get(attrs.kind);
		// The kind follows the data as a reload would read it, so a code block's language may make it Mermaid and an
		// image's file a video. Focus stays where the part has it, such as in its own popover's field.
		const kind = spec != null ? this.env.registry.claimWith(spec, data).id : attrs.kind;
		this.view.dispatch(this.view.state.tr.setNodeMarkup(pos, undefined, { ...attrs, kind, data }));
	}

	/** A settings block's new settings, such as a database view's YAML, or a block's new code */
	private setSource(source: string, options?: TSetSourceOptions): void {
		const pos = this.getPos();
		const first = this.node.firstChild;
		if (pos == null || first == null || !this.view.editable) {
			return;
		}
		const isUndone = options?.isUndone ?? true;
		if (first.type.name === 'code_text' && first.textContent !== source) {
			const content = source !== '' ? this.view.state.schema.text(source) : [];
			const tr = this.view.state.tr.replaceWith(pos + 2, pos + first.nodeSize, content);
			this.view.dispatch(isUndone ? tr : tr.setMeta('addToHistory', false));
			return;
		}
		if (first.type.name === 'atom' && first.attrs['text'] !== source) {
			const tr = this.view.state.tr.setNodeMarkup(pos + 1, undefined, { text: source });
			this.view.dispatch(isUndone ? tr : tr.setMeta('addToHistory', false));
		}
	}

	/** Selects the block in blue; the chrome reads a selected block node as its block selection */
	private select(): void {
		const pos = this.getPos();
		if (pos == null) {
			return;
		}
		if (!this.view.hasFocus()) {
			this.view.focus();
		}
		this.view.dispatch(
			this.view.state.tr.setSelection(NodeSelection.create(this.view.state.doc, pos))
		);
	}

	/** Asks the chrome for the block menu, as the gutter's handle does */
	private openMenu(anchor: HTMLElement): void {
		const pos = this.getPos();
		if (pos != null) {
			this.dom.dispatchEvent(
				new CustomEvent<TOpenMenu>(OPEN_MENU_EVENT, { bubbles: true, detail: { pos, anchor } })
			);
		}
	}

	private remove(): void {
		const pos = this.getPos();
		if (pos == null || !this.view.editable) {
			return;
		}
		const tr = this.view.state.tr;
		removeRange(tr, { from: pos, to: pos + this.node.nodeSize });
		this.view.dispatch(tr);
		this.view.focus();
	}

	private replaceFromUrl(kind: string, url: string): boolean {
		const pos = this.getPos();
		const spec = this.env.registry.get(kind);
		const host = this.env.host;
		if (pos == null || host == null || spec?.fromUrl?.label(url) == null || !this.view.editable) {
			return false;
		}
		// In place of the block as it is once its settings are written, unless it went meanwhile
		const node = this.node;
		void blockFromUrl(spec, url, host.settings).then(
			(block) => {
				const at = this.getPos();
				if (at == null || this.node !== node || !this.view.editable) {
					return;
				}
				const tr = this.view.state.tr.replaceWith(at, at + node.nodeSize, block);
				this.view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, at)));
				this.view.focus();
			},
			(error: unknown) => tellError("Couldn't make the block", error)
		);
		return true;
	}

	/** Puts the caret at the end of the block's code; a source edited in a popover is selected whole, as Notion's */
	private edit(): void {
		const pos = this.getPos();
		const first = this.node.firstChild;
		if (pos == null || first?.type.name !== 'code_text' || !this.view.editable) {
			return;
		}
		const end = pos + 1 + first.nodeSize - 1;
		const isPopover = this.env.registry.get(blockAttrs(this.node).kind)?.view?.source === 'popover';
		const { doc } = this.view.state;
		this.view.dispatch(
			this.view.state.tr.setSelection(TextSelection.create(doc, isPopover ? pos + 2 : end, end))
		);
		this.view.focus();
	}

	// MARK: - Lead

	private makeLead(lead: string): HTMLElement {
		const element = document.createElement(
			lead === 'triangle' || lead === 'checkbox' ? 'button' : 'span'
		);
		element.className = 'kk-lead';
		element.dataset['lead'] = lead;
		element.contentEditable = 'false';
		if (lead === 'resize') {
			element.setAttribute('role', 'separator');
			element.setAttribute('aria-orientation', 'vertical');
			element.setAttribute('aria-label', 'Resize columns');
			element.addEventListener('pointerdown', (event) =>
				this.resizeColumns(event as PointerEvent, element)
			);
		}
		if (element instanceof HTMLButtonElement) {
			element.type = 'button';
			element.addEventListener('mousedown', (e) => e.preventDefault());
			element.addEventListener('click', (e) => {
				e.preventDefault();
				this.act(lead);
			});
		}
		const part = this.env.registry.get(blockAttrs(this.node).kind)?.view?.leadPart;
		const portals = this.env.portals;
		if (part != null && portals != null) {
			element.dataset['part'] = '';
			const handle = portals.mount(element, part, this.partProps(this.decorations));
			this.leadHandle?.unmount();
			this.leadHandle = handle;
		}
		return element;
	}

	private leadHandle: THandle | null = null;

	/**
	 * Dragging a column's left bar shares the two columns' room anew, as Notion's: both show their new widths while
	 * dragged and are written as `{ratio=…}` shares when it ends, the pair's total kept
	 */
	private resizeColumns(event: PointerEvent, handle: HTMLElement): void {
		const pos = this.getPos();
		const previous = this.dom.previousElementSibling;
		if (
			pos == null ||
			event.button !== 0 ||
			!this.view.editable ||
			!(previous instanceof HTMLElement)
		) {
			return;
		}
		const $pos = this.view.state.doc.resolve(pos);
		const before = $pos.nodeBefore;
		if (before?.type.name !== 'block') {
			return;
		}
		event.preventDefault();
		event.stopPropagation();
		handle.setPointerCapture(event.pointerId);
		const share = (node: Node): number => {
			const value = blockAttrs(node).data['ratio'];
			return typeof value === 'number' && value > 0 ? value : 1;
		};
		const total = share(before) + share(this.node);
		const left = previous.getBoundingClientRect().width;
		const right = this.dom.getBoundingClientRect().width;
		const startX = event.clientX;
		const sharesAt = (x: number): [number, number] => {
			const moved = Math.max(-left + MIN_COLUMN, Math.min(right - MIN_COLUMN, x - startX));
			const first = Math.round(((left + moved) / (left + right)) * total * 100) / 100;
			return [first, Math.round((total - first) * 100) / 100];
		};
		const show = (x: number): void => {
			const [first, second] = sharesAt(x);
			previous.style.setProperty('--kk-width', String(first));
			this.dom.style.setProperty('--kk-width', String(second));
		};
		const onMove = (move: PointerEvent): void => show(move.clientX);
		const onUp = (up: PointerEvent): void => {
			handle.removeEventListener('pointermove', onMove);
			handle.removeEventListener('pointerup', onUp);
			const [first, second] = sharesAt(up.clientX);
			const at = this.getPos();
			if (at == null) {
				return;
			}
			const tr = this.view.state.tr;
			const set = (node: Node, nodePos: number, value: number): void => {
				const attrs = blockAttrs(node);
				// An even share is no ratio of its own
				const ratio = Math.abs(value - 1) < 0.01 ? undefined : value;
				tr.setNodeMarkup(nodePos, undefined, { ...attrs, data: { ...attrs.data, ratio } });
			};
			set(before, at - before.nodeSize, first);
			set(this.node, at, second);
			this.view.dispatch(tr);
		};
		handle.addEventListener('pointermove', onMove);
		handle.addEventListener('pointerup', onUp);
	}

	private paintLead(isOpen: boolean): void {
		const lead = this.lead;
		if (lead == null) {
			return;
		}
		switch (lead.dataset['lead']) {
			case 'triangle':
				lead.setAttribute('aria-label', isOpen ? 'Close toggle' : 'Open toggle');
				lead.setAttribute('aria-expanded', String(isOpen));
				break;
			case 'checkbox':
				lead.setAttribute('role', 'checkbox');
				lead.setAttribute('aria-checked', String(isChecked(this.node, this.env.registry)));
				lead.setAttribute('aria-label', 'Done');
				break;
			default:
				break;
		}
	}

	private act(lead: string): void {
		const pos = this.getPos();
		if (pos == null || !this.view.editable) {
			return;
		}
		const { state } = this.view;
		if (lead === 'triangle') {
			this.view.dispatch(toggleOpen(state.tr, pos));
		} else if (lead === 'checkbox') {
			const tr = state.tr;
			if (flipCheck(tr, { pos, node: this.node }, this.env.registry)) {
				this.view.dispatch(tr);
			}
		}
	}
}

/** Whether the attribute a block's `check` trait names is set, as a done to-do's */
function isChecked(node: Node, registry: BlockRegistry): boolean {
	const attrs = blockAttrs(node);
	const check = registry.get(attrs.kind)?.traits?.check;
	return check != null && attrs.data[check] === true;
}

/**
 * Whether `element`, drawn in a page's block, sits among another block's nested blocks, such as a callout's, a
 * toggle's, a list item's or a column's, rather than at the page's top level
 */
export function isNestedInBlock(element: Element): boolean {
	return element.closest('.kk-group') != null;
}

/** Sent from a block's element when one of its parts asks for its block menu, see `BlockChromeCx` */
export const OPEN_MENU_EVENT = 'kioku-open-block-menu';

export interface TOpenMenu {
	pos: number;
	anchor: HTMLElement;
}

/** What block views need besides the node: the specs, where React parts render, and how images load */
export interface TBlockViewEnv {
	registry: BlockRegistry;
	/** `null` where nothing renders React, as in unit tests */
	portals: BlockPortals | null;
	/** What blocks ask of the app, `null` where nothing renders React */
	host: TBlockHost | null;
	imageUrl: (src: string) => string;
	/** The page's headings, for parts that list them */
	outline: TPageOutline;
	/** Resolves once every change of the page is saved */
	settle: () => Promise<void>;
	/** Where a block is in the page's text as last saved, `null` for one not saved yet */
	placeOf: (node: Node) => TBlockPlace | null;
}

type TOwnProps = Omit<TBlockPartProps, keyof TPortalContext>;
type THandle = TPortalHandle<TOwnProps>;

interface TParts {
	header: HTMLElement | null;
	preview: HTMLElement | null;
	handles: THandle[];
	last: { attrs: TBlockAttrs; source: string; isSelected: boolean; anchor: string | null };
}

// A column is never dragged narrower than this
const MIN_COLUMN = 60;

// Hover still reaches the editor through the parts, so the block handle shows
const PASSED_EVENTS = new Set(['mousemove', 'mouseover', 'mouseout', 'mouseenter', 'mouseleave']);

/** The block's code, or a settings block's settings */
function sourceOf(node: Node): string {
	const first = node.firstChild;
	if (first?.type.name === 'code_text') {
		return first.textContent;
	}
	return first?.type.name === 'atom' ? String(first.attrs['text'] ?? '') : '';
}

/**
 * How a block shows around its content: as its spec's `view` says, apart from tables, whose views are the kernel's.
 * A table edited by its cells shows them, and one edited as its source shows the kernel's preview of it.
 */
export function viewOf(spec: TBlockDefinition | null, node: Node): TBlockView | undefined {
	if (isCellTable(node)) {
		return undefined;
	}
	return isTable(spec) ? TABLE_SOURCE_VIEW : spec?.view;
}

/** Which parts a block draws, so a view is made again when they change */
function partsOf(registry: BlockRegistry, node: Node): string {
	if (isCellTable(node)) {
		return 'cells';
	}
	const view = viewOf(registry.get(blockAttrs(node).kind), node);
	return view?.header != null || view?.preview != null || view?.leadPart != null
		? blockAttrs(node).kind
		: '';
}

/** Whether a block is a table edited by its cells, rather than a table edited as its source */
function isCellTable(node: Node): boolean {
	return node.firstChild?.type.name === 'table';
}

/**
 * Whether a block's first child shows the same: the same node, or a line or code whose only change is bookkeeping.
 * An atom's settings are attributes, so an atom must be the same node.
 */
function isSameFirst(a: Node | null, b: Node | null): boolean {
	if (a === b) {
		return true;
	}
	return a != null && b != null && a.type === b.type && !a.isLeaf && a.content === b.content;
}

/** Whether two sets of the block's decorations say the same to the view: open and selected */
function sameDecorations(a: readonly Decoration[], b: readonly Decoration[]): boolean {
	const flags = (list: readonly Decoration[]): string =>
		list
			.map((d) => {
				const spec = d.spec as { open?: boolean; selected?: boolean };
				return `${String(spec.open === true)}${String(spec.selected === true)}`;
			})
			.join();
	return a.length === b.length && flags(a) === flags(b);
}

/** The leads of the list family, which Notion spaces closer than other blocks */
const LIST_LEADS = new Set(['bullet', 'number', 'checkbox', 'triangle']);

function setData(dom: HTMLElement, key: string, value: unknown): void {
	if (value == null) {
		dom.removeAttribute(`data-${key}`);
	} else {
		dom.dataset[key] = String(value);
	}
}
