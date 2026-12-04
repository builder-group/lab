import { useEventCallback } from 'feature-react/state';
import { baseKeymap } from 'prosemirror-commands';
import { history, redo, undo } from 'prosemirror-history';
import { keymap } from 'prosemirror-keymap';
import type { Node } from 'prosemirror-model';
import { EditorState, TextSelection, type Plugin } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import React from 'react';
import { commands, openLink } from '@/environment';
import { cn } from '@/lib';
import type { TLinkSearch } from '../chrome/link-query';
import { LinkSearch } from '../chrome/LinkSearch';
import type { TMdInline } from '../markdown/ast';
import { markdownHost } from '../markdown/host';
import { editInlines, labelText } from '../model/inline';
import { mentionText, titleSchema } from '../model/schema';
import type { TBlockHost } from '../spec/host';
import { BlockPortalOutlet, BlockPortals } from '../view/BlockPortals';
import { inlineViews, linkClicks, typedLinks } from '../view/inline-views';

/**
 * A page's title on the editor's own inline nodes, limited to one line: text, date mentions and page links, which
 * draw, open and edit as they do in the text, with the same `@` and `[[` menu. Enter, ↓ and → at its end hand the
 * caret to the text, Escape leaves it, and leaving it renames the page. It reads the title as the engine's inline
 * nodes, `parts`, and gives it back as the edit tree's, which Rust writes into `title:` (`kioku_format::title`).
 */
export const TitleEditor: React.FC<TTitleEditorProps> = (props) => {
	const {
		parts,
		text,
		path,
		readOnly,
		isTemplate,
		placeholder,
		label,
		className,
		ariaInvalid,
		ariaDescribedBy,
		handleRef,
		LinkSearchPopup
	} = props;
	const rootRef = React.useRef<HTMLDivElement>(null);
	const viewRef = React.useRef<EditorView | null>(null);
	// The state and focus of a view taken down, for the one made after it
	const keptRef = React.useRef<{ state: EditorState; hasFocus: boolean } | null>(null);
	// The title as last read or left, by what it says (`titleKey`), which an edit is compared to, so leaving it unchanged
	// renames nothing. Leaving it commits the title typed, which the file holds from then on, also before its new
	// reading arrives.
	const readRef = React.useRef<string | null>(null);
	// The title as read before it was left changed, which a refused rename shows again (`reset`)
	const committedFromRef = React.useRef<string | null>(null);
	const handleChange = useEventCallback(props.onChange);
	const handleCommit = useEventCallback(props.onCommit);
	const handleEnter = useEventCallback(props.onEnter);
	const handleDown = useEventCallback(props.onDown);
	const handleOpenLink = useEventCallback(props.openLink);
	const handleWatchLinkIcon = useEventCallback(props.watchLinkIcon);
	const [linkSearch] = React.useState(() => new LinkSearch());
	const [portals] = React.useState(() => new BlockPortals());
	// What a mention's and a link's views ask of the app
	const [host] = React.useState<TBlockHost>(() => ({
		openLink: (target) => handleOpenLink(target),
		openUrl: (url) => openLink('url', url),
		watchLinkIcon: (target, onIcon) => handleWatchLinkIcon(target, onIcon),
		DatabaseView: () => null,
		blockSettings: (body) => commands.blockSettings(body),
		withBlockSettings: (name, body, change) => commands.withBlockSettings(name, body, change)
	}));
	// The title's keys and menus; the `@` and `[[` menu takes keys first while it shows
	const [plugins] = React.useState<Plugin[]>(() => [
		linkSearch.plugin(),
		typedLinks((typed) => markdownHost.parse(typed)),
		linkClicks(
			(target) => handleOpenLink(target),
			(url) => openLink('url', url)
		),
		keymap({
			'Enter': (state, dispatch) => {
				const { from, to, empty } = state.selection;
				const end = state.doc.content.size;
				// Enter in the middle splits the title, the rest going on in the text; at its start the title stays
				const rest = empty && from > 0 ? state.doc.textBetween(from, end, '', leafText) : '';
				if (dispatch != null && (rest !== '' || !empty)) {
					dispatch(state.tr.delete(from, rest !== '' ? end : to));
				}
				handleEnter(rest.trimStart());
				return true;
			},
			'ArrowDown': () => {
				handleDown();
				return true;
			},
			'ArrowRight': (state) => {
				const { empty, from } = state.selection;
				if (!empty || from !== state.doc.content.size) {
					return false;
				}
				handleDown();
				return true;
			},
			// Home and End go to the title's start and end, as in the text
			'Home': (state, dispatch) => {
				dispatch?.(state.tr.setSelection(TextSelection.create(state.doc, 0)));
				return true;
			},
			'End': (state, dispatch) => {
				dispatch?.(state.tr.setSelection(TextSelection.create(state.doc, state.doc.content.size)));
				return true;
			},
			'Escape': (_state, _dispatch, view) => {
				view?.dom.blur();
				return true;
			},
			'Mod-z': undo,
			'Mod-Shift-z': redo,
			'Mod-y': redo
		}),
		keymap(baseKeymap),
		history()
	]);
	const isReadOnlyRef = React.useRef(readOnly);
	React.useEffect(() => {
		isReadOnlyRef.current = readOnly;
	});

	React.useEffect(() => {
		const root = rootRef.current;
		if (root == null) {
			return;
		}
		const view: EditorView = new EditorView(root, {
			state:
				keptRef.current?.state ?? EditorState.create({ doc: titleSchema.node('doc'), plugins }),
			nodeViews: inlineViews({ host, portals }),
			editable: () => !isReadOnlyRef.current,
			// A title that can't be edited, such as a locked page's, is the page's heading, named by its words
			attributes: (): Record<string, string> =>
				isReadOnlyRef.current
					? { 'role': 'heading', 'aria-level': '1', 'data-placeholder': placeholder }
					: { 'role': 'textbox', 'aria-label': label, 'data-placeholder': placeholder },
			dispatchTransaction: (tr) => {
				view.updateState(view.state.apply(tr));
				showPlaceholder(view);
				if (tr.docChanged) {
					handleChange({
						content: titleContent(view.state.doc),
						text: isAllText(view.state.doc) ? view.state.doc.textContent : null,
						isChanged: titleKey(view.state.doc) !== readRef.current
					});
				}
			},
			handleDOMEvents: {
				blur: () => {
					linkSearch.close();
					// The title as the file will hold it, without the spaces at its ends, such as the one after a mention
					const { doc } = view.state;
					const first = doc.firstChild?.text ?? '';
					const last = doc.lastChild?.text ?? '';
					const end = last.length - last.trimEnd().length;
					const tr = view.state.tr.delete(doc.content.size - end, doc.content.size);
					const start = first.length - first.trimStart().length;
					tr.delete(0, Math.min(start, tr.doc.content.size));
					if (tr.docChanged) {
						view.dispatch(tr);
					}
					const key = titleKey(view.state.doc);
					if (key !== readRef.current) {
						committedFromRef.current = readRef.current;
						readRef.current = key;
					}
					handleCommit();
					return false;
				}
			},
			// One line: pasted text goes in as text, its line endings as spaces
			handlePaste: (pasted, event) => {
				const plain = event.clipboardData?.getData('text/plain') ?? '';
				pasted.dispatch(pasted.state.tr.insertText(plain.replace(/\s*[\r\n]+\s*/g, ' ')));
				return true;
			}
		});
		viewRef.current = view;
		showPlaceholder(view);
		// A view made again, as React's development checks make it, goes on where the one before left off
		if (keptRef.current?.hasFocus === true) {
			view.focus();
		}
		return () => {
			keptRef.current = { state: view.state, hasFocus: view.hasFocus() };
			viewRef.current = null;
			view.destroy();
			portals.destroy();
		};
		// One view per title; the title as read reaches it below
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	// The title as read: again when it changes on disk or by a rename, unless the person is typing in it
	React.useEffect(() => {
		const view = viewRef.current;
		if (view == null) {
			return;
		}
		const doc = titleSchema.node('doc', null, parts != null ? titleNodes(parts) : textNodes(text));
		const key = titleKey(doc);
		const isTyping = view.hasFocus() && titleKey(view.state.doc) !== readRef.current;
		// The title as left: its rename landed
		if (key === readRef.current) {
			committedFromRef.current = null;
			return;
		}
		// A reading of the title as it was before it was left is the file before its rename, which reads again after
		if (key === committedFromRef.current || isTyping) {
			return;
		}
		readRef.current = key;
		committedFromRef.current = null;
		view.updateState(EditorState.create({ doc, plugins }));
		showPlaceholder(view);
	}, [parts, text, plugins]);

	React.useEffect(() => {
		const view = viewRef.current;
		if (view != null) {
			isReadOnlyRef.current = readOnly;
			view.setProps({ editable: () => !readOnly });
		}
	}, [readOnly]);

	React.useImperativeHandle(
		handleRef,
		(): TTitleEditorHandle => ({
			focusEnd: () => {
				const view = viewRef.current;
				if (view == null) {
					return;
				}
				view.focus();
				const { doc } = view.state;
				view.dispatch(view.state.tr.setSelection(TextSelection.create(doc, doc.content.size)));
			},
			typeAtEnd: (typed) => {
				const view = viewRef.current;
				if (view == null || typed === '') {
					return;
				}
				const tr = view.state.tr.insertText(typed, view.state.doc.content.size);
				view.dispatch(tr.setSelection(TextSelection.create(tr.doc, tr.doc.content.size)));
			},
			reset: () => {
				const view = viewRef.current;
				const before = committedFromRef.current ?? readRef.current;
				if (view == null || before == null) {
					return;
				}
				readRef.current = before;
				committedFromRef.current = null;
				const read = JSON.parse(before) as TEditTitleNode[];
				view.updateState(EditorState.create({ doc: docOfEdit(read), plugins }));
				showPlaceholder(view);
			}
		}),
		[plugins]
	);

	return (
		<>
			<div
				ref={rootRef}
				className={cn('kioku-kernel kioku-title', className)}
				aria-invalid={ariaInvalid}
				aria-describedby={ariaDescribedBy}
			/>
			<BlockPortalOutlet portals={portals} host={host} pagePath={path} readOnly={readOnly} />
			<LinkSearchPopup search={linkSearch} isTemplate={isTemplate} />
		</>
	);
};

export interface TTitleEditorProps {
	/** The title's inline nodes as the engine read them, `null` for a title that is text, such as a file name */
	parts: readonly TMdInline[] | null;
	/** The title as text, for a title without `parts` */
	text: string;
	/** The page the title is of, whose links its links are */
	path: string;
	readOnly: boolean;
	/** A template's title, whose `@` menu offers the day a page is made from it */
	isTemplate: boolean;
	placeholder: string;
	label: string;
	className?: string;
	ariaInvalid?: boolean;
	ariaDescribedBy?: string;
	handleRef?: React.Ref<TTitleEditorHandle>;
	/** The title typed, see `TTitleEdit` */
	onChange: (edit: TTitleEdit) => void;
	/** The title lost the caret: the page renames to it */
	onCommit: () => void;
	/** Enter: the text goes on with `rest`, the title after the caret as text, which the title no longer holds */
	onEnter: (rest: string) => void;
	/** ↓, or → at the title's end */
	onDown: () => void;
	openLink: (target: string) => void;
	watchLinkIcon: TBlockHost['watchLinkIcon'];
	LinkSearchPopup: React.FC<{ search: TLinkSearch; isTemplate: boolean }>;
}

/** The title as typed */
export interface TTitleEdit {
	/** As the edit tree's inline nodes, JSON, which `retitle_page` takes as `{ content }` */
	content: string;
	/** As its text while it holds only text, which shows as it is; `null` with a mention or a link */
	text: string | null;
	/** Whether it differs from the title as read */
	isChanged: boolean;
}

export interface TTitleEditorHandle {
	focusEnd: () => void;
	/** Types `typed` at the title's end, as keys typed before a new page's title showed */
	typeAtEnd: (typed: string) => void;
	/** Shows the title as read again, as after a refused rename */
	reset: () => void;
}

type TEditTitleNode = ReturnType<typeof editInlines>[number];

/** The engine's inline nodes of a title, text, date mentions and page links, as the title's nodes */
function titleNodes(parts: readonly TMdInline[]): Node[] {
	return parts.flatMap((part): Node[] => {
		switch (part.type) {
			case 'text':
				return textNodes(part.text);
			case 'date':
				return [
					titleSchema.node('date', { start: part.start ?? null, end: part.end ?? null, md: part })
				];
			case 'wiki_link':
				return [
					titleSchema.node('wiki_link', {
						target: part.target,
						heading: part.heading ?? null,
						label: part.children.length > 0 ? labelText(part.children) : null,
						md: part
					})
				];
			default:
				return [];
		}
	});
}

/** The title's edit tree as its nodes again, as it was read */
function docOfEdit(nodes: readonly TEditTitleNode[]): Node {
	const content = nodes.flatMap((node): Node[] => {
		switch (node.type) {
			case 'text':
				return textNodes(node.text);
			case 'date':
				return [titleSchema.node('date', { start: node.start ?? null, end: node.end ?? null })];
			case 'wiki_link':
				return [
					titleSchema.node('wiki_link', {
						target: node.target,
						heading: node.heading ?? null,
						label:
							node.children.length > 0
								? node.children.map((child) => ('text' in child ? child.text : '')).join('')
								: null
					})
				];
			default:
				return [];
		}
	});
	return titleSchema.node('doc', null, content);
}

function textNodes(text: string): Node[] {
	return text !== '' ? [titleSchema.text(text)] : [];
}

/** The title as the edit tree's inline nodes, JSON */
function titleContent(doc: Node): string {
	const nodes: Node[] = [];
	doc.forEach((node) => nodes.push(node));
	return JSON.stringify(editInlines(nodes));
}

/**
 * What a title says, the same however it came: a mention or link by its fields rather than as it was written, so the
 * reading of a title as it was left is known as such
 */
function titleKey(doc: Node): string {
	const nodes: Node[] = [];
	doc.forEach((node) =>
		nodes.push(
			node.attrs['md'] != null
				? node.type.create({ ...node.attrs, md: null }, null, node.marks)
				: node
		)
	);
	return JSON.stringify(editInlines(nodes));
}

function isAllText(doc: Node): boolean {
	let isText = true;
	doc.forEach((node) => {
		isText &&= node.isText;
	});
	return isText;
}

/** A mention's and a link's text where the title's rest goes on in the text after Enter */
function leafText(node: Node): string {
	return node.type.name === 'date' ? `@${mentionText(node)}` : (node.attrs['target'] as string);
}

/** The placeholder shows on an empty title, a read-only one too */
function showPlaceholder(view: EditorView): void {
	view.dom.classList.toggle('is-empty', view.state.doc.content.size === 0);
}
