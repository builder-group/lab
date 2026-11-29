import { toggleMark } from 'prosemirror-commands';
import { InputRule, inputRules } from 'prosemirror-inputrules';
import { keymap } from 'prosemirror-keymap';
import type { MarkType } from 'prosemirror-model';
import type { Plugin } from 'prosemirror-state';
import { isTextLine, markType } from '../model/schema';

/*
 * Inline formatting as Notion has it: ⌘B, ⌘I, ⌘E and ⌘⇧S toggle bold, italic, code and strikethrough, and
 * `**b**`, `*i*` or `_i_`, `` `c` `` and `~~s~~` or `~s~` typed in a line turn into it as the closing delimiter is typed.
 */
export function marksPlugins(): Plugin[] {
	return [
		keymap({
			'Mod-b': toggleMark(markType('strong')),
			'Mod-i': toggleMark(markType('em')),
			'Mod-e': toggleMark(markType('code')),
			'Mod-Shift-s': toggleMark(markType('strike'))
		}),
		inputRules({
			rules: [
				markRule(/(?:^|[^*])(\*\*([^*\s](?:[^*]*[^*\s])?)\*\*)$/, markType('strong')),
				markRule(/(?:^|[^*])(\*([^*\s](?:[^*]*[^*\s])?)\*)$/, markType('em')),
				markRule(/(?:^|[^_\w])(_([^_\s](?:[^_]*[^_\s])?)_)$/, markType('em')),
				markRule(/(`([^`]+)`)$/, markType('code')),
				markRule(/(~~([^~\s](?:[^~]*[^~\s])?)~~)$/, markType('strike')),
				markRule(/(?:^|[^~])(~([^~\s](?:[^~]*[^~\s])?)~)$/, markType('strike'))
			]
		})
	];
}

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
