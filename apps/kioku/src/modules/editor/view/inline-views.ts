import { InputRule, inputRules } from 'prosemirror-inputrules';
import type { Node } from 'prosemirror-model';
import { Plugin, PluginKey, TextSelection } from 'prosemirror-state';
import type { EditorView, NodeView } from 'prosemirror-view';
import { isoDay } from '@/lib';
import { DateMention, type TMentionDays } from '../inline/DateMention';
import { InlineMath } from '../inline/InlineMath';
import { hasWrittenIcon, paintLinkIcon, wikiLinkLabel } from '../inline/link-icon';
import type { TMdDocument } from '../markdown/ast';
import { isOpenable } from '../model/href';
import { labelText } from '../model/inline';
import { linkOf, mentionWords, nodeType, type TPageLink } from '../model/schema';
import { type TBlockHost, type TLinkPress } from '../spec/host';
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
	const link = linkOf(initial);
	const dom = document.createElement('a');
	dom.className = 'kioku-wikilink';
	dom.href = '#';
	dom.contentEditable = 'false';
	// Kept on the link itself, which the page's ⌘-click and middle click read to open it in a tab
	dom.dataset['type'] = 'wikilink';
	dom.dataset['target'] = link.target;
	// A link to a block, `[[page#^id]]`, opens the page at the block
	if (link.heading?.startsWith('^') === true) {
		dom.dataset['block'] = link.heading.slice(1);
	}
	const icon = document.createElement('span');
	icon.className = 'kioku-wikilink-icon icon-glyph';
	icon.setAttribute('aria-hidden', 'true');
	const label = document.createElement('span');
	label.className = 'kioku-wikilink-label';
	label.textContent = wikiLinkLabel(link);
	dom.append(icon, label);
	// Read as the link is drawn: an emoji typed before a link already there shows once the line is drawn again
	const isWritten = hasWrittenIcon(label.textContent, textBefore(view, getPos()));
	const isLabeled = link.label != null && link.label.trim() !== '';
	const unwatch = host.links.watchIcon(link.target, (next, title) => {
		paintLinkIcon(icon, next, isWritten);
		// A link without a label shows the title of the page it names, as Notion's do
		if (!isLabeled && title != null) {
			label.textContent = title;
		}
	});
	return {
		dom,
		// The link's parts are the node's identity here, so another link gets a new view
		update: (next) => {
			const other = linkOf(next);
			return (
				next.type === initial.type &&
				other.target === link.target &&
				other.heading === link.heading &&
				other.label === link.label
			);
		},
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
	const days = (node: Node): TMentionDays => ({
		start: node.attrs['start'] as string | null,
		end: node.attrs['end'] as string | null
	});
	// Shown until the chip renders, which is once it comes near the visible part of the page, in the chip's words, so
	// nothing changes as it does
	if (portals == null || portals.isLazy) {
		dom.textContent = `@${mentionWords(days(initial), isoDay(new Date()))}`;
	}
	const portal = portals?.mount(dom, DateMention, {
		...days(current),
		onChange: (next) => {
			const pos = getPos();
			if (pos == null) {
				return;
			}
			const tr =
				next == null
					? view.state.tr.delete(pos, pos + current.nodeSize)
					: view.state.tr.setNodeMarkup(pos, undefined, {
							...current.attrs,
							start: next.start,
							end: next.end
						});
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
			portal?.update(days(next));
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
 * as Notion does, reading the page ahead as the button goes down (`readAhead`). Pressing one never selects it or places the caret, so nothing flashes before it opens; Shift-click
 * places the caret in a web link's text, and arrow keys reach it too.
 */
export function linkClicks(
	openLink: (target: string, press: TLinkPress) => void,
	openUrl: (url: string) => void,
	readAhead?: (target: string) => void
): Plugin {
	return new Plugin({
		key: new PluginKey('kioku-kernel-link-clicks'),
		props: {
			handleDOMEvents: {
				mousedown: (_view, event) => {
					const link = clickedLink(event.target);
					if (event.button !== 0 || isSelecting(event) || link == null) {
						return false;
					}
					event.preventDefault();
					// The page is read as the button goes down, so it shows as the click opens it
					if (link.dataset['type'] === 'wikilink') {
						readAhead?.(linkValue(link));
					}
					return true;
				},
				click: (_view, event) => {
					const link = clickedLink(event.target);
					if (link == null || isSelecting(event)) {
						return false;
					}
					event.preventDefault();
					if (link.dataset['type'] === 'wikilink') {
						openLink(linkValue(link), event);
					} else {
						openUrl(link.getAttribute('href') ?? '');
					}
					return true;
				},
				// A middle click, which opens a page in a tab behind
				auxclick: (_view, event) => {
					const link = event.button === 1 ? pageLinkAt(event.target) : null;
					if (link == null) {
						return false;
					}
					event.preventDefault();
					openLink(linkValue(link), event);
					return true;
				}
			}
		}
	});
}

// ⇧-click selects up to it, and with ⌘ opens it in a tab in front
function isSelecting(event: MouseEvent): boolean {
	return event.shiftKey && !event.metaKey;
}

/**
 * What a drawn page link opens, as `TLinksCapability.openPage` takes it: its target, and a block's anchor after it,
 * `page#^id`, for a link to a block
 */
export function linkValue(link: HTMLElement): string {
	const target = link.dataset['target'] ?? '';
	const block = link.dataset['block'];
	return block != null && block !== '' ? `${target}#^${block}` : target;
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
	return pageLinkAt(target);
}

/** The page link at `target`: the link itself, or the one on a link row, which opens it from anywhere on it */
export function pageLinkAt(target: EventTarget | null): HTMLElement | null {
	if (!(target instanceof Element)) {
		return null;
	}
	return (
		target.closest<HTMLElement>(PAGE_LINK) ??
		target.closest('.kioku-link-row')?.querySelector<HTMLElement>(PAGE_LINK) ??
		null
	);
}

const PAGE_LINK = 'a[data-type="wikilink"]';

/**
 * Typing `[[Page]]` by hand makes it a link, as the engine reads the text typed, and `$$x$$` an equation, as in
 * Notion. `parse` is the engine's reading of a text.
 */
export function inlineInputRules(parse: (text: string) => Promise<TMdDocument>): Plugin[] {
	return [
		typedLinks(parse),
		inputRules({
			rules: [
				new InputRule(/(?<!\$)\$\$([^$\s](?:[^$]*[^$\s])?)\$\$$/, (state, match, start, end) =>
					state.tr.replaceWith(start, end, nodeType('math_inline').create({ text: match[1] ?? '' }))
				)
			]
		})
	];
}

// What may be a page link typed by hand, which the engine then reads
const TYPED_LINK = /\[\[[^[\]\n]+\]\]$/;
const typedLinkKey = new PluginKey<TTypedLink | null>('kioku-kernel-typed-links');

interface TTypedLink {
	from: number;
	to: number;
	text: string;
}

/*
 * The `]]` closing `[[…]]` goes in as text, and the engine reads what was typed: when it reads as one page link, the
 * text becomes that link, unless it changed meanwhile. Its place follows the edits made while the engine reads.
 */
export function typedLinks(parse: (text: string) => Promise<TMdDocument>): Plugin {
	return new Plugin<TTypedLink | null>({
		key: typedLinkKey,
		state: {
			init: () => null,
			apply: (tr, typed) => {
				const meta = tr.getMeta(typedLinkKey) as TTypedLink | null | undefined;
				if (meta !== undefined) {
					return meta;
				}
				if (typed == null || !tr.docChanged) {
					return typed;
				}
				const from = tr.mapping.map(typed.from, 1);
				const to = tr.mapping.map(typed.to, -1);
				return to - from === typed.to - typed.from ? { ...typed, from, to } : null;
			}
		},
		props: {
			handleTextInput: (view, from, to, text) => {
				if (from !== to) {
					return false;
				}
				const $from = view.state.doc.resolve(from);
				const before = $from.parent.textBetween(
					Math.max(0, $from.parentOffset - 500),
					$from.parentOffset,
					undefined,
					'￼'
				);
				const typed = TYPED_LINK.exec(before + text)?.[0];
				if (typed == null) {
					return false;
				}
				const end = from + text.length;
				view.dispatch(
					view.state.tr
						.insertText(text, from, to)
						.setMeta(typedLinkKey, { from: end - typed.length, to: end, text: typed })
				);
				void parse(typed).then((document) => {
					const pending = view.isDestroyed ? null : typedLinkKey.getState(view.state);
					const link = typedLinkOf(document);
					if (pending?.text !== typed || link == null) {
						return;
					}
					if (view.state.doc.textBetween(pending.from, pending.to) !== typed) {
						return;
					}
					// The editor's own link node, the text's or a title's
					const made = view.state.schema.nodes['wiki_link']?.create(link);
					if (made == null) {
						return;
					}
					view.dispatch(
						view.state.tr.replaceWith(pending.from, pending.to, made).setMeta(typedLinkKey, null)
					);
				});
				return true;
			}
		}
	});
}

// The parts of the one page link a text read as alone, `null` when it read as anything else
function typedLinkOf(document: TMdDocument): TPageLink | null {
	const block = document.blocks.length === 1 ? document.blocks[0] : null;
	const content = block?.type === 'paragraph' ? block.content : [];
	const node = content.length === 1 ? content[0] : null;
	if (node?.type !== 'wiki_link' || node.embed === true) {
		return null;
	}
	return {
		target: node.target,
		heading: node.heading ?? null,
		label: node.children.length > 0 ? labelText(node.children) : null
	};
}
