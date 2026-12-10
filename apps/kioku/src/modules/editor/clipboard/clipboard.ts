import { Fragment, Slice, type Node } from 'prosemirror-model';
import { Plugin, PluginKey } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { CellSelection } from '../ops/cell-selection';
import type { BlockRegistry } from '../spec/registry';
import { leafText, toHtml } from './to-html';

/*
 * What a copy puts on the clipboard, and how a paste knows Kioku's own copies. A copy writes plain text and HTML, so
 * other apps get formatted text. Selected blocks write their Markdown as the file has it, with `data-kioku-markdown`
 * on the HTML; selected text is kept as copied for the next paste in this window, with `data-kioku-copy`, so a page
 * pastes it with everything it had, page links, dates and colors included.
 */

/** Copies and cuts selected text, as `toHtml` and plain text, and keeps it for the next paste in this window */
export function copyPlugin(registry: BlockRegistry): Plugin {
	const copy = (view: EditorView, event: ClipboardEvent, isCut: boolean): boolean => {
		const { selection } = view.state;
		const data = event.clipboardData;
		if (selection.empty || data == null) {
			return false;
		}
		const slice = selection.content();
		const text = selection instanceof CellSelection ? selection.text() : plainText(slice.content);
		event.preventDefault();
		data.clearData();
		data.setData('text/plain', text);
		data.setData('text/html', `<div ${COPY_MARK}="">${toHtml(slice.content, registry)}</div>`);
		lastCopied = { text, slice };
		if (isCut && view.editable) {
			view.dispatch(view.state.tr.deleteSelection().scrollIntoView().setMeta('uiEvent', 'cut'));
		}
		return true;
	};
	return new Plugin({
		key: new PluginKey('kioku-kernel-copy'),
		props: {
			handleDOMEvents: {
				copy: (view, event) => copy(view, event, false),
				cut: (view, event) => copy(view, event, true)
			}
		}
	});
}

/**
 * The text this window copied last, when the clipboard still holds it, as new content for the page pasted into: the
 * spans of the page it came from no longer count, as for any pasted block
 */
export function ownCopy(data: DataTransfer): Slice | null {
	const isOwn =
		lastCopied != null &&
		data.getData('text/html').includes(COPY_MARK) &&
		data.getData('text/plain') === lastCopied.text;
	if (!isOwn || lastCopied == null) {
		return null;
	}
	const { slice } = lastCopied;
	return new Slice(fresh(slice.content), slice.openStart, slice.openEnd);
}

/** Whether the clipboard's plain text is Markdown as a page's file has it: Kioku's copied blocks, or Notion's */
export function isPageMarkdown(data: DataTransfer): boolean {
	return (
		data.getData('text/html').includes(MARKDOWN_MARK) ||
		Array.from(data.types).some((type) => type.startsWith('text/_notion'))
	);
}

/** Selected blocks' HTML beside their Markdown, which a paste in Kioku reads instead */
export function blocksHtml(blocks: readonly Node[], registry: BlockRegistry): string {
	return `<div ${MARKDOWN_MARK}="">${toHtml(blocks, registry)}</div>`;
}

/**
 * Writes plain text and HTML through the async clipboard, for copies that don't come from a copy event, such as ⌘C
 * on selected blocks. The text may still be on its way, as Markdown the engine writes; WebKit takes it as a promise
 * within the key press. Without `ClipboardItem` only the text is written.
 */
export async function writeClipboard(text: string | Promise<string>, html: string): Promise<void> {
	const { clipboard } = navigator;
	if (typeof ClipboardItem === 'undefined' || typeof clipboard.write !== 'function') {
		await clipboard.writeText(await text);
		return;
	}
	const blob = (type: string) => (value: string) => new Blob([value], { type });
	await clipboard.write([
		new ClipboardItem({
			'text/plain': Promise.resolve(text).then(blob('text/plain')),
			'text/html': blob('text/html')(html)
		})
	]);
}

// Text as other apps read it, with page links and dates as their text
function plainText(content: Fragment): string {
	return content.textBetween(0, content.size, '\n\n', leafText);
}

// Copied content made new: its spans belong to the text it was copied from, so they no longer count
function fresh(content: Fragment): Fragment {
	const nodes: Node[] = [];
	content.forEach((node) => {
		if (node.isText) {
			nodes.push(node);
			return;
		}
		const attrs = 'rev' in node.attrs ? { ...node.attrs, rev: -1 } : node.attrs;
		nodes.push(node.type.create(attrs, fresh(node.content), node.marks));
	});
	return Fragment.from(nodes);
}

let lastCopied: { text: string; slice: Slice } | null = null;

const COPY_MARK = 'data-kioku-copy';
const MARKDOWN_MARK = 'data-kioku-markdown';
