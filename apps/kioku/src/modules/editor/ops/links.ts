import type { Mark, Node } from 'prosemirror-model';
import { Plugin, PluginKey, type EditorState, type Transaction } from 'prosemirror-state';
import { isTextLine, markType } from '../model/schema';

/*
 * Web links in text, as Notion has them: an address becomes a link as it is typed, once a space or Enter follows,
 * and as it is pasted; one pasted over selected text links the text. A link the editor makes from an address is an
 * autolink, which the file keeps as the bare address.
 */

/** The address a pasted text is, when it is one web or email address alone, else `null` */
export function webAddress(text: string): string | null {
	const trimmed = text.trim();
	return WHOLE_ADDRESS.test(trimmed) ? trimmed : null;
}

/** Whether a link's address may open outside the app: web pages and email only, never files or scripts */
export function isOpenable(url: string): boolean {
	return /^(https?:\/\/|mailto:)/i.test(url.trim());
}

/** Links the addresses typed or pasted into text as they come in */
export function autolinkPlugin(): Plugin {
	return new Plugin({
		key: new PluginKey('kioku-kernel-autolinks'),
		props: {
			// A space after an address links it; the space goes in after the link
			handleTextInput: (view, from, to, text) => {
				if (from !== to || !/^\s$/.test(text)) {
					return false;
				}
				const tr = linkTypedAddress(view.state, from);
				if (tr == null) {
					return false;
				}
				view.dispatch(tr.insertText(text, from));
				return true;
			},
			// Enter links the address before it, then goes on as Enter does
			handleKeyDown: (view, event) => {
				const isEnter = event.key === 'Enter' && !event.metaKey && !event.ctrlKey && !event.altKey;
				const { selection } = view.state;
				if (!isEnter || !selection.empty) {
					return false;
				}
				const tr = linkTypedAddress(view.state, selection.from);
				if (tr != null) {
					view.dispatch(tr);
				}
				return false;
			}
		},
		// Text pasted as it reads, such as a sentence with an address in it
		appendTransaction: (trs, _before, state) => {
			let from = Number.POSITIVE_INFINITY;
			let to = Number.NEGATIVE_INFINITY;
			for (const tr of trs) {
				if (tr.getMeta('paste') !== true) {
					continue;
				}
				tr.mapping.maps.forEach((map, index) => {
					const after = tr.mapping.slice(index + 1);
					map.forEach((_oldFrom, _oldTo, start, end) => {
						from = Math.min(from, after.map(start, -1));
						to = Math.max(to, after.map(end, 1));
					});
				});
			}
			if (from > to) {
				return null;
			}
			const tr = state.tr;
			linkAddresses(tr, from, to);
			return tr.docChanged ? tr : null;
		}
	});
}

/** Puts a link on every bare address in text between `from` and `to` that has none yet */
export function linkAddresses(tr: Transaction, from: number, to: number): void {
	const type = markType('link');
	tr.doc.nodesBetween(from, Math.min(to, tr.doc.content.size), (node, pos) => {
		if (!isTextLine(node)) {
			return true;
		}
		const text = node.textBetween(0, node.content.size, undefined, '￼');
		for (const match of text.matchAll(ADDRESS_IN_TEXT)) {
			const address = trimAddress(match[1] ?? '');
			const start = pos + 1 + (match.index ?? 0) + (match[0].length - (match[1] ?? '').length);
			const end = start + address.length;
			if (address !== '' && isLinkable(tr.doc, start, end)) {
				tr.addMark(start, end, type.create({ url: address, autolink: true }));
			}
		}
		return false;
	});
}

/** The link at `pos` and the text it covers, `null` where there is none */
export function linkAround(
	doc: Node,
	pos: number
): { from: number; to: number; mark: Mark } | null {
	const $pos = doc.resolve(pos);
	const parent = $pos.parent;
	if (!isTextLine(parent)) {
		return null;
	}
	const type = markType('link');
	const pieces: { from: number; to: number; mark: Mark | undefined }[] = [];
	parent.forEach((child, offset) => {
		const from = $pos.start() + offset;
		pieces.push({ from, to: from + child.nodeSize, mark: type.isInSet(child.marks) });
	});
	let index = pieces.findIndex((p) => p.mark != null && p.from <= pos && pos <= p.to);
	const mark = pieces[index]?.mark;
	if (mark == null) {
		return null;
	}
	let last = index;
	while (pieces[index - 1]?.mark?.eq(mark) === true) {
		index--;
	}
	while (pieces[last + 1]?.mark?.eq(mark) === true) {
		last++;
	}
	return { from: pieces[index]?.from ?? pos, to: pieces[last]?.to ?? pos, mark };
}

// An address typed just before `pos`, the caret, as a link step; `null` when there is none to link
function linkTypedAddress(state: EditorState, pos: number): Transaction | null {
	const $pos = state.doc.resolve(pos);
	if (!isTextLine($pos.parent)) {
		return null;
	}
	const before = $pos.parent.textBetween(0, $pos.parentOffset, undefined, '￼');
	const match = TYPED_ADDRESS.exec(before);
	const address = trimAddress(match?.[1] ?? '');
	if (address === '') {
		return null;
	}
	const start = pos - (match?.[1]?.length ?? 0);
	const end = start + address.length;
	if (!isLinkable(state.doc, start, end)) {
		return null;
	}
	return state.tr.addMark(start, end, markType('link').create({ url: address, autolink: true }));
}

// Text with no link and no code, which a link can go on
function isLinkable(doc: Node, from: number, to: number): boolean {
	let isFree = true;
	doc.nodesBetween(from, to, (node) => {
		if (node.isText) {
			isFree &&= !node.marks.some((m) => m.type.name === 'link' || m.type.name === 'code');
		} else if (node.isInline) {
			isFree = false;
		}
		return isFree;
	});
	return isFree;
}

// Punctuation that ends a sentence rather than the address, as GFM leaves it out
function trimAddress(address: string): string {
	return address.replace(/[.,:;!?'"*_~]+$/, '');
}

const WHOLE_ADDRESS = /^(https?:\/\/[^\s<>]+\.[^\s<>]+|mailto:[^\s<>@]+@[^\s<>]+)$/i;
// An address ending the text before the caret, standing apart from what is before it
const TYPED_ADDRESS = /(?:^|[\s(])(https?:\/\/[^\s<>]+\.[^\s<>]+)$/i;
const ADDRESS_IN_TEXT = /(?:^|[\s(])(https?:\/\/[^\s<>]+\.[^\s<>]+)/gi;
