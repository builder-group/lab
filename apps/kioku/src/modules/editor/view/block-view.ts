import type { Node } from '@milkdown/kit/prose/model';
import type { Decoration, EditorView, NodeView } from '@milkdown/kit/prose/view';
import { calloutIcon } from '../../blocks';
import { blockAttrs } from '../model/schema';
import type { BlockRegistry } from '../spec/registry';
import { toggleOpen } from '../state/view-state';

/**
 * Every block's element: its lead left of the first line (a bullet, number, check box, triangle or emoji, from its
 * spec's `view`), then its line and nested blocks. It redraws only when what shows changes, so a save updating a
 * block's spans leaves the DOM, the caret and IME alone.
 */
export class BlockView implements NodeView {
	readonly dom: HTMLElement;
	readonly contentDOM: HTMLElement;
	private lead: HTMLElement | null = null;
	private shown: string;

	constructor(
		private node: Node,
		private readonly view: EditorView,
		private readonly getPos: () => number | undefined,
		private readonly registry: BlockRegistry,
		decorations: readonly Decoration[]
	) {
		this.dom = document.createElement('div');
		this.contentDOM = document.createElement('div');
		this.contentDOM.className = 'kk-content';
		this.shown = '';
		this.render(decorations);
	}

	update(node: Node, decorations: readonly Decoration[]): boolean {
		if (node.type !== this.node.type) {
			return false;
		}
		this.node = node;
		this.render(decorations);
		return true;
	}

	/** Clicks on the lead act on the block; the editor never sees them, so the caret stays where it was */
	stopEvent(event: Event): boolean {
		return (
			this.lead != null &&
			event.target instanceof globalThis.Node &&
			this.lead.contains(event.target)
		);
	}

	ignoreMutation(
		mutation: MutationRecord | { type: 'selection'; target: globalThis.Node }
	): boolean {
		return this.lead != null && this.lead.contains(mutation.target);
	}

	private render(decorations: readonly Decoration[]): void {
		const attrs = blockAttrs(this.node);
		const spec = this.registry.get(attrs.kind);
		const isOpen = decorations.some((d) => (d.spec as { open?: boolean }).open === true);
		const hasChildren = this.node.childCount > 1;
		const lead = spec?.view?.lead ?? null;
		const shown = JSON.stringify([attrs.kind, attrs.data, isOpen, hasChildren, attrs.extra.length]);
		if (shown === this.shown) {
			return;
		}
		this.shown = shown;
		const dom = this.dom;
		dom.className = ['kk-block', spec?.view?.className ?? ''].join(' ').trim();
		dom.dataset['kind'] = attrs.kind;
		setData(dom, 'level', attrs.data['level']);
		setData(dom, 'color', attrs.data['color'] || null);
		setData(dom, 'background', attrs.data['background'] || null);
		setData(dom, 'checked', attrs.data['checked'] === true ? '' : null);
		setData(dom, 'empty', hasChildren ? null : '');
		setData(dom, 'open', isOpen ? '' : null);
		if (this.lead?.dataset['lead'] !== (lead ?? undefined)) {
			this.lead?.remove();
			this.lead = lead != null ? this.makeLead(lead) : null;
			dom.replaceChildren(...(this.lead != null ? [this.lead] : []), this.contentDOM);
		} else if (!dom.contains(this.contentDOM)) {
			dom.append(this.contentDOM);
		}
		this.paintLead(isOpen);
	}

	private makeLead(lead: string): HTMLElement {
		const element = document.createElement(
			lead === 'triangle' || lead === 'checkbox' ? 'button' : 'span'
		);
		element.className = 'kk-lead';
		element.dataset['lead'] = lead;
		element.contentEditable = 'false';
		if (element instanceof HTMLButtonElement) {
			element.type = 'button';
			element.addEventListener('mousedown', (e) => e.preventDefault());
			element.addEventListener('click', (e) => {
				e.preventDefault();
				this.act(lead);
			});
		}
		return element;
	}

	private paintLead(isOpen: boolean): void {
		const lead = this.lead;
		if (lead == null) {
			return;
		}
		const data = blockAttrs(this.node).data;
		switch (lead.dataset['lead']) {
			case 'triangle':
				lead.setAttribute('aria-label', isOpen ? 'Close toggle' : 'Open toggle');
				lead.setAttribute('aria-expanded', String(isOpen));
				break;
			case 'checkbox':
				lead.setAttribute('role', 'checkbox');
				lead.setAttribute('aria-checked', String(data['checked'] === true));
				lead.setAttribute('aria-label', 'Done');
				break;
			case 'icon':
				lead.textContent = calloutIcon(data);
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
			const attrs = blockAttrs(this.node);
			this.view.dispatch(
				state.tr.setNodeMarkup(pos, undefined, {
					...attrs,
					data: { ...attrs.data, checked: attrs.data['checked'] !== true }
				})
			);
		}
	}
}

function setData(dom: HTMLElement, key: string, value: unknown): void {
	if (value == null) {
		dom.removeAttribute(`data-${key}`);
	} else {
		dom.dataset[key] = String(value);
	}
}
