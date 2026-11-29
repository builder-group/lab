import type { EditorState } from '@milkdown/kit/prose/state';
import type { EditorView } from '@milkdown/kit/prose/view';
import type { TState } from 'feature-state';
import { contentBounds, type TBox } from './placement';

/*
 * What typing `[[` or `@` asks for, shared by both editors: the page search and the mention menu read the query from
 * the text before the caret, and the popup picks through `TLinkSearch`.
 */

export interface TLinkQuery {
	/** `[[` for a page link, `@` for a mention of a page or a date */
	trigger: '[[' | '@';
	/** Text typed after the trigger */
	query: string;
	from: number;
	to: number;
	/** The line of the `[[`, in viewport coordinates, and the content area the popup stays inside */
	left: number;
	top: number;
	bottom: number;
	bounds: TBox;
}

/** What the popup asks of an editor's page search */
export interface TLinkSearch {
	readonly $query: TState<TLinkQuery | null, []>;
	/** Lets the popup take arrow keys and Enter while it shows; returns how to stop */
	handleKeys: (onKey: (key: string) => boolean) => () => void;
	/** Replaces the typed text with a page link or a date mention */
	pick: (node: 'wiki_link' | 'date_mention', value: string) => void;
	close: () => void;
}

const OPEN_LINK = /\[\[([^[\]\n]*)$/;
// An `@` starting a word, so an email doesn't open the menu, then up to 40 characters not starting with a space
const OPEN_MENTION = /(?:^|[\s([{"'“‘])@((?:[^\s@][^@\n]{0,39})?)$/;

/** The `[[` or `@` query the caret ends, `null` when there is none */
export function findLinkQuery(state: EditorState, view: EditorView): TLinkQuery | null {
	const { selection } = state;
	if (!selection.empty || !selection.$from.parent.isTextblock) {
		return null;
	}
	const { $from } = selection;
	if ($from.parent.type.spec.code === true) {
		return null;
	}
	const before = $from.parent.textBetween(0, $from.parentOffset, undefined, '￼');
	const link = OPEN_LINK.exec(before);
	const mention = link == null ? OPEN_MENTION.exec(before) : null;
	const match = link ?? mention;
	if (match == null) {
		return null;
	}
	// A mention's match starts with the character before the `@`
	const from = $from.pos - (match[0].length - (mention != null ? match[0].indexOf('@') : 0));
	const coords = view.coordsAtPos(from);
	return {
		trigger: link != null ? '[[' : '@',
		query: match[1] ?? '',
		from,
		to: $from.pos,
		left: coords.left,
		top: coords.top,
		bottom: coords.bottom,
		bounds: contentBounds(view.dom)
	};
}
