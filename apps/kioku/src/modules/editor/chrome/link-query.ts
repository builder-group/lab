import type { TState } from 'feature-state';
import type { EditorState } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { contentBounds, type TBox } from './placement';

/*
 * What typing `[[`, `@` or `:` asks for: the page search, the mention menu and the emoji suggestions read the query
 * from the text before the caret, and the page's popup picks through `TLinkSearch`.
 */

/** The typed text a query is read from, in the document */
interface TLinkText {
	/** `[[` for a page link, `@` for a mention of a page or a date, `:` for an emoji by its name */
	trigger: '[[' | '@' | ':';
	/** Text typed after the trigger */
	query: string;
	from: number;
	to: number;
}

export interface TLinkQuery extends TLinkText {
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
	pick: (node: 'wiki_link' | 'date_mention', value: string | null) => void;
	/** Draws the typed text on the `/` menu's pill while the popup shows */
	setMarked?: (isMarked: boolean) => void;
	/** Replaces the typed text with `text`, such as the emoji `:smile` names; the page text has it, a title not */
	pickText?: (text: string) => void;
	close: () => void;
}

const OPEN_LINK = /\[\[([^[\]\n]*)$/;
// An `@` starting a word, so an email doesn't open the menu, then up to 40 characters not starting with a space
const OPEN_MENTION = /(?:^|[\s([{"'“‘])@((?:[^\s@][^@\n]{0,39})?)$/;
// A `:` starting a word and two letters or more of an emoji's name, as Notion's `:smi`, so "12:30" and "http:" don't
const OPEN_EMOJI = /(?:^|[\s([{"'“‘]):([a-z][a-z0-9_+-]{1,29})$/i;

/** The `[[`, `@` or `:` query the caret ends with where it is on screen, `null` when there is none */
export function findLinkQuery(state: EditorState, view: EditorView): TLinkQuery | null {
	const found = findLinkText(state);
	if (found == null) {
		return null;
	}
	const { left, top, bottom } = view.coordsAtPos(found.from);
	return { ...found, left, top, bottom, bounds: contentBounds(view.dom) };
}

/** The `[[`, `@` or `:` query the caret ends, `null` when there is none */
export function findLinkText(state: EditorState): TLinkText | null {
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
	const emoji = link == null && mention == null ? OPEN_EMOJI.exec(before) : null;
	const match = link ?? mention ?? emoji;
	if (match == null) {
		return null;
	}
	// A mention's and an emoji's match start with the character before the `@` or `:`
	const lead = mention != null ? match[0].indexOf('@') : emoji != null ? match[0].indexOf(':') : 0;
	const from = $from.pos - (match[0].length - lead);
	return {
		trigger: link != null ? '[[' : mention != null ? '@' : ':',
		query: match[1] ?? '',
		from,
		to: $from.pos
	};
}
