import { toggleMark } from 'prosemirror-commands';
import { InputRule, inputRules } from 'prosemirror-inputrules';
import { keymap } from 'prosemirror-keymap';
import type { MarkType } from 'prosemirror-model';
import type { Command, Plugin, Transaction } from 'prosemirror-state';
import { pickColor, type TColor } from '../chrome/colors';
import type { TMdAttr } from '../markdown/ast';
import { isTextLine, markType } from '../model/schema';
import { $lastColor, rememberColor } from '../state/last-color';
import { $smartQuotes } from '../state/smart-quotes';

/*
 * Inline formatting as Notion has it: ⌘B, ⌘I, ⌘U, ⌘E and ⌘⇧S toggle bold, italic, underline, code and
 * strikethrough, ⌘⇧H gives selected text the color picked last, and `**b**`, `*i*` or `_i_`, `` `c` `` and `~~s~~` or
 * `~s~` typed in a line turn into it as the closing delimiter is typed. Typed quotes curl as Notion's do, see
 * `quoteRule`.
 */
export function marksPlugins(): Plugin[] {
	return [
		keymap({
			'Mod-b': toggleMark(markType('strong')),
			'Mod-i': toggleMark(markType('em')),
			'Mod-u': toggleMark(markType('underline')),
			'Mod-e': toggleMark(markType('code')),
			'Mod-Shift-s': toggleMark(markType('strike')),
			'Mod-Shift-h': lastColor
		}),
		inputRules({
			rules: [
				markRule(/(?:^|[^*])(\*\*([^*\s](?:[^*]*[^*\s])?)\*\*)$/, markType('strong')),
				markRule(/(?:^|[^*])(\*([^*\s](?:[^*]*[^*\s])?)\*)$/, markType('em')),
				markRule(/(?:^|[^_\w])(_([^_\s](?:[^_]*[^_\s])?)_)$/, markType('em')),
				markRule(/(`([^`]+)`)$/, markType('code')),
				markRule(/(~~([^~\s](?:[^~]*[^~\s])?)~~)$/, markType('strike')),
				markRule(/(?:^|[^~])(~([^~\s](?:[^~]*[^~\s])?)~)$/, markType('strike')),
				quoteRule('"', '“', '”'),
				quoteRule("'", '‘', '’')
			]
		})
	];
}

/**
 * Gives the text from `from` to `to` a text color or a background, `[text]{color=red}`, keeping each span's other
 * entries; it replaces `==`. Remembered as the color picked last.
 */
export function colorText(
	tr: Transaction,
	from: number,
	to: number,
	key: 'color' | 'background',
	color: TColor
): Transaction {
	const type = markType('color');
	tr.removeMark(from, to, markType('highlight'));
	tr.doc.nodesBetween(from, to, (node, pos) => {
		if (!node.isText) {
			return true;
		}
		const start = Math.max(from, pos);
		const end = Math.min(to, pos + node.nodeSize);
		const current = type.isInSet(node.marks)?.attrs;
		const extra = (current?.['extra'] as TMdAttr[] | undefined) ?? [];
		const attrs = { ...pickColor(key, color), extra };
		if (attrs.color == null && attrs.background == null && extra.length === 0) {
			tr.removeMark(start, end, type);
		} else {
			tr.addMark(start, end, type.create(attrs));
		}
		return false;
	});
	rememberColor(key, color);
	return tr;
}

/**
 * Notion's clear formatting: takes bold, italic, underline, strikethrough, code, highlights and colors off the
 * selected text, keeping links and page links
 */
export function clearFormatting(tr: Transaction, from: number, to: number): Transaction {
	for (const name of ['strong', 'em', 'underline', 'strike', 'code', 'highlight', 'color']) {
		tr.removeMark(from, to, markType(name));
	}
	return tr;
}

/** ⌘⇧H: the color picked last, on the selected text of a line */
const lastColor: Command = (state, dispatch) => {
	const last = $lastColor.get();
	const { from, to, empty, $from } = state.selection;
	if (last == null || empty || !isTextLine($from.parent)) {
		return false;
	}
	dispatch?.(colorText(state.tr, from, to, last.key, last.color));
	return true;
};

/** The text between the delimiters, group 2 of group 1, takes the mark; the delimiters go */
function markRule(pattern: RegExp, mark: MarkType): InputRule {
	return new InputRule(pattern, (state, match, _start, end) => {
		const whole = match[1];
		const inner = match[2];
		if (whole == null || inner == null) {
			return null;
		}
		// The closing delimiter's last character is being typed and isn't in the document yet
		const from = end - (whole.length - 1);
		const delimiter = (whole.length - inner.length) / 2;
		const $from = state.doc.resolve(from);
		if (!isTextLine($from.parent) || $from.marks().some((m) => m.type.name === 'code')) {
			return null;
		}
		const tr = state.tr;
		tr.delete(end - (delimiter - 1), end);
		tr.delete(from, from + delimiter);
		tr.addMark(from, from + inner.length, mark.create());
		tr.removeStoredMark(mark);
		return tr;
	});
}

/**
 * A typed `"` or `'` as its curly form, opening after a space, an opening bracket or the line's start and closing
 * elsewhere, so it's gets ’. Never in code, a code block or an equation being typed between `$`, and not while
 * Preferences turned it off. ⌘Z right after puts the straight quote back, as for every input rule.
 */
function quoteRule(typed: string, open: string, close: string): InputRule {
	return new InputRule(new RegExp(`${typed}$`), (state, _match, start, end) => {
		if (!$smartQuotes.get()) {
			return null;
		}
		const $start = state.doc.resolve(start);
		if (!isTextLine($start.parent) || $start.marks().some((m) => m.type.name === 'code')) {
			return null;
		}
		const before = $start.parent.textBetween(0, $start.parentOffset, undefined, '\ufffc');
		// An odd number of unescaped `$` before the caret is an equation still being typed
		if ((before.match(/(?<!\\)\$/g)?.length ?? 0) % 2 === 1) {
			return null;
		}
		const isOpening = before === '' || /[\s([{\u2014\u2013\-“‘\ufffc]$/.test(before);
		return state.tr.insertText(isOpening ? open : close, start, end);
	});
}
