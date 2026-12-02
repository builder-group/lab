import { InputRule, inputRules } from 'prosemirror-inputrules';
import type { Node } from 'prosemirror-model';
import { Plugin, PluginKey, TextSelection } from 'prosemirror-state';
import type { EditorView, NodeView } from 'prosemirror-view';
import { DateMention } from '../inline/DateMention';
import { InlineMath } from '../inline/InlineMath';
import { hasWrittenIcon, paintLinkIcon, wikiLinkLabel } from '../inline/link-icon';
import { isOpenable } from '../model/href';
import { nodeType, wikiValue } from '../model/schema';
import { type TBlockHost } from '../spec/host';
import { type BlockPortals } from './BlockPortals';

/*
 * The views of the editor's inline nodes: a page link with its page's icon, a date mention's chip that opens the date
 * picker, and an equation that opens its source. Clicking a link, or anywhere on a link row, opens the page, and
 * clicking a web link opens it in the browser.
 */

/** What inline views need: the app's links and icons, and where React parts render (`null` in unit tests) */
export interface TInlineViewEnv {
	host: TBlockHost;
	portals: BlockPortals | null;
}

export function inlineViews(
	env: TInlineViewEnv
): Record<string, (node: Node, view: EditorView, getPos: () => number | undefined) => NodeView> {
	return {
		wiki_link: (node, view, getPos) => wikiLinkView(node, view, getPos, env.host),
		date: (node, view, getPos) => dateView(node, view, getPos, env.portals),
		math_inline: (node, view, getPos) => mathView(node, view, getPos, env.portals)
	};
}

function wikiLinkView(
	initial: Node,
	view: EditorView,
	getPos: () => number | undefined,
	host: TBlockHost
): NodeView {
	const value = wikiValue(initial);
	const dom = document.createElement('a');
	dom.className = 'kioku-wikilink';
	dom.href = '#';
	dom.contentEditable = 'false';
	// Kept on the link itself, which the page's ⌘-click and middle click read to open it in a tab
	dom.dataset['type'] = 'wikilink';
	dom.dataset['value'] = value;
	const icon = document.createElement('span');
	icon.className = 'kioku-wikilink-icon icon-glyph';
	icon.setAttribute('aria-hidden', 'true');
	const label = document.createElement('span');
	label.className = 'kioku-wikilink-label';
	label.textContent = wikiLinkLabel(value);
	dom.append(icon, label);
	// Read as the link is drawn: an emoji typed before a link already there shows once the line is drawn again
	const isWritten = hasWrittenIcon(label.textContent, textBefore(view, getPos()));
	const isLabeled = wikiLinkLabel(value) !== wikiLinkLabel(value.split('|')[0] ?? '');
	const unwatch = host.watchLinkIcon(value, (next, title) => {
		paintLinkIcon(icon, next, isWritten);
		// A link without a label shows the title of the page it names, as Notion's do
		if (!isLabeled && title != null) {
			label.textContent = title;
		}
	});
	return {
		dom,
		// The value is the node's identity here, so another value gets a new view
		update: (next) => next.type === initial.type && wikiValue(next) === value,
		ignoreMutation: () => true,
		destroy: unwatch
	};
}

// The few characters of its line before an inline node at `pos`
function textBefore(view: EditorView, pos: number | undefined): string {
	if (pos == null || pos > view.state.doc.content.size) {
		return '';
	}
	const $pos = view.state.doc.resolve(pos);
	return $pos.parent.textBetween(
		Math.max(0, $pos.parentOffset - 8),
		$pos.parentOffset,
		undefined,
		' '
	);
}

function dateView(
	initial: Node,
	view: EditorView,
	getPos: () => number | undefined,
	portals: BlockPortals | null
): NodeView {
	let current = initial;
	const dom = document.createElement('span');
	dom.className = 'kioku-date-mention';
	dom.contentEditable = 'false';
	dom.dataset['type'] = 'date-mention';
	const value = (node: Node): string => String(node.attrs['value']);
	// Shown until the chip renders, which is once it comes near the visible part of the page
	if (portals == null || portals.isLazy) {
		dom.textContent = `@${value(initial)}`;
	}
	const portal = portals?.mount(dom, DateMention, {
		value: value(current),
		onChange: (next) => {
			const pos = getPos();
			if (pos == null) {
				return;
			}
			const tr =
				next == null
					? view.state.tr.delete(pos, pos + current.nodeSize)
					: view.state.tr.setNodeMarkup(pos, undefined, { ...current.attrs, value: next });
			// The caret after the mention, so typing goes on there once the picker closes
			const after = next == null ? pos : pos + current.nodeSize;
			view.dispatch(tr.setSelection(TextSelection.create(tr.doc, after)));
		},
		// The caret right after the mention, as in Notion, whatever closed the picker
		onClose: () => {
			const pos = getPos();
			if (pos != null && pos + current.nodeSize <= view.state.doc.content.size) {
				const { tr } = view.state;
				view.dispatch(tr.setSelection(TextSelection.create(tr.doc, pos + current.nodeSize)));
			}
			view.focus();
		}
	});
	return {
		dom,
		update: (next) => {
			if (next.type !== current.type) {
				return false;
			}
			current = next;
			portal?.update({ value: value(next) });
			return true;
		},
		stopEvent: (event) => event.type === 'mousedown',
		ignoreMutation: () => true,
		destroy: () => portal?.unmount()
	};
}

function mathView(
	initial: Node,
	view: EditorView,
	getPos: () => number | undefined,
	portals: BlockPortals | null
): NodeView {
	let current = initial;
	const dom = document.createElement('span');
	dom.className = 'kioku-math-inline';
	dom.contentEditable = 'false';
	const text = (node: Node): string => String(node.attrs['text']);
	if (portals == null || portals.isLazy) {
		dom.textContent = text(initial);
	}
	const portal = portals?.mount(dom, InlineMath, {
		value: text(current),
		onChange: (next) => {
			const pos = getPos();
			if (pos == null) {
				return;
			}
			const tr =
				next === ''
					? view.state.tr.delete(pos, pos + current.nodeSize)
					: view.state.tr.setNodeMarkup(pos, undefined, { ...current.attrs, text: next });
			const after = next === '' ? pos : pos + current.nodeSize;
			view.dispatch(tr.setSelection(TextSelection.create(tr.doc, after)));
			view.focus();
		}
	});
	return {
		dom,
		update: (next) => {
			if (next.type !== current.type) {
				return false;
			}
			current = next;
			portal?.update({ value: text(next) });
			return true;
		},
		stopEvent: (event) => event.type === 'mousedown',
		ignoreMutation: () => true,
		destroy: () => portal?.unmount()
	};
}

/**
 * Opens the page a clicked link points at, or the link of a clicked link row, and a clicked web link in the browser,
 * as Notion does. Pressing one never selects it or places the caret, so nothing flashes before it opens; Shift-click
 * places the caret in a web link's text, and arrow keys reach it too.
 */
export function linkClicks(
	openLink: (value: string) => void,
	openUrl: (url: string) => void
): Plugin {
	return new Plugin({
		key: new PluginKey('kioku-kernel-link-clicks'),
		props: {
			handleDOMEvents: {
				mousedown: (_view, event) => {
					const isPlain = event.button === 0 && !event.shiftKey;
					if (!isPlain || clickedLink(event.target) == null) {
						return false;
					}
					event.preventDefault();
					return true;
				},
				click: (_view, event) => {
					const link = clickedLink(event.target);
					if (link == null || event.shiftKey) {
						return false;
					}
					event.preventDefault();
					if (link.dataset['type'] === 'wikilink') {
						openLink(link.dataset['value'] ?? '');
					} else {
						openUrl(link.getAttribute('href') ?? '');
					}
					return true;
				}
			}
		}
	});
}

// A page link, a link row's link, or a web link that may open outside the app
function clickedLink(target: EventTarget | null): HTMLElement | null {
	if (!(target instanceof Element)) {
		return null;
	}
	const web = target.closest<HTMLElement>('a.kk-link');
	if (web != null) {
		return isOpenable(web.getAttribute('href') ?? '') ? web : null;
	}
	const link = target.closest<HTMLElement>('a[data-type="wikilink"]');
	return (
		link ??
		target.closest('.kioku-link-row')?.querySelector<HTMLElement>('a[data-type="wikilink"]') ??
		null
	);
}

/** Typing `[[Page]]` by hand makes it a link, and `$$x$$` an equation, as in Notion */
export function inlineInputRules(): Plugin {
	return inputRules({
		rules: [
			new InputRule(/\[\[([^[\]\n]+)\]\]$/, (state, match, start, end) => {
				const link = linkAttrs(match[1] ?? '');
				return link != null
					? state.tr.replaceWith(start, end, nodeType('wiki_link').create(link))
					: null;
			}),
			new InputRule(/(?<!\$)\$\$([^$\s](?:[^$]*[^$\s])?)\$\$$/, (state, match, start, end) =>
				state.tr.replaceWith(start, end, nodeType('math_inline').create({ text: match[1] ?? '' }))
			)
		]
	});
}

/** A page link's fields from the link as written between its brackets, `target#heading|label` */
export function linkAttrs(
	value: string
): { target: string; heading: string | null; label: string | null } | null {
	const [path = '', label] = value.split('|');
	const [target = '', heading] = path.split('#');
	if (target.trim() === '') {
		return null;
	}
	return {
		target: target.trim(),
		heading: heading != null && heading.trim() !== '' ? heading.trim() : null,
		label: label != null && label.trim() !== '' ? label.trim() : null
	};
}
