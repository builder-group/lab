import { Crepe } from '@milkdown/crepe';
import { editorViewCtx, editorViewOptionsCtx, remarkStringifyOptionsCtx } from '@milkdown/kit/core';
import type { Node as ProseNode } from '@milkdown/kit/prose/model';
import { Selection, TextSelection } from '@milkdown/kit/prose/state';
import { useEventCallback } from 'feature-react/state';
import React from 'react';
import { cn } from '@/lib';
import {
	BlockChromeCx,
	blockEditorPlugins,
	BlockGutter,
	BlockMenu,
	BlockPortalOutlet,
	BlockPortals,
	SelectionToolbar,
	SelectionToolbarCx,
	SlashMenu,
	SlashMenuCx,
	type TBlockEdit,
	type TBlockHost,
	type TBlockSource,
	type TDatabaseViewProps,
	type TMoved
} from '../blocks';
import { EmbeddedView } from '../database';
import { pageMarks } from '../source-control';
import { imagePath, isTemplatePath } from '../workspace';
import { LinkSearch } from './editor/link-search';
import { LinkSearchPopup } from './LinkSearchPopup';
import { blockLines, preserveBlocks } from './markdown/block-source';
import { PagePicker } from './PagePicker';

/**
 * Notion-style block editor over Markdown, with the blocks and block chrome of `src/modules/blocks` and
 * `[[links]]`. Recreate it with a new `key` to load other content.
 *
 * Note: the editor normalizes Markdown when it serializes (list markers, escapes, spacing), and plugins adjust the
 * document right after loading. Until the person types or clicks in the editor, updates only move the baseline,
 * the editor's text for the unedited page. After that, `onChange` reports the editor's text with the original
 * source of every top-level block that still equals its baseline, so opening a page never rewrites the file and
 * editing one paragraph leaves the rest as written.
 */
export const MarkdownEditor: React.FC<TMarkdownEditorProps> = (props) => {
	const {
		initial,
		path,
		readOnly,
		isPart = false,
		before,
		onChange,
		onOpenLink,
		watchLinkIcon,
		mediaUrl,
		lastEdit,
		moveTo,
		handleRef
	} = props;
	const rootRef = React.useRef<HTMLDivElement>(null);
	const crepeRef = React.useRef<Crepe | null>(null);
	const handleChange = useEventCallback(onChange);
	const handleOpenLink = useEventCallback(onOpenLink);
	const handleWatchLinkIcon = useEventCallback(watchLinkIcon);
	const handleLastEdit = useEventCallback(lastEdit);
	const handleMoveTo = useEventCallback(moveTo);
	// The page's text as the editor holds it, and blocks' Markdown as the file has them, once the editor is ready
	const readerRef = React.useRef<TReader | null>(null);
	// Images linked by relative path load from the workspace; the Markdown keeps the link as written
	const imageUrl = useEventCallback((src: string) => {
		const file = imagePath(path, src);
		return file == null ? src : mediaUrl(file);
	});
	// What blocks may ask of the app
	const [host] = React.useState<TBlockHost>(() => ({
		openLink: (value) => handleOpenLink(value),
		watchLinkIcon: (value, onIcon) => handleWatchLinkIcon(value, onIcon),
		DatabaseView: PageDatabaseView
	}));
	const [portals] = React.useState(() => new BlockPortals());
	const [linkSearch] = React.useState(() => new LinkSearch());
	const [slash] = React.useState(() => new SlashMenuCx());
	// What the block chrome may ask of the page
	const readSource = useEventCallback(
		(blocks: TBlockSource) => readerRef.current?.source(blocks.markdown) ?? blocks.markdown
	);
	const readLastEdit = useEventCallback(async (blocks: TBlockSource) => {
		const reader = readerRef.current;
		if (reader == null) {
			return null;
		}
		const body = reader.body();
		const lines = blockLines(body, blocks, reader.source(blocks.markdown));
		return lines != null ? handleLastEdit(body, lines.from, lines.to) : null;
	});
	const [chrome] = React.useState(
		() =>
			new BlockChromeCx(slash, {
				source: (blocks) => readSource(blocks),
				lastEdit: (blocks) => readLastEdit(blocks),
				moveTo: (target, markdown) => handleMoveTo(target, markdown),
				PagePicker
			})
	);
	const [toolbar] = React.useState(() => new SelectionToolbarCx(chrome));
	const frameRef = React.useRef<HTMLDivElement>(null);

	React.useEffect(() => {
		const frame = frameRef.current;
		return frame != null ? chrome.mount(frame) : undefined;
	}, [chrome]);

	React.useEffect(() => {
		const root = rootRef.current;
		if (root == null) {
			return;
		}
		let isDisposed = false;
		let baseline: string | null = null;
		let hasUserInput = false;
		// Input in the editor, or in its block chrome such as the drag handle and block menu
		const markInput = (event: Event): void => {
			const target = event.target instanceof Element ? event.target : null;
			if (
				target != null &&
				(root.contains(target) || target.closest('[data-block-chrome]') != null)
			) {
				hasUserInput = true;
			}
		};
		const inputEvents = ['keydown', 'pointerdown', 'paste', 'drop'] as const;
		inputEvents.forEach((name) => document.addEventListener(name, markInput, true));
		const crepe = new Crepe({
			root,
			defaultValue: initial,
			features: {
				[Crepe.Feature.AI]: false,
				[Crepe.Feature.Latex]: false,
				[Crepe.Feature.TopBar]: false,
				// Kioku's own block chrome replaces Crepe's handle, / menu and selection toolbar
				[Crepe.Feature.BlockEdit]: false,
				[Crepe.Feature.Toolbar]: false,
				// The code block is Kioku's own, see `src/modules/blocks/blocks/code`
				[Crepe.Feature.CodeMirror]: false
			},
			featureConfigs: {
				[Crepe.Feature.Placeholder]: { text: 'Press / to insert blocks', mode: 'block' },
				[Crepe.Feature.ImageBlock]: { proxyDomURL: imageUrl },
				[Crepe.Feature.ListItem]: CHECKBOXES
			}
		});
		crepe.editor.use(blockEditorPlugins({ host, portals }));
		// Key handlers run in this order: the page search, the / menu, then block selection's keys
		crepe.editor
			.use(linkSearch.plugin())
			.use(slash.plugin())
			.use(chrome.plugin())
			.use(toolbar.plugin());
		if (before != null) {
			crepe.editor.use(pageMarks(before));
		}
		// Match the list and rule style most Markdown, and most agents, write
		crepe.editor.config((ctx) => {
			ctx.update(remarkStringifyOptionsCtx, (prev) => ({
				...prev,
				bullet: '-' as const,
				rule: '-' as const
			}));
			ctx.update(editorViewOptionsCtx, (prev) => ({
				...prev,
				attributes: {
					'role': 'textbox',
					'aria-multiline': 'true',
					'aria-label': before != null ? 'Changed text' : isPart ? 'Unchanged text' : 'Page text'
				}
			}));
		});
		crepe.on((listener) => {
			listener.markdownUpdated((_ctx, markdown) => {
				// Reported a moment after typing, so it can arrive after the page loaded other text
				if (isDisposed) {
					return;
				}
				if (baseline == null || !hasUserInput) {
					baseline = markdown;
					return;
				}
				handleChange(preserveBlocks(initial, baseline, markdown));
			});
		});
		void crepe.create().then(() => {
			if (isDisposed) {
				void crepe.destroy();
				return;
			}
			baseline = crepe.getMarkdown();
			// Fades the text in once it is laid out, rather than the page showing an empty frame first
			root.dataset['ready'] = '';
			crepeRef.current = crepe;
			crepe.setReadonly(readOnly);
			if (handleRef != null) {
				handleRef.current = handle;
			}
		});
		const handle: TMarkdownEditorHandle = {
			currentText: () =>
				isDisposed || baseline == null || !hasUserInput
					? null
					: preserveBlocks(initial, baseline, crepe.getMarkdown()),
			focus: (at, typed = '') => {
				if (isDisposed) {
					return;
				}
				crepe.editor.action((ctx) => {
					const view = ctx.get(editorViewCtx);
					const { tr } = view.state;
					if (at === 'start') {
						view.dispatch(tr.setSelection(Selection.atStart(tr.doc)));
					} else if (at === 'end') {
						view.dispatch(tr.setSelection(Selection.atEnd(tr.doc)));
					} else {
						const pos = at != null ? textPos(view.state.doc, at.text, at.offset) : null;
						if (pos != null) {
							view.dispatch(tr.setSelection(TextSelection.create(tr.doc, pos)).scrollIntoView());
						}
					}
					if (typed !== '') {
						view.dispatch(view.state.tr.insertText(typed));
					}
					view.focus();
				});
			}
		};
		readerRef.current = {
			body: () => handle.currentText() ?? initial,
			// Blocks that equal a block of the page as it was loaded are its text as written
			source: (markdown) =>
				baseline == null ? markdown : preserveBlocks(initial, baseline, markdown).trim()
		};
		return () => {
			isDisposed = true;
			if (handleRef != null && handleRef.current === handle) {
				handleRef.current = null;
			}
			inputEvents.forEach((name) => document.removeEventListener(name, markInput, true));
			if (crepeRef.current === crepe) {
				crepeRef.current = null;
				void crepe.destroy();
			}
		};
		// The editor is created once per key, later prop changes go through the effects below
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	React.useEffect(() => {
		crepeRef.current?.setReadonly(readOnly);
	}, [readOnly]);

	return (
		<>
			<div ref={frameRef} className="relative">
				<div
					ref={rootRef}
					className={cn(
						'duration-fast opacity-0 transition-opacity data-ready:opacity-100',
						isPart ? 'kioku-part' : 'min-h-[50vh]'
					)}
				/>
				<BlockGutter chrome={chrome} />
			</div>
			<BlockMenu chrome={chrome} />
			<SlashMenu slash={slash} />
			<SelectionToolbar toolbar={toolbar} />
			<BlockPortalOutlet portals={portals} host={host} pagePath={path} readOnly={readOnly} />
			<LinkSearchPopup search={linkSearch} isTemplate={isTemplatePath(path)} />
		</>
	);
};

interface TMarkdownEditorProps {
	initial: string;
	/** The page's path, which `this` in embedded views means */
	path: string;
	readOnly: boolean;
	/** A part of a review, unchanged blocks or a change: as tall as its text, and not the page's text */
	isPart?: boolean;
	/** The part's text before a change, to mark what changed in it, see `pageMarks` */
	before?: string;
	onChange: (markdown: string) => void;
	/** A `[[link]]` was clicked, with the link as written */
	onOpenLink: (value: string) => void;
	/** See `TBlockHost.watchLinkIcon` */
	watchLinkIcon: TBlockHost['watchLinkIcon'];
	/** A URL that loads a workspace file, for images */
	mediaUrl: (path: string) => string;
	/** Who last edited lines `from` to `to`, counted from 1, of the page's body as `body` */
	lastEdit: (body: string, from: number, to: number) => Promise<TBlockEdit | null>;
	/** Adds blocks' Markdown to the end of another page, see `TBlockChromeHost.moveTo` */
	moveTo: (path: string, markdown: string) => Promise<TMoved>;
	/** Set while the editor is ready, to read typing it hasn't reported through `onChange` yet */
	handleRef?: React.RefObject<TMarkdownEditorHandle | null>;
}

export interface TMarkdownEditorHandle {
	/** The text as `onChange` would report it now, `null` before the person typed */
	currentText: () => string | null;
	/**
	 * Focuses the editor, with the caret `offset` characters into the first text block that reads `text`, or at the
	 * start or the end
	 */
	focus: (at: { text: string; offset: number } | 'start' | 'end' | null, typed?: string) => void;
}

/** The position `offset` characters into the first text block that reads `text`, if there is one */
function textPos(doc: ProseNode, text: string, offset: number): number | null {
	let found: number | null = null;
	doc.descendants((node, pos) => {
		if (found != null) {
			return false;
		}
		if (node.isTextblock) {
			if (node.textContent === text) {
				found = pos + 1 + Math.min(offset, node.content.size);
			}
			return false;
		}
		return true;
	});
	return found;
}

interface TReader {
	body: () => string;
	source: (markdown: string) => string;
}

/** The database module's view, for database view blocks */
export const PageDatabaseView: React.FC<TDatabaseViewProps> = (props) => {
	const { pagePath, ...rest } = props;
	return <EmbeddedView thisPath={pagePath} {...rest} />;
};

/** Capy's check box: a 16px rounded square with a hairline, filled with the accent when done */
const CHECKBOXES = {
	checkBoxUncheckedIcon: `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><rect x="4.25" y="4.25" width="15.5" height="15.5" rx="2.75" style="fill: var(--input); stroke: var(--border-3)" stroke-width="0.5"/></svg>`,
	checkBoxCheckedIcon: `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="3" style="fill: var(--primary)"/><path transform="translate(6 6) scale(0.5)" d="M20 6 9 17l-5-5" fill="none" style="stroke: var(--primary-text)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`
};
