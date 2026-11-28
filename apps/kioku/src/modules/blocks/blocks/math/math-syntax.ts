import type { Root } from 'mdast';
import { mathFromMarkdown, type InlineMath } from 'mdast-util-math';
import { math } from 'micromark-extension-math';
import type { Code, Construct, Effects, Extension, State } from 'micromark-util-types';
import type { Processor } from 'unified';
import { visitParents } from '../../kit/mdast';

/**
 * Reads math as Notion exports it: `$…$` and `$$…$$` inside text, and `$$` on lines of their own for a block.
 *
 * A single `$` follows Pandoc's rule, so prices stay text: the opening `$` has no space after it, the closing
 * `$` has no space before it and no digit after it. "$5 and $10" is text; "$x$" and "costs $5, or $x$" hold
 * math. Two or more dollars need no such care.
 *
 * Only reading is added. The editor writes math back itself, so text holding a `$` is never escaped.
 */
export function remarkMath(this: Processor): (tree: Root, file: { value: unknown }) => void {
	const data = this.data() as {
		micromarkExtensions?: Extension[];
		fromMarkdownExtensions?: ReturnType<typeof mathFromMarkdown>[];
	};
	(data.micromarkExtensions ??= []).push(MATH_SYNTAX);
	(data.fromMarkdownExtensions ??= []).push(mathFromMarkdown());
	return (tree, file) => {
		const source = typeof file.value === 'string' ? file.value : null;
		visitParents(tree, (parent) => {
			for (const child of parent.children) {
				if (child.type === 'inlineMath') {
					(child as unknown as TInlineMathNode).delimiter = delimiterOf(
						child as InlineMath,
						source
					);
				}
			}
		});
	};
}

/** Inline math with the dollars it was written with, so it is written back the same */
export interface TInlineMathNode extends InlineMath {
	delimiter: string;
}

function delimiterOf(node: InlineMath, source: string | null): string {
	const start = node.position?.start.offset;
	if (source == null || start == null) {
		return '$';
	}
	return /^\$+/.exec(source.slice(start))?.[0] ?? '$';
}

const DOLLAR = 36;

// micromark's own math, with Pandoc's rule added to single-dollar math in text
const STOCK = math({ singleDollarTextMath: true });
const STOCK_TEXT = STOCK.text?.[DOLLAR] as Construct;

const MATH_TEXT: Construct = {
	...STOCK_TEXT,
	tokenize(effects, ok, nok) {
		const codes: Code[] = [];
		const tracked: Effects = {
			...effects,
			consume: (code) => {
				codes.push(code);
				effects.consume(code);
			}
		};
		const guardedOk: State = (code) => (isPandocMath(codes, code) ? ok(code) : nok(code));
		return STOCK_TEXT.tokenize.call(this, tracked, guardedOk, nok);
	}
};

const MATH_SYNTAX: Extension = { flow: STOCK.flow, text: { [DOLLAR]: MATH_TEXT } };

/** Whether math read as `codes`, opening and closing dollars included, and followed by `after` may stand */
function isPandocMath(codes: Code[], after: Code): boolean {
	const opening = codes.findIndex((code) => code !== DOLLAR);
	if (opening !== 1) {
		return true;
	}
	const first = codes[1] ?? null;
	const last = codes[codes.length - 2] ?? null;
	const isDigit = after != null && after >= 48 && after <= 57;
	return !isSpace(first) && !isSpace(last) && !isDigit;
}

// Spaces, tabs and line endings, which micromark codes as 32 and negative numbers
function isSpace(code: Code): boolean {
	return code == null || code === 32 || code < 0;
}
