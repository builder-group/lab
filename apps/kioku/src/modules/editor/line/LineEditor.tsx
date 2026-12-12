import { useEventCallback } from 'feature-react/state';
import { baseKeymap } from 'prosemirror-commands';
import { history, redo, undo } from 'prosemirror-history';
import { keymap } from 'prosemirror-keymap';
import type { Node } from 'prosemirror-model';
import { EditorState, TextSelection, type Plugin } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import React from 'react';
import { openLink } from '@/environment';
import { cn } from '@/lib';
import type { TLinkSearch } from '../chrome/link-query';
import { LinkSearch } from '../chrome/LinkSearch';
import { markdownHost } from '../markdown/host';
import { editInlines } from '../model/inline';
import { lineSchema, mentionText } from '../model/schema';
import type { TBlockHost, TLinkPress } from '../spec/host';
import { BlockPortalOutlet, BlockPortals } from '../view/BlockPortals';
import { inlineViews, linkClicks, typedLinks } from '../view/inline-views';
import { PageEditorView } from '../view/PageEditorView';
import { WRITING_ATTRIBUTES } from '../view/writing-attributes';
import { linePieces, type TLine } from './line-pieces';
import { lineKey, LineReading } from './line-reading';

/**
 * A line of text on the editor's own inline nodes, wherever one is typed: a page's title, its name in a table's cell,
 * on a card or in the sidebar, and a text property's value. It holds text, date mentions and page links, which draw,
 * open and edit as they do in a page's text, with the same `@` and `[[` menu. It reads the line as the engine's inline
 * nodes and gives it back as the edit tree's, which Rust writes. Escape leaves it, after it closed an open menu, and
 * the caret in a mention's date picker is still in it.
 */
export const LineEditor: React.FC<TLineEditorProps> = (props) => {
	const {
		line,
		path,
		readOnly = false,
		isTemplate = false,
		hasLineBreaks = false,
		placeholder = '',
		label,
		className,
		ariaInvalid,
		ariaDescribedBy,
		autoFocus = null,
		initialText = null,
		handleRef,
		LinkSearchPopup
	} = props;
	const rootRef = React.useRef<HTMLDivElement>(null);
	const viewRef = React.useRef<EditorView | null>(null);
	// The state and focus of a view taken down, for the one made after it
	const keptRef = React.useRef<{ state: EditorState; hasFocus: boolean } | null>(null);
	const isStartedRef = React.useRef(false);
	// Set while focus has left the line and may only have gone to its date picker, see `leave`
	const leavingRef = React.useRef<number | null>(null);
	const [reading] = React.useState(() => new LineReading());
	const handleChange = useEventCallback(props.onChange);
	const handleLeave = useEventCallback(props.onLeave);
	// What was typed loses the spaces at its ends as it is left, such as the one after a mention
	const trim = (): void => {
		const view = viewRef.current;
		if (view != null && reading.isChanged(lineKey(view.state.doc))) {
			trimEnds(view);
		}
	};
	// Run what the caller does with a key, answering whether it does anything with it
	const handleDown = useEventCallback((): boolean => taken(props.onDown));
	const handleEnter = useEventCallback((): boolean => taken(props.onEnter, trim));
	const handleEscape = useEventCallback((): boolean => taken(props.onEscape, trim));
	const handleTab = useEventCallback((): boolean => taken(props.onTab, trim));
	const handleLineBreak = useEventCallback((view: EditorView | undefined): boolean => {
		if (!hasLineBreaks) {
			return handleEnter() || leaveLine(view);
		}
		view?.dispatch(view.state.tr.insertText('\n').scrollIntoView());
		return true;
	});
	const handleOpenLink = useEventCallback(props.openLink);
	const handleWatchLinkIcon = useEventCallback(props.watchLinkIcon);
	const [linkSearch] = React.useState(() => new LinkSearch());
	const [portals] = React.useState(() => new BlockPortals());
	// What a mention's and a link's views ask of the app
	const [host] = React.useState<TBlockHost>(() => ({
		links: {
			openPage: (target, press) => handleOpenLink(target, press),
			openUrl: (url) => openLink('url', url),
			watchIcon: (target, onIcon) => handleWatchLinkIcon(target, onIcon)
		}
	}));
	// The line's keys and menus; the `@` and `[[` menu takes keys first while it shows
	const [plugins] = React.useState<Plugin[]>(() => {
		return [
			linkSearch.plugin(),
			typedLinks((typed) => markdownHost.parse(typed)),
			linkClicks(
				(target, press) => handleOpenLink(target, press),
				(url) => openLink('url', url)
			),
			keymap({
				'Enter': (_state, _dispatch, view) => handleEnter() || leaveLine(view),
				'Shift-Enter': (_state, _dispatch, view) => handleLineBreak(view),
				'Mod-Enter': (_state, _dispatch, view) => handleEnter() || leaveLine(view),
				'Tab': () => handleTab(),
				'Shift-Tab': () => handleTab(),
				'ArrowDown': () => handleDown(),
				'ArrowRight': ({ doc, selection }) =>
					selection.empty && selection.from === doc.content.size && handleDown(),
				// Home and End go to the line's start and end, as in the text
				'Home': (state, dispatch) => {
					const at = lineAround(state).start;
					dispatch?.(state.tr.setSelection(TextSelection.create(state.doc, at)));
					return true;
				},
				'End': (state, dispatch) => {
					const at = lineAround(state).end;
					dispatch?.(state.tr.setSelection(TextSelection.create(state.doc, at)));
					return true;
				},
				'Escape': (_state, _dispatch, view) => handleEscape() || leaveLine(view),
				'Mod-z': undo,
				'Mod-Shift-z': redo,
				'Mod-y': redo
			}),
			keymap(baseKeymap),
			history()
		];
	});
	const isReadOnlyRef = React.useRef(readOnly);
	React.useEffect(() => {
		isReadOnlyRef.current = readOnly;
	});

	const leave = useEventCallback((): void => {
		const view = viewRef.current;
		if (view == null) {
			return;
		}
		trim();
		reading.leave(lineKey(view.state.doc));
		handleLeave();
	});
	const stay = (): void => {
		if (leavingRef.current != null) {
			window.clearTimeout(leavingRef.current);
			leavingRef.current = null;
		}
	};
	// Once the focus has landed: React passes the focus of a mention's date picker up to here, as it does its blur
	const leaveUnlessBack = (): void => {
		stay();
		leavingRef.current = window.setTimeout(() => {
			leavingRef.current = null;
			leave();
		}, 0);
	};

	// Before anything shows, so a key pressed right after the one that opened the line is its
	React.useLayoutEffect(() => {
		const root = rootRef.current;
		if (root == null) {
			return;
		}
		const view: EditorView = new PageEditorView(root, {
			state: keptRef.current?.state ?? EditorState.create({ doc: lineSchema.node('doc'), plugins }),
			nodeViews: inlineViews({ host, portals }),
			editable: () => !isReadOnlyRef.current,
			// A title that can't be edited, such as a locked page's, is the page's heading, named by its words
			attributes: (): Record<string, string> =>
				isReadOnlyRef.current
					? { 'role': 'heading', 'aria-level': '1', 'data-placeholder': placeholder, 'dir': 'auto' }
					: {
							...WRITING_ATTRIBUTES,
							'dir': 'auto',
							'role': 'textbox',
							'aria-label': label,
							'data-placeholder': placeholder
						},
			dispatchTransaction: (tr) => {
				view.updateState(view.state.apply(tr));
				showPlaceholder(view);
				if (tr.docChanged) {
					handleChange({
						content: lineContent(view.state.doc),
						text: isAllText(view.state.doc) ? view.state.doc.textContent : null,
						isChanged: reading.isChanged(lineKey(view.state.doc))
					});
				}
			},
			handleDOMEvents: {
				blur: () => {
					linkSearch.close();
					return false;
				}
			},
			// Pasted text goes in as text, its line endings as spaces where the line holds none
			handlePaste: (pasted, event) => {
				const plain = event.clipboardData?.getData('text/plain') ?? '';
				const text = hasLineBreaks
					? plain.replace(/\r\n?/g, '\n')
					: plain.replace(/\s*[\r\n]+\s*/g, ' ');
				pasted.dispatch(pasted.state.tr.insertText(text));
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
			// Left and taken down at once, such as by a press that opens another page
			if (leavingRef.current != null) {
				window.clearTimeout(leavingRef.current);
				leavingRef.current = null;
				leave();
			}
			keptRef.current = { state: view.state, hasFocus: view.hasFocus() };
			viewRef.current = null;
			view.destroy();
			portals.destroy();
		};
		// One view per line; the line as read reaches it below
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	// The line as read: again when it changes on disk or by a rename, unless the person is typing in it
	React.useLayoutEffect(() => {
		const view = viewRef.current;
		if (view == null) {
			return;
		}
		const doc = lineSchema.node('doc', null, lineNodes(line));
		const isTyping = view.hasFocus() && reading.isChanged(lineKey(view.state.doc));
		if (!reading.receive(lineKey(doc), isTyping)) {
			return;
		}
		const state = EditorState.create({ doc, plugins });
		// The caret stays where it was in a line that has it
		const { anchor, head } = view.state.selection;
		const at = (pos: number): number => Math.min(pos, doc.content.size);
		view.updateState(
			view.hasFocus()
				? state.apply(state.tr.setSelection(TextSelection.create(doc, at(anchor), at(head))))
				: state
		);
		showPlaceholder(view);
	}, [line, plugins, reading]);

	// A line that opens to be typed in takes the caret once it is read, after what it opened with
	React.useLayoutEffect(() => {
		const view = viewRef.current;
		if (view == null || isStartedRef.current) {
			return;
		}
		isStartedRef.current = true;
		if (initialText != null) {
			const { tr, doc } = view.state;
			view.dispatch(tr.insertText(initialText, 0, doc.content.size));
		}
		if (autoFocus != null) {
			focusLine(view, autoFocus);
		}
		// Once, as the line opens
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	React.useEffect(() => {
		const view = viewRef.current;
		if (view != null) {
			isReadOnlyRef.current = readOnly;
			view.setProps({ editable: () => !readOnly });
		}
	}, [readOnly]);

	React.useImperativeHandle(
		handleRef,
		(): TLineEditorHandle => ({
			focusEnd: () => {
				if (viewRef.current != null) {
					focusLine(viewRef.current, 'end');
				}
			},
			typeAtEnd: (typed) => {
				const view = viewRef.current;
				if (view == null || typed === '') {
					return;
				}
				const tr = view.state.tr.insertText(typed, view.state.doc.content.size);
				view.dispatch(tr.setSelection(TextSelection.create(tr.doc, tr.doc.content.size)));
			},
			takeRest: () => {
				const view = viewRef.current;
				if (view == null) {
					return '';
				}
				const { from, to, empty } = view.state.selection;
				const end = view.state.doc.content.size;
				const rest = empty && from > 0 ? view.state.doc.textBetween(from, end, '', leafText) : '';
				if (rest !== '' || !empty) {
					view.dispatch(view.state.tr.delete(from, rest !== '' ? end : to));
				}
				return rest.trimStart();
			},
			clear: () => {
				const view = viewRef.current;
				if (view != null) {
					view.updateState(EditorState.create({ doc: lineSchema.node('doc'), plugins }));
					showPlaceholder(view);
				}
			},
			reset: () => {
				const view = viewRef.current;
				const before = view == null ? null : reading.reset();
				if (view == null || before == null) {
					return;
				}
				const doc = lineSchema.node('doc', null, lineNodes({ content: before }));
				view.updateState(EditorState.create({ doc, plugins }));
				showPlaceholder(view);
			}
		}),
		[plugins, reading]
	);

	return (
		<div
			className="contents"
			onFocus={stay}
			onBlur={leaveUnlessBack}
			onPointerDown={keepInMenus}
			onMouseDown={keepInMenus}
			onMouseUp={keepInMenus}
			onClick={keepInMenus}
			onKeyDown={keepInMenus}
		>
			<div
				ref={rootRef}
				className={cn('kioku-kernel kioku-line', className)}
				aria-invalid={ariaInvalid}
				aria-describedby={ariaDescribedBy}
			/>
			<BlockPortalOutlet portals={portals} host={host} pagePath={path} readOnly={readOnly} />
			<LinkSearchPopup search={linkSearch} isTemplate={isTemplate} />
		</div>
	);
};

export interface TLineEditorProps {
	/** The line as read */
	line: TLine;
	/** The page the line is of, whose links its links are */
	path: string;
	readOnly?: boolean;
	/** A template's line, whose `@` menu offers the day a page is made from it */
	isTemplate?: boolean;
	/** Whether ⇧Enter breaks the line and pasted text keeps its line endings, as a text property's value */
	hasLineBreaks?: boolean;
	placeholder?: string;
	label: string;
	className?: string;
	ariaInvalid?: boolean;
	ariaDescribedBy?: string;
	/** Takes the caret as it opens, at its end, or with all of it selected */
	autoFocus?: 'end' | 'all' | null;
	/** What it opens with in place of the line, such as the key that opened it, typed as far as `onChange` goes */
	initialText?: string | null;
	handleRef?: React.Ref<TLineEditorHandle>;
	/** The line typed, see `TLineEdit` */
	onChange: (edit: TLineEdit) => void;
	/** The line lost the caret, for good rather than to its date picker, and no longer changes */
	onLeave: () => void;
	/** Enter, and Escape, each once no menu is open; without it, the key takes the caret away */
	onEnter?: () => void;
	onEscape?: () => void;
	/** Tab and ⇧Tab, once no menu is open */
	onTab?: () => void;
	/** ↓, or → at the line's end */
	onDown?: () => void;
	openLink: (target: string, press?: TLinkPress) => void;
	watchLinkIcon: TBlockHost['links']['watchIcon'];
	LinkSearchPopup: React.FC<{ search: TLinkSearch; isTemplate: boolean }>;
}

/** The line as typed */
export interface TLineEdit {
	/** As the edit tree's inline nodes, JSON, which Rust writes */
	content: string;
	/** As its text while it holds only text, which shows as it is; `null` with a mention or a link */
	text: string | null;
	/** Whether it differs from the line as read */
	isChanged: boolean;
}

export interface TLineEditorHandle {
	focusEnd: () => void;
	/** Types `typed` at the line's end, as keys typed before a new page's title showed */
	typeAtEnd: (typed: string) => void;
	/** Takes the text after the caret out of the line, such as for the page's text to go on with after Enter */
	takeRest: () => string;
	/** Empties the line for the next one, without an edit */
	clear: () => void;
	/** Shows the line as read again, as after a refused rename */
	reset: () => void;
}

// Takes the caret out of the line
function leaveLine(view: EditorView | undefined): boolean {
	view?.dom.blur();
	return true;
}

// Runs what the caller does with a key, if it does anything with it, after `before`
function taken(onKey: (() => void) | undefined, before?: () => void): boolean {
	if (onKey == null) {
		return false;
	}
	before?.();
	onKey();
	return true;
}

// Keys and presses in the line's menus and date picker, which React passes up the tree, are no presses of the cell,
// card or row the line is in
function keepInMenus(event: React.SyntheticEvent): void {
	if (!event.currentTarget.contains(event.target as globalThis.Node)) {
		event.stopPropagation();
	}
}

function focusLine(view: EditorView, caret: 'end' | 'all'): void {
	view.focus();
	const { doc, tr } = view.state;
	const { size } = doc.content;
	view.dispatch(tr.setSelection(TextSelection.create(doc, caret === 'all' ? 0 : size, size)));
}

/** The start and end of the line the caret is in, between the line breaks around it */
function lineAround({ doc, selection }: EditorState): { start: number; end: number } {
	// A mention or a link counts as the one position it is
	const text = doc.textBetween(0, doc.content.size, '', '\ufffc');
	const end = text.indexOf('\n', selection.head);
	return {
		start: text.slice(0, selection.head).lastIndexOf('\n') + 1,
		end: end === -1 ? text.length : end
	};
}

function trimEnds(view: EditorView): void {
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
}

function lineNodes(line: TLine): Node[] {
	return linePieces(line).flatMap((piece) => {
		switch (piece.type) {
			case 'text':
				return piece.text !== '' ? [lineSchema.text(piece.text)] : [];
			case 'date':
				return [
					lineSchema.node('date', { start: piece.start, end: piece.end, md: piece.md ?? null })
				];
			case 'link': {
				const { target, heading, label, md = null } = piece;
				return [lineSchema.node('wiki_link', { target, heading, label, md })];
			}
		}
	});
}

/** The line as the edit tree's inline nodes, JSON */
function lineContent(doc: Node): string {
	const nodes: Node[] = [];
	doc.forEach((node) => nodes.push(node));
	return JSON.stringify(editInlines(nodes));
}

function isAllText(doc: Node): boolean {
	let isText = true;
	doc.forEach((node) => {
		isText &&= node.isText;
	});
	return isText;
}

/** A mention's and a link's text where the line's rest goes on in the text after Enter */
function leafText(node: Node): string {
	return node.type.name === 'date' ? `@${mentionText(node)}` : (node.attrs['target'] as string);
}

/** The placeholder shows on an empty line, a read-only one too */
function showPlaceholder(view: EditorView): void {
	view.dom.classList.toggle('is-empty', view.state.doc.content.size === 0);
}
