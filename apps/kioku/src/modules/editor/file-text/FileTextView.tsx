import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { yaml, yamlFrontmatter } from '@codemirror/lang-yaml';
import { syntaxHighlighting, syntaxTree } from '@codemirror/language';
import { search, searchKeymap } from '@codemirror/search';
import {
	Compartment,
	EditorState,
	RangeSetBuilder,
	Transaction,
	type Extension
} from '@codemirror/state';
import {
	Decoration,
	drawSelection,
	EditorView,
	highlightSpecialChars,
	keymap,
	lineNumbers,
	ViewPlugin,
	type DecorationSet,
	type KeyBinding,
	type ViewUpdate
} from '@codemirror/view';
import React from 'react';
import type { TFileTextHandle, TFileTextLanguage, TFileTextProps } from './FileText';
import { fileTextHighlight } from './highlight';
import { textChanges } from './text-changes';

/** The CodeMirror editor behind `FileText`, loaded with it */
export const FileTextView: React.FC<TFileTextProps> = (props) => {
	const {
		initial,
		language = 'markdown',
		readOnly = false,
		autoFocus = false,
		caret = 0,
		onReady,
		onChange,
		className
	} = props;
	const hostRef = React.useRef<HTMLDivElement>(null);
	const viewRef = React.useRef<EditorView | null>(null);
	const onChangeRef = React.useRef(onChange);
	const onReadyRef = React.useRef(onReady);
	const [editable] = React.useState(() => new Compartment());
	React.useEffect(() => {
		onChangeRef.current = onChange;
		onReadyRef.current = onReady;
	});

	// Made once; `initial` is read only here, later text comes through the handle's `receive`
	React.useEffect(() => {
		const host = hostRef.current;
		if (host == null) {
			return;
		}
		const view = new EditorView({
			parent: host,
			state: EditorState.create({
				doc: initial,
				extensions: [
					EXTENSIONS,
					LANGUAGES[language],
					editable.of(readOnlyExtension(readOnly)),
					EditorView.updateListener.of((update) => {
						const isOwn = update.transactions.some(
							(tr) => tr.annotation(Transaction.remote) !== true
						);
						if (update.docChanged && isOwn) {
							onChangeRef.current(update.state.doc.toString());
						}
					})
				]
			})
		});
		viewRef.current = view;
		const handle: TFileTextHandle = {
			text: () => view.state.doc.toString(),
			receive: (text) => {
				const changes = textChanges(view.state.doc.toString(), text);
				if (!changes.length) {
					return;
				}
				// Outside the undo history, which maps the person's own steps past it, as the page editor does
				view.dispatch({
					changes,
					annotations: [Transaction.remote.of(true), Transaction.addToHistory.of(false)]
				});
			}
		};
		onReadyRef.current?.(handle);
		if (autoFocus) {
			const at = Math.max(0, Math.min(caret, view.state.doc.length));
			view.dispatch({
				selection: { anchor: at },
				effects: EditorView.scrollIntoView(at, { y: 'center' })
			});
			view.focus();
		}
		return () => {
			onReadyRef.current?.(null);
			viewRef.current = null;
			view.destroy();
		};
		// The view is made once per mount; `readOnly` follows below
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	React.useEffect(() => {
		viewRef.current?.dispatch({ effects: editable.reconfigure(readOnlyExtension(readOnly)) });
	}, [editable, readOnly]);

	return <div ref={hostRef} className={className} data-file-text />;
};

function readOnlyExtension(readOnly: boolean): Extension {
	return [EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly)];
}

// MARK: - Frontmatter

/** The frontmatter's lines on the section tint, so the YAML reads as the page's properties */
const frontmatterTint = ViewPlugin.fromClass(
	class {
		decorations: DecorationSet;

		constructor(view: EditorView) {
			this.decorations = frontmatterLines(view.state);
		}

		update(update: ViewUpdate): void {
			if (update.docChanged || syntaxTree(update.startState) !== syntaxTree(update.state)) {
				this.decorations = frontmatterLines(update.state);
			}
		}
	},
	{ decorations: (plugin) => plugin.decorations }
);

const FRONTMATTER_LINE = Decoration.line({ class: 'cm-frontmatter' });

function frontmatterLines(state: EditorState): DecorationSet {
	const builder = new RangeSetBuilder<Decoration>();
	const frontmatter = syntaxTree(state).topNode.getChild('Frontmatter');
	if (frontmatter == null) {
		return builder.finish();
	}
	const last = state.doc.lineAt(Math.max(frontmatter.from, frontmatter.to - 1)).number;
	for (let n = state.doc.lineAt(frontmatter.from).number; n <= last; n++) {
		const line = state.doc.line(n);
		builder.add(line.from, line.from, FRONTMATTER_LINE);
	}
	return builder.finish();
}

// MARK: - Setup

// ⇧⌘\ leaves text mode and ⇧⌘G opens Versions, so CodeMirror's bindings of them go
function withoutAppKeys(bindings: readonly KeyBinding[]): KeyBinding[] {
	return bindings.filter((b) => b.key !== 'Shift-Mod-\\' && b.key !== 'Shift-Mod-g');
}

const theme = EditorView.theme({
	'&': {
		color: 'var(--base-content)',
		backgroundColor: 'transparent',
		// The page's code size, at a line height that keeps the text's rhythm
		fontSize: 'var(--content-code)',
		letterSpacing: 'var(--text-code-block--letter-spacing)'
	},
	'&.cm-focused': { outline: 'none' },
	'.cm-scroller': { fontFamily: 'var(--font-mono)', lineHeight: '1.6' },
	'.cm-content': { padding: '8px 0 48px', caretColor: 'var(--base-content)' },
	'.cm-line': { padding: '0 8px' },
	'.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--base-content)' },
	'&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection':
		{
			backgroundColor:
				'light-dark(color-mix(in oklab, var(--primary) 8%, transparent), color-mix(in oklab, var(--primary) 20%, transparent))'
		},
	'.cm-gutters': {
		backgroundColor: 'transparent',
		color: 'var(--faint)',
		border: 'none'
	},
	// A code editor's gutter, VS Code's: the numbers clear of the left edge and of the text
	'.cm-lineNumbers .cm-gutterElement': { padding: '0 12px 0 16px', minWidth: '28px' },
	'.cm-frontmatter': {
		backgroundColor: 'color-mix(in oklab, var(--base-content) 4%, transparent)'
	},
	'.cm-specialChar': { color: 'var(--faint)' },
	'.cm-searchMatch': {
		backgroundColor: 'color-mix(in oklch, var(--warning) 28%, transparent)',
		borderRadius: '2px'
	},
	'.cm-searchMatch.cm-searchMatch-selected': {
		backgroundColor: 'color-mix(in oklch, var(--warning) 55%, transparent)'
	},
	'.cm-panels': { backgroundColor: 'var(--base-300)', color: 'var(--base-content)' },
	'.cm-panels.cm-panels-top': {
		borderBottom: '0.5px solid color-mix(in oklab, var(--base-content) 9%, transparent)'
	},
	'.cm-panel.cm-search': {
		display: 'flex',
		flexWrap: 'wrap',
		alignItems: 'center',
		gap: '4px 6px',
		padding: '6px 28px 6px 8px',
		fontFamily: 'var(--font-sans)',
		fontSize: '12px'
	},
	'.cm-panel.cm-search br': { flexBasis: '100%', height: 0 },
	'.cm-panel.cm-search label': { display: 'inline-flex', alignItems: 'center', gap: '4px' },
	'.cm-panel.cm-search [name=close]': {
		top: '6px',
		right: '6px',
		color: 'var(--subtle)',
		fontSize: '16px'
	},
	'.cm-textfield': {
		height: '24px',
		margin: 0,
		padding: '0 6px',
		border: '0.5px solid color-mix(in oklab, var(--base-content) 13%, transparent)',
		borderRadius: '6px',
		backgroundColor: 'var(--base-300)',
		color: 'var(--base-content)',
		fontSize: '12px'
	},
	'.cm-textfield:focus': { outline: '2px solid var(--primary)', outlineOffset: '-1px' },
	'.cm-button': {
		height: '24px',
		margin: 0,
		padding: '0 8px',
		border: 'none',
		borderRadius: '6px',
		backgroundImage: 'none',
		backgroundColor: 'color-mix(in oklab, var(--base-content) 7%, transparent)',
		color: 'var(--base-content)',
		fontSize: '12px'
	},
	'.cm-button:hover': {
		backgroundColor: 'color-mix(in oklab, var(--base-content) 10%, transparent)'
	}
});

const EXTENSIONS: Extension = [
	// Only `\n` ends a line, so a `\r` before it stays in the file as it is, and the text is the file byte for byte
	EditorState.lineSeparator.of('\n'),
	lineNumbers(),
	highlightSpecialChars(),
	history(),
	drawSelection(),
	EditorView.lineWrapping,
	syntaxHighlighting(fileTextHighlight),
	search({ top: true }),
	// The search panel's words in Kioku's sentence case
	EditorState.phrases.of({
		'next': 'Next',
		'previous': 'Previous',
		'all': 'All',
		'match case': 'Match case',
		'regexp': 'Regexp',
		'by word': 'By word',
		'replace': 'Replace',
		'replace all': 'Replace all',
		'close': 'Close'
	}),
	keymap.of(withoutAppKeys([...searchKeymap, ...historyKeymap, ...defaultKeymap])),
	EditorView.contentAttributes.of({ spellcheck: 'false' }),
	theme
];

/** What each kind of file adds: its syntax and its name for screen readers */
const LANGUAGES: Record<TFileTextLanguage, Extension> = {
	markdown: [
		yamlFrontmatter({
			content: markdown({ base: markdownLanguage, completeHTMLTags: false, pasteURLAsLink: false })
		}),
		frontmatterTint,
		EditorView.contentAttributes.of({ 'aria-label': 'Markdown text' })
	],
	yaml: [yaml(), EditorView.contentAttributes.of({ 'aria-label': 'YAML text' })]
};
