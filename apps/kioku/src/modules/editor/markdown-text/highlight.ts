import { HighlightStyle } from '@codemirror/language';
import { tags as t } from '@lezer/highlight';

/**
 * Markdown and YAML as a calm source view, as iA Writer and VS Code show Markdown: the text in the text's color at one
 * size, so every line keeps its line number's height; headings and strong text in semibold, emphasis in italic; the
 * marks, `#`, `**`, `- `, `>`, backticks, fences and the frontmatter's `---`, receding in the subtle tone. A few tones
 * from the page's own colors tell the rest apart: links in the link color with their address subtle, code in the
 * page's brown, quotes and the frontmatter's keys in the muted tone. Every color is a role that follows the theme, so
 * switching it never rebuilds the editor.
 */
export const markdownTextHighlight = HighlightStyle.define([
	{
		tag: [t.heading, t.heading1, t.heading2, t.heading3, t.heading4, t.heading5, t.heading6],
		fontWeight: '600'
	},
	{ tag: t.strong, fontWeight: '600' },
	{ tag: t.emphasis, fontStyle: 'italic' },
	{ tag: t.strikethrough, color: 'var(--muted)', textDecoration: 'line-through' },
	{ tag: t.link, color: 'var(--link)' },
	{ tag: t.url, color: 'var(--subtle)' },
	{ tag: t.monospace, color: 'var(--content-brown)' },
	{ tag: t.quote, color: 'var(--muted)' },
	{
		tag: [
			t.processingInstruction,
			t.contentSeparator,
			t.meta,
			t.labelName,
			t.atom,
			t.escape,
			t.character,
			t.comment,
			t.lineComment,
			t.blockComment
		],
		color: 'var(--subtle)'
	},
	// A link's title, `"A caption"`, and YAML's quoted values read as text
	{ tag: [t.string, t.special(t.string), t.attributeValue], color: 'var(--muted)' },
	// YAML's keys and inline HTML's tags, the names of things rather than text
	{
		tag: [t.definition(t.propertyName), t.propertyName, t.tagName, t.attributeName],
		color: 'var(--muted)'
	},
	{ tag: [t.typeName, t.keyword], color: 'var(--subtle)' }
]);
