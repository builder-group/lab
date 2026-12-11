import type { Fragment, Mark, Node } from 'prosemirror-model';
import { safeHref } from '../model/href';
import { blockAttrs, mentionText } from '../model/schema';
import type { BlockRegistry } from '../spec/registry';

/**
 * Copied blocks or text as HTML, for the other apps a copy is pasted into, such as Mail or a document: headings,
 * lists, to-dos, quotes, code, tables, rules, web images and inline formatting with links, as Notion puts them on the
 * clipboard beside its Markdown. Page links and dates go as their text, since other apps can't open them. Kioku
 * itself pastes its own copies from the Markdown or the copied slice, see `ownCopy`.
 */
export function toHtml(content: Fragment | readonly Node[], registry: BlockRegistry): string {
	const nodes: Node[] = [];
	content.forEach((node: Node) => nodes.push(node));
	return blocksHtml(nodes, registry);
}

function blocksHtml(nodes: readonly Node[], registry: BlockRegistry): string {
	let out = '';
	let list: { tag: 'ul' | 'ol'; kind: string } | null = null;
	for (const node of nodes) {
		const item = node.type.name === 'block' ? listOf(node, registry) : null;
		if (list != null && (item == null || item.kind !== list.kind)) {
			out += `</${list.tag}>`;
			list = null;
		}
		if (item != null && list == null) {
			list = item;
			out += `<${item.tag}>`;
		}
		out += nodeHtml(node, registry, item != null);
	}
	return list != null ? `${out}</${list.tag}>` : out;
}

function nodeHtml(node: Node, registry: BlockRegistry, isItem: boolean): string {
	switch (node.type.name) {
		case 'block':
			return blockHtml(node, registry, isItem);
		case 'line':
		case 'table_cell':
			return `<p>${inlineHtml(node)}</p>`;
		case 'code_text':
			return `<pre><code>${escape(node.textContent)}</code></pre>`;
		case 'group':
			return blocksHtml(children(node), registry);
		case 'table':
			return tableHtml(node);
		default:
			return node.isInline ? inlineHtml(node) : escape(node.textContent);
	}
}

function blockHtml(node: Node, registry: BlockRegistry, isItem: boolean): string {
	const attrs = blockAttrs(node);
	const data = attrs.data;
	const spec = registry.get(attrs.kind);
	const form = spec?.markdown;
	const [first, group] = [node.firstChild, node.childCount > 1 ? node.lastChild : null];
	const line = first?.type.name === 'line' ? inlineHtml(first) : '';
	const nested = group != null ? blocksHtml(children(group), registry) : '';
	if (isItem) {
		const box =
			form != null && 'list' in form && form.list === 'todo'
				? `<input type="checkbox" disabled${data['checked'] === true ? ' checked' : ''}> `
				: '';
		return `<li>${box}${line}${nested}</li>`;
	}
	if (first?.type.name === 'table') {
		return tableHtml(first);
	}
	if (first?.type.name === 'code_text') {
		const language = String(data['info'] ?? '').split(/\s+/)[0] ?? '';
		const lang = language !== '' ? ` class="language-${escape(language)}"` : '';
		return `<pre><code${lang}>${escape(first.textContent)}</code></pre>`;
	}
	if (form == null || 'fence' in form) {
		// A database view or a block Kioku keeps as written has nothing another app can show
		return '';
	}
	if ('native' in form) {
		switch (form.native) {
			case 'heading': {
				const level = Math.min(6, Math.max(1, Number(data['level'] ?? 1)));
				return `<h${level}>${line}</h${level}>${nested}`;
			}
			case 'rule':
				return '<hr>';
			case 'quote':
			case 'callout':
				return `<blockquote>${line !== '' ? `<p>${line}</p>` : ''}${nested}</blockquote>`;
			case 'image': {
				const src = String(data['src'] ?? '');
				const alt = String(data['alt'] ?? '');
				return /^https?:\/\//i.test(src)
					? `<p><img src="${escape(src)}" alt="${escape(alt)}"></p>`
					: alt !== ''
						? `<p>${escape(alt)}</p>`
						: '';
			}
			case 'link': {
				const src = String(data['src'] ?? '');
				const name = String(data['name'] ?? '') || src;
				return src !== '' ? `<p><a href="${escape(src)}">${escape(name)}</a></p>` : '';
			}
			case 'file':
				return `<p>${escape(String(data['name'] ?? data['src'] ?? ''))}</p>`;
			default:
				break;
		}
	}
	// Text, a toggle or a column: its line, then its blocks
	return `${line !== '' || nested === '' ? `<p>${line}</p>` : ''}${nested}`;
}

function tableHtml(table: Node): string {
	let out = '<table>';
	table.forEach((row, _offset, index) => {
		const tag = index === 0 ? 'th' : 'td';
		out += index === 0 ? '<thead><tr>' : index === 1 ? '<tbody><tr>' : '<tr>';
		row.forEach((cell) => {
			out += `<${tag}>${inlineHtml(cell)}</${tag}>`;
		});
		out += index === 0 ? '</tr></thead>' : '</tr>';
	});
	return `${out}${table.childCount > 1 ? '</tbody>' : ''}</table>`;
}

/** A line's text with its formatting, each mark as a tag around the text it covers */
function inlineHtml(parent: Node): string {
	let out = '';
	parent.forEach((child) => {
		let html = leafHtml(child);
		for (const mark of [...child.marks].reverse()) {
			html = wrap(mark, html);
		}
		out += html;
	});
	return out;
}

function leafHtml(node: Node): string {
	const isBreak = node.type.name === 'hard_break' || node.type.name === 'soft_break';
	return isBreak ? '<br>' : escape(node.isText ? (node.text ?? '') : leafText(node));
}

/** An inline node's text as other apps read it: a page link's label, a date as written, an equation's TeX */
export function leafText(node: Node): string {
	switch (node.type.name) {
		case 'hard_break':
		case 'soft_break':
			return '\n';
		case 'wiki_link': {
			const label = node.attrs['label'] as string | null;
			const target = String(node.attrs['target']);
			return label ?? target.split('/').pop() ?? target;
		}
		case 'date':
			return mentionText(node);
		case 'math_inline':
			return String(node.attrs['text']);
		default:
			return String(node.attrs['label'] ?? node.textContent);
	}
}

function wrap(mark: Mark, html: string): string {
	switch (mark.type.name) {
		case 'strong':
			return `<strong>${html}</strong>`;
		case 'em':
			return `<em>${html}</em>`;
		case 'strike':
			return `<s>${html}</s>`;
		case 'underline':
			return `<u>${html}</u>`;
		case 'code':
			return `<code>${html}</code>`;
		case 'highlight':
			return `<mark>${html}</mark>`;
		case 'link': {
			// Only an address a link in a page may carry, see `safeHref`
			const href = safeHref(String(mark.attrs['url']));
			return href != null ? `<a href="${escape(href)}">${html}</a>` : html;
		}
		default:
			return html;
	}
}

function listOf(node: Node, registry: BlockRegistry): { tag: 'ul' | 'ol'; kind: string } | null {
	const form = registry.get(blockAttrs(node).kind)?.markdown;
	if (form == null || !('list' in form)) {
		return null;
	}
	return { tag: form.list === 'ordered' ? 'ol' : 'ul', kind: form.list };
}

function children(node: Node): Node[] {
	const out: Node[] = [];
	node.forEach((child) => out.push(child));
	return out;
}

function escape(text: string): string {
	return text
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');
}
