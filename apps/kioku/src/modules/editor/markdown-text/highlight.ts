import { HighlightStyle } from '@codemirror/language';
import { tags as t, type Tag } from '@lezer/highlight';
import capyDark from '../view/code-themes/capy-dark.json';
import capyLight from '../view/code-themes/capy-light.json';

/**
 * Markdown and YAML in the code blocks' colours: each of Lezer's tags is coloured as the TextMate scope Shiki gives
 * the same text in a code block, read from the blocks' two Capy themes, so the Markdown text and a code card agree.
 * Each colour is a `light-dark()` pair, which follows the window's `color-scheme`, so switching the theme never
 * rebuilds the editor.
 */
export const markdownTextHighlight = HighlightStyle.define(
	(
		[
			[
				[t.heading, t.heading1, t.heading2, t.heading3, t.heading4, t.heading5, t.heading6],
				'markup.heading'
			],
			[t.emphasis, 'markup.italic'],
			[t.strong, 'markup.bold'],
			[t.strikethrough, 'markup.strikethrough'],
			[[t.link, t.url], 'string.other.link'],
			[t.monospace, 'markup.inline.raw'],
			[t.quote, 'markup.quote'],
			// Marks such as `#`, `**` and `- `, and the frontmatter's `---`, recede like comments
			[[t.processingInstruction, t.contentSeparator, t.meta], 'comment'],
			[[t.comment, t.lineComment, t.blockComment], 'comment'],
			[[t.labelName, t.escape, t.character], 'constant'],
			// YAML: keys as Shiki's YAML grammar colours them, then quoted values and tags
			[t.definition(t.propertyName), 'entity.name.tag'],
			[[t.string, t.special(t.string), t.attributeValue], 'string'],
			[[t.typeName, t.keyword], 'keyword'],
			// Inline HTML
			[t.tagName, 'entity.name.tag'],
			[t.attributeName, 'entity']
		] as [Tag | Tag[], string][]
	).map(([tag, scope]) => ({ tag, ...scopeStyle(scope) }))
);

interface TTokenRule {
	scope?: string | string[];
	settings: { foreground?: string; fontStyle?: string };
}

interface TTokenStyle {
	color?: string;
	fontStyle?: string;
	fontWeight?: string;
	textDecoration?: string;
}

function scopeStyle(scope: string): TTokenStyle {
	const light = themeRule(capyLight.tokenColors, scope);
	const dark = themeRule(capyDark.tokenColors, scope);
	const fontStyle = light?.fontStyle ?? '';
	const style: TTokenStyle = {};
	if (light?.foreground != null && dark?.foreground != null) {
		style.color = `light-dark(${light.foreground}, ${dark.foreground})`;
	}
	if (fontStyle.includes('italic')) {
		style.fontStyle = 'italic';
	}
	if (fontStyle.includes('bold')) {
		style.fontWeight = '600';
	}
	if (fontStyle.includes('strikethrough')) {
		style.textDecoration = 'line-through';
	}
	return style;
}

/**
 * The settings TextMate gives `scope`: the rule whose selector is the longest prefix of it at a dot, the later rule
 * winning a tie. Selectors naming a parent scope, such as `string variable`, never match one scope alone.
 */
function themeRule(rules: TTokenRule[], scope: string): TTokenRule['settings'] | null {
	let best: { length: number; settings: TTokenRule['settings'] } | null = null;
	for (const rule of rules) {
		const selectors = typeof rule.scope === 'string' ? [rule.scope] : (rule.scope ?? []);
		for (const selector of selectors) {
			const isMatch = scope === selector || scope.startsWith(`${selector}.`);
			if (isMatch && selector.length >= (best?.length ?? 0)) {
				best = { length: selector.length, settings: rule.settings };
			}
		}
	}
	return best?.settings ?? null;
}
