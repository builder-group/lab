import { Crepe } from '@milkdown/crepe';
import { editorViewOptionsCtx, remarkStringifyOptionsCtx } from '@milkdown/kit/core';
import { useEventCallback, useFeatureState } from 'feature-react/state';
import React from 'react';
import { createPortal } from 'react-dom';
import {
	BlockChromeCx,
	blockEditorPlugins,
	BlockGutter,
	BlockMenu,
	BlockPortals,
	blockSpecById,
	SlashMenu,
	SlashMenuCx,
	type TBlockHost,
	type TDatabaseViewProps
} from '../blocks';
import { EmbeddedView } from '../database';
import { imagePath } from './editor/images';
import { LinkSearch } from './editor/link-search';
import { LinkSearchPopup } from './LinkSearchPopup';
import { preserveBlocks } from './markdown/block-source';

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
	const { initial, path, readOnly, onChange, onOpenLink, mediaUrl, handleRef } = props;
	const rootRef = React.useRef<HTMLDivElement>(null);
	const crepeRef = React.useRef<Crepe | null>(null);
	const handleChange = useEventCallback(onChange);
	const handleOpenLink = useEventCallback(onOpenLink);
	// Images linked by relative path load from the workspace; the Markdown keeps the link as written
	const imageUrl = useEventCallback((src: string) => {
		const file = imagePath(path, src);
		return file == null ? src : mediaUrl(file);
	});
	// What blocks may ask of the app
	const [host] = React.useState<TBlockHost>(() => ({
		openLink: (value) => handleOpenLink(value),
		DatabaseView: PageDatabaseView
	}));
	const [portals] = React.useState(() => new BlockPortals());
	const [linkSearch] = React.useState(() => new LinkSearch());
	const [slash] = React.useState(() => new SlashMenuCx());
	const [chrome] = React.useState(() => new BlockChromeCx(slash));
	const frameRef = React.useRef<HTMLDivElement>(null);
	const portaled = useFeatureState(portals.$items);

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
				// Kioku's own block chrome replaces Crepe's handle and / menu
				[Crepe.Feature.BlockEdit]: false
			},
			featureConfigs: {
				[Crepe.Feature.Placeholder]: { text: 'Press / to insert blocks', mode: 'block' },
				[Crepe.Feature.ImageBlock]: { proxyDomURL: imageUrl },
				[Crepe.Feature.ListItem]: CHECKBOXES
			}
		});
		crepe.editor.use(blockEditorPlugins({ host, portals }));
		// Key handlers run in this order: the page search, the / menu, then block selection's keys
		crepe.editor.use(linkSearch.plugin()).use(slash.plugin()).use(chrome.plugin());
		// Match the list and rule style most Markdown, and most agents, write
		crepe.editor.config((ctx) => {
			ctx.update(remarkStringifyOptionsCtx, (prev) => ({
				...prev,
				bullet: '-' as const,
				rule: '-' as const
			}));
			ctx.update(editorViewOptionsCtx, (prev) => ({
				...prev,
				attributes: { 'role': 'textbox', 'aria-multiline': 'true', 'aria-label': 'Page text' }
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
					: preserveBlocks(initial, baseline, crepe.getMarkdown())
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
				<div ref={rootRef} className="min-h-[50vh]" />
				<BlockGutter chrome={chrome} />
			</div>
			<BlockMenu chrome={chrome} />
			<SlashMenu slash={slash} />
			{portaled.map((portal) => {
				const View = blockSpecById(portal.blockId)?.view;
				// A block's view may load lazily, such as a renderer it only needs once shown
				return View != null
					? createPortal(
							<React.Suspense fallback={null}>
								<View
									host={host}
									source={portal.source}
									pagePath={path}
									readOnly={readOnly}
									isSelected={portal.isSelected}
									onSourceChange={portal.setSource}
									onRemove={portal.remove}
								/>
							</React.Suspense>,
							portal.dom,
							String(portal.id)
						)
					: null;
			})}
			<LinkSearchPopup search={linkSearch} />
		</>
	);
};

interface TMarkdownEditorProps {
	initial: string;
	/** The page's path, which `this` in embedded views means */
	path: string;
	readOnly: boolean;
	onChange: (markdown: string) => void;
	/** A `[[link]]` was clicked, with the link as written */
	onOpenLink: (value: string) => void;
	/** A URL that loads a workspace file, for images */
	mediaUrl: (path: string) => string;
	/** Set while the editor is ready, to read typing it hasn't reported through `onChange` yet */
	handleRef?: React.RefObject<TMarkdownEditorHandle | null>;
}

export interface TMarkdownEditorHandle {
	/** The text as `onChange` would report it now, `null` before the person typed */
	currentText: () => string | null;
}

/** Notion's to-do checkboxes: a 16px rounded square with a hairline, filled with the accent when done */
/** The database module's view, for database view blocks */
const PageDatabaseView: React.FC<TDatabaseViewProps> = (props) => {
	const { pagePath, ...rest } = props;
	return <EmbeddedView thisPath={pagePath} {...rest} />;
};

const CHECKBOXES = {
	checkBoxUncheckedIcon: `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><rect x="4.75" y="4.75" width="14.5" height="14.5" rx="3" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>`,
	checkBoxCheckedIcon: `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="3" style="fill: var(--primary)"/><path d="M8 12.25l2.75 2.75L16 9.5" fill="none" stroke="white" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/></svg>`
};
