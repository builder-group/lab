import { useEventCallback, useFeatureState } from 'feature-react/state';
import type { Node as ProseNode } from 'prosemirror-model';
import type { Decoration } from 'prosemirror-view';
import React from 'react';
import { tellError } from '@/components';
import { openLink, type PreviewFor } from '@/environment';
import { useWhileShown } from '@/hooks';
import { cn } from '@/lib';
import { BUILT_IN_REGISTRY } from './built-in';
import { BlockChromeCx } from './chrome/block/BlockChromeCx';
import { BlockGutter } from './chrome/block/BlockGutter';
import { BlockMenu } from './chrome/block/BlockMenu';
import { MenuCatalog } from './chrome/catalog';
import {
	type TBlockChromeHost,
	type TBlockEdit,
	type TLinkPickerProps,
	type TMadePage,
	type TPagePickerProps,
	type TSubPageKind
} from './chrome/chrome-host';
import { type TLinkSearch } from './chrome/link-query';
import { LinkCard } from './chrome/LinkCard';
import { LinkCardCx } from './chrome/LinkCardCx';
import { LinkSearch } from './chrome/LinkSearch';
import { PagePreviewCx, type TPagePreviewProps } from './chrome/PagePreviewCx';
import { PasteMenu } from './chrome/PasteMenu';
import { PasteMenuCx } from './chrome/PasteMenuCx';
import { SelectionToolbar } from './chrome/SelectionToolbar';
import { SelectionToolbarCx } from './chrome/SelectionToolbarCx';
import { SlashMenu } from './chrome/SlashMenu';
import { SlashMenuCx } from './chrome/SlashMenuCx';
import { BUILT_IN_INLINES } from './inline/inline';
import { KernelEditorCx, type TFocusAt, type TReceived } from './KernelEditorCx';
import { markdownHost, readMarkdownHost } from './markdown/host';
import {
	type TAppsCapability,
	type TBlockHost,
	type TDatabaseCapability,
	type TFileInfo,
	type TLinkPress,
	type TLinkPreview,
	type TLinksCapability,
	type TPageChange,
	type TPreviewImages,
	type TReferencesCapability
} from './spec/host';
import type { BlockRegistry } from './spec/registry';
import type { TBlockPlaces, TOutlineHeading } from './spec/types';
import { $codeWrap } from './state/code-wrap';
import { EMBED_LOADING } from './state/embed-loading';
import { BlockPortalOutlet, BlockPortals } from './view/BlockPortals';
import { holdScroll } from './view/hold-scroll';

/**
 * A page's text on Kioku's editor kernel, with the block chrome's gutter, block menu, `/` menu and selection toolbar.
 * It stays mounted when the page's text changes on disk: `initial` is read once, and the page view hands new text to
 * the handle's `receive`. See `docs/architecture/editor.md`.
 */
export const KernelEditor: React.FC<TKernelEditorProps> = (props) => {
	const {
		initial,
		initialParsed,
		path,
		readOnly,
		isPart = false,
		before,
		markChanges,
		addFile,
		linkForUrl,
		onChange,
		onWritten,
		onSavedPlain,
		onSaveRefused,
		readText,
		lastEdit,
		moveTo,
		handleRef,
		onReady,
		onOpenLink,
		onReadLinkAhead,
		onLeaveTop,
		watchLinkIcon,
		imageUrl,
		revealFile,
		openFile,
		fileInfo,
		linkPreview,
		playerOrigin,
		refusesFrames,
		webPdf,
		openFrameSettings,
		isTemplate = false,
		isHeadingTitle = false,
		viewStateKey,
		registry = BUILT_IN_REGISTRY,
		DatabaseView,
		AppBlock,
		references,
		LinkSearchPopup = NoLinkSearchPopup,
		PagePreview,
		PagePicker = NoPagePicker,
		LinkPicker = NoLinkPicker,
		createSubPage,
		createPageFrom,
		turnIntoDatabase,
		onEscapeOut
	} = props;
	const rootRef = React.useRef<HTMLDivElement>(null);
	const frameRef = React.useRef<HTMLDivElement>(null);
	// Read when text comes in, which a retitle that moves the heading into `title:` follows
	const handleIsHeadingTitle = useEventCallback(() => isHeadingTitle);
	const handleChange = useEventCallback(onChange);
	const handleWritten = useEventCallback((text: string) => (onWritten ?? onChange)(text));
	const handleSavedPlain = useEventCallback(() => onSavedPlain?.());
	const handleSaveRefused = useEventCallback(
		(error: unknown) => onSaveRefused?.(error) ?? tellError("Couldn't save this page", error)
	);
	const handleReadText = useEventCallback(() => readText?.() ?? Promise.resolve(null));
	const handleLastEdit = useEventCallback(lastEdit);
	const handleMoveTo = useEventCallback(moveTo);
	// Read as the blocks ask, so a capability the page makes again holds for the host made once
	const handleReferences = useEventCallback(() => references);
	const handleOpenLink = useEventCallback(onOpenLink);
	const handleReadLinkAhead = useEventCallback((value: string) => onReadLinkAhead?.(value));
	const handleLeaveTop = useEventCallback(() => onLeaveTop?.() ?? false);
	const handleWatchLinkIcon = useEventCallback(watchLinkIcon);
	const handleImageUrl = useEventCallback((src: string) => imageUrl?.(src) ?? src);
	const handleRevealFile = useEventCallback((src: string) => revealFile?.(src));
	const handleReady = useEventCallback((handle: TKernelEditorHandle | null) => onReady?.(handle));
	const handleLinkForUrl = useEventCallback((url: string) => linkForUrl?.(url) ?? null);
	const handleCreateSubPage = useEventCallback(
		(place: (link: string) => void, kind: TSubPageKind) => createSubPage?.(place, kind)
	);
	const handleEscapeOut = useEventCallback(() => onEscapeOut?.());
	const handleCreatePageFrom = useEventCallback(
		(title: string, markdown: string): Promise<TMadePage> =>
			createPageFrom?.(title, markdown) ?? Promise.reject(new Error('No pages here'))
	);
	const handleTurnIntoDatabase = useEventCallback(
		(place: TBlockPlaces): Promise<TPageChange> =>
			turnIntoDatabase?.(place) ?? Promise.reject(new Error('No databases here'))
	);
	const handleAddFile = useEventCallback(
		(file: File): Promise<string | null> =>
			addFile?.(file) ?? Promise.reject(new Error('No files here'))
	);
	const handleOpenFile = useEventCallback((src: string) => openFile?.(src));
	const handleFileInfo = useEventCallback(
		(src: string): Promise<TFileInfo | null> => fileInfo?.(src) ?? Promise.resolve(null)
	);
	const handleLinkPreview = useEventCallback(
		(url: string, purpose: PreviewFor, replacing?: string): Promise<TLinkPreview> =>
			linkPreview?.(url, purpose, replacing) ?? Promise.reject(new Error('No previews here'))
	);
	const [isReady, setIsReady] = React.useState(false);
	const isCodeWrapped = useFeatureState($codeWrap);
	const initialRef = React.useRef(initial);
	React.useEffect(() => {
		initialRef.current = initial;
	});

	// The menus listing the editor's blocks, for the editor's life
	const [menus] = React.useState(() => new MenuCatalog(registry, BUILT_IN_INLINES));

	// The page's editor and its chrome once made, and whether it is read-only, for the callbacks made before them
	const [link] = React.useState(() => new EditorLink(readOnly));
	// What blocks may ask of the app, and where their React parts render
	const [host] = React.useState<TBlockHost>(() => ({
		links: {
			openPage: (value, press) => handleOpenLink(value, press),
			readPageAhead: (value) => handleReadLinkAhead(value),
			openUrl: (url) => openLink('url', url),
			watchIcon: (value, onIcon) => handleWatchLinkIcon(value, onIcon)
		},
		files: {
			add: addFile != null ? (file) => handleAddFile(file) : undefined,
			reveal: revealFile != null ? (src) => handleRevealFile(src) : undefined,
			open: openFile != null ? (src) => handleOpenFile(src) : undefined,
			info: fileInfo != null ? (src) => handleFileInfo(src) : undefined
		},
		web: {
			preview:
				linkPreview != null
					? (url, keep, replacing) => handleLinkPreview(url, PREVIEW_FOR[keep], replacing)
					: undefined,
			frames: {
				loading: EMBED_LOADING,
				playerOrigin: () => playerOrigin?.() ?? Promise.resolve(null),
				refuses: refusesFrames,
				pdf: webPdf,
				openSettings: openFrameSettings
			}
		},
		database: DatabaseView != null ? { View: DatabaseView } : undefined,
		apps: AppBlock != null ? { Block: AppBlock } : undefined,
		references:
			references != null
				? liveReferences(
						handleReferences,
						(change, what) => link.take(change, what),
						(at, write) => link.holding(at, write)
					)
				: undefined
	}));
	// Parts render as their blocks come near the visible part of the page, so a long page opens quickly
	const [portals] = React.useState(() => new BlockPortals({ isLazy: true }));
	const [linkSearch] = React.useState(() => new LinkSearch());
	const [slash] = React.useState(
		() =>
			new SlashMenuCx(
				registry,
				menus,
				createSubPage != null ? (place, kind) => handleCreateSubPage(place, kind) : undefined
			)
	);
	const [chrome] = React.useState(
		() =>
			new BlockChromeCx(
				slash,
				{
					openLink: (value) => handleOpenLink(value),
					moveTo: (target, moving) => handleMoveTo(target, moving),
					PagePicker,
					LinkPicker,
					createSubPage:
						createSubPage != null ? (place, kind) => handleCreateSubPage(place, kind) : undefined,
					createPageFrom:
						createPageFrom != null
							? (title, markdown) => handleCreatePageFrom(title, markdown)
							: undefined,
					turnIntoDatabase:
						turnIntoDatabase != null ? (place) => handleTurnIntoDatabase(place) : undefined,
					onEscapeOut: () => handleEscapeOut()
				},
				registry,
				menus,
				{
					bytesOf: (blocks) => link.editor?.bytesOf(blocks.map((b) => b.node)) ?? null,
					writeBlocks: (blocks) =>
						link.editor?.writeBlocks(blocks.map((b) => b.node)) ?? Promise.resolve(''),
					lastEdit: async (blocks) => {
						const lines = link.editor?.linesOf(blocks.map((b) => b.node));
						return lines != null ? handleLastEdit(lines.text, lines.from, lines.to) : null;
					},
					acceptsFiles: () => addFile != null && !link.isReadOnly,
					places: (runs) => async () =>
						(await link.editor?.placesAt(runs.map((blocks) => blocks.map((b) => b.pos)))) ?? null,
					receiveStep: (text, step) =>
						link.editor?.receiveStep(text, step) ?? Promise.resolve(false),
					tieTo: (text) => link.editor?.tieTo(text),
					reload: () => link.editor?.reload() ?? Promise.resolve(),
					references: link.isReadOnly ? undefined : host.references
				}
			)
	);

	const [toolbar] = React.useState(() => new SelectionToolbarCx(chrome, menus));
	const [pasteMenu] = React.useState(
		() =>
			new PasteMenuCx(
				registry,
				linkPreview != null
					? async (url) => (await handleLinkPreview(url, 'mention')).title
					: undefined
			)
	);
	const [linkCard] = React.useState(() => new LinkCardCx(toolbar));
	const [pagePreview] = React.useState(
		() => new PagePreviewCx((value, press) => handleOpenLink(value, press))
	);

	React.useEffect(() => {
		const frame = frameRef.current;
		if (frame == null) {
			return undefined;
		}
		const unmount = chrome.mount(frame);
		link.attachChrome(chrome);
		return () => {
			link.detachChrome(chrome);
			unmount();
		};
	}, [chrome, link]);

	useWhileShown(() => chrome.follow(), [chrome]);

	// The editor is made once per page from `initial`; new text reaches it through the handle's `receive`
	React.useEffect(() => {
		const root = rootRef.current;
		if (root == null) {
			return;
		}
		const editor = new KernelEditorCx({
			registry,
			host: initialParsed == null ? markdownHost : readMarkdownHost(initial, initialParsed),
			// A part of a page in review keeps no open toggles, which would take the place of the page's
			rememberAs: isPart || before != null ? null : (viewStateKey ?? path),
			label: before != null ? 'Changed text' : isPart ? 'Unchanged text' : 'Page text',
			changes: before != null && markChanges != null ? { before, mark: markChanges } : undefined,
			addFile: addFile != null ? (file) => handleAddFile(file) : undefined,
			dropTarget: (x, y) => chrome.drag.fileDropAt(x, y)?.target ?? null,
			onPasteUrl: (from, to, url) => pasteMenu.open(from, to, url),
			onFileError: (name, error) => tellError(`Couldn't add “${name}”`, error),
			linkForUrl: (url) => handleLinkForUrl(url),
			// Key handlers run in this order: the page search, the / menu, then block selection's keys
			plugins: [
				linkSearch.plugin(),
				slash.plugin(),
				pasteMenu.plugin(),
				chrome.plugin(),
				toolbar.plugin(),
				linkCard.plugin(),
				...(PagePreview != null ? [pagePreview.plugin()] : [])
			],
			views: { host, portals, imageUrl: (src) => handleImageUrl(src) },
			isReadOnly: () => link.isReadOnly,
			isHeadingTitle: () => handleIsHeadingTitle(),
			onLeaveTop: () => handleLeaveTop(),
			onChange: (text) => handleChange(text),
			onWritten: (text) => handleWritten(text),
			readText: () => handleReadText(),
			onSavedPlain: () => handleSavedPlain(),
			onSaveRefused: (error) => handleSaveRefused(error),
			onError: (error) => tellError("Couldn't add the file", error)
		});
		link.attach(editor);
		const unmount = editor.mount(root, initial);
		const handle: TKernelEditorHandle = {
			currentText: () => editor.currentText(),
			focus: (at, typed, isCaretBefore) => editor.focus(at, typed, isCaretBefore),
			caret: () => editor.caret(),
			settle: () => editor.settle(),
			receive: (text, written, isOutside) => editor.receive(text, written, { isOutside }),
			outline: () => editor.outline(),
			onOutlineChange: (listener) => editor.onOutlineChange(listener),
			headingElement: (index) => editor.headingElement(index),
			revealHeading: (index) => editor.revealHeading(index),
			words: () => editor.words(),
			onDocChange: (listener) => editor.onDocChange(listener),
			revealAnchor: (anchor) => editor.revealAnchor(anchor)
		};
		let isCurrent = true;
		let release = (): void => {};
		void editor.ready().then(() => {
			if (!isCurrent) {
				return;
			}
			if (!isPart && before == null) {
				release = holdScroll(root);
			}
			// The page may have read newer text while the editor was being made
			void editor.receive(initialRef.current);
			setIsReady(true);
			if (handleRef != null) {
				handleRef.current = handle;
			}
			handleReady(handle);
		});
		return () => {
			isCurrent = false;
			release();
			if (handleRef != null && handleRef.current === handle) {
				handleRef.current = null;
			}
			handleReady(null);
			unmount();
			portals.destroy();
			link.detach(editor);
		};
		// One editor per page: the page view keys itself by who the page is, which a rename keeps
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	React.useEffect(() => {
		link.setReadOnly(readOnly);
		link.editor?.refresh();
	}, [link, readOnly]);

	return (
		<>
			<div ref={frameRef} className="relative">
				<div
					ref={rootRef}
					data-ready={isReady ? '' : undefined}
					data-code-wrap={isCodeWrapped ? '' : undefined}
					className={cn(
						'kioku-kernel',
						// size: room below a page's last block, so a click under it lands in the page, as Notion's
						isPart ? 'kioku-part' : 'min-h-[50vh]',
						'duration-fast opacity-0 transition-opacity data-ready:opacity-100'
					)}
				/>
				<BlockGutter chrome={chrome} />
			</div>
			<BlockMenu chrome={chrome} />
			<SlashMenu slash={slash} />
			<PasteMenu menu={pasteMenu} />
			<SelectionToolbar toolbar={toolbar} LinkPicker={LinkPicker} />
			<LinkCard card={linkCard} onOpenUrl={(url) => openLink('url', url)} />
			<BlockPortalOutlet portals={portals} host={host} pagePath={path} readOnly={readOnly} />
			<LinkSearchPopup search={linkSearch} isTemplate={isTemplate} />
			{PagePreview != null ? <PagePreview preview={pagePreview} pagePath={path} /> : null}
		</>
	);
};

/** A page's text and what the editor asks of the page around it */
export interface TKernelEditorProps {
	initial: string;
	/** `initial` as `parse_page` answers it, when the page read it with its text, so the editor needn't ask again */
	initialParsed?: string | null;
	path: string;
	readOnly: boolean;
	/**
	 * A part of a page in review, such as the unchanged blocks between two changes: as tall as its text, and named
	 * as a part to screen readers rather than as the page's text
	 */
	isPart?: boolean;
	/** The part's text before a change, to mark what changed in it with `markChanges` */
	before?: string;
	/**
	 * Whether the text's leading level-1 heading is the page's title, which the page shows above it, so it isn't a block
	 * here: Rust's `PageFile.isHeadingTitle`. Left out, as for a part of a page, every block shows, see
	 * `TKernelEditorOptions`
	 */
	isHeadingTitle?: boolean;
	/** Decorates the changes from one document to the other, the review's `pageMarkDecorations` */
	markChanges?: (before: ProseNode, after: ProseNode) => Decoration[];
	/** The page's text, once typing pauses */
	onChange: (markdown: string) => void;
	/** The page's text after a change Rust wrote in it, see `TKernelEditorOptions`; left out, `onChange` gets it */
	onWritten?: (markdown: string) => void;
	/** A save wrote a block as plain text, see `TKernelEditorOptions` */
	onSavedPlain?: () => void;
	/**
	 * The engine refused a save again after the editor recovered, see `TKernelEditorOptions`; left out, it is told in
	 * a toast
	 */
	onSaveRefused?: (error: unknown) => void;
	/** The page's text on disk without frontmatter, for a save to recover from a refusal, see `TKernelEditorOptions` */
	readText?: () => Promise<string | null>;
	/** A `[[link]]` was clicked, with the link as written */
	onOpenLink: (value: string, press?: TLinkPress) => void;
	/** Reads the page a link names as the button goes down on it, see `TLinksCapability.readPageAhead` */
	onReadLinkAhead?: (value: string) => void;
	/**
	 * ↑ or ← from the page's first line, or Backspace at its start: the title takes the caret, answering `false` when
	 * the page has no title that can
	 */
	onLeaveTop?: () => boolean;
	/** See `TLinksCapability.watchIcon` */
	watchLinkIcon: TLinksCapability['watchIcon'];
	/** Who last edited lines `from` to `to`, counted from 1, of the page's body as `body` */
	lastEdit: (body: string, from: number, to: number) => Promise<TBlockEdit | null>;
	/** Moves blocks to the end of another page, see `TBlockChromeHost.moveTo` */
	moveTo: TBlockChromeHost['moveTo'];
	/** Set while the editor is ready */
	handleRef?: React.RefObject<TKernelEditorHandle | null>;
	/** Called with the handle once the editor is ready, and with `null` as it goes */
	onReady?: (handle: TKernelEditorHandle | null) => void;
	/**
	 * Saves a file pasted, dropped or uploaded into the page and answers its `src`; left out, files can't be added
	 */
	addFile?: (file: File) => Promise<string | null>;
	/** See `TBlockHost.openFile` */
	openFile?: (src: string) => void;
	/** See `TBlockHost.fileInfo` */
	fileInfo?: (src: string) => Promise<TFileInfo | null>;
	/**
	 * What the page at `url` says about itself, see `TWebCapability.preview`, by what it is for as Rust takes it; left
	 * out, pasted links offer no mention, bookmark or embed
	 */
	linkPreview?: (url: string, purpose: PreviewFor, replacing?: string) => Promise<TLinkPreview>;
	/** See `TFramesCapability.playerOrigin` */
	playerOrigin?: () => Promise<string | null>;
	/** See `TFramesCapability.refuses` */
	refusesFrames?: (url: string) => Promise<boolean>;
	/** See `TFramesCapability.pdf` */
	webPdf?: (url: string) => Promise<string | null>;
	/** See `TFramesCapability.openSettings` */
	openFrameSettings?: () => void;
	/** See `TKernelEditorOptions.linkForUrl` */
	linkForUrl?: (url: string) => string | null;
	/** The URL that loads an image written as `src` on this page; left out, `src` as written */
	imageUrl?: (src: string) => string;
	/** Shows a file the page links as `src` in Finder, as an image's Download does */
	revealFile?: (src: string) => void;
	/** The page is a template, where the mention menu's Today is the day a page is made from it */
	isTemplate?: boolean;
	/** What the page's open toggles are kept by on this device, such as its workspace and path; `path` when left out */
	viewStateKey?: string;
	/** The blocks the editor knows, read once as it is made; the built-in ones when left out */
	registry?: BlockRegistry;
	/** The database module's view, for database view blocks */
	DatabaseView?: TDatabaseCapability['View'];
	/** Draws apps' blocks, the apps module's frame; without it a block of an app shows its YAML */
	AppBlock?: TAppsCapability['Block'];
	/** Anchors, synced blocks and what embeds show, see `TReferencesCapability`; left out, embeds show their line */
	references?: TReferencesCapability;
	/** The page search `[[` and `@` open */
	LinkSearchPopup?: React.FC<{ search: TLinkSearch; isTemplate: boolean }>;
	/** The card previewing the page a link names while the pointer rests on it; left out, links show none */
	PagePreview?: React.FC<TPagePreviewProps>;
	PagePicker?: React.FC<TPagePickerProps>;
	/** The link field of selected text, which searches pages and takes a web address */
	LinkPicker?: React.FC<TLinkPickerProps>;
	/** See `TBlockChromeHost.createSubPage`; left out, `/page` can't make a page */
	createSubPage?: TBlockChromeHost['createSubPage'];
	/** See `TBlockChromeHost.createPageFrom`; left out, Turn into has no Page */
	createPageFrom?: TBlockChromeHost['createPageFrom'];
	/** See `TBlockChromeHost.turnIntoDatabase`; left out, a table's menu has no Turn into database */
	turnIntoDatabase?: TBlockChromeHost['turnIntoDatabase'];
	/** See `TBlockChromeHost.onEscapeOut` */
	onEscapeOut?: () => void;
}

export interface TKernelEditorHandle {
	/** The text as last saved, `null` before the person changed anything */
	currentText: () => string | null;
	/** Focuses the editor with the caret at `at`, see `KernelEditorCx.focus`, and types `typed` there */
	focus: (at: TFocusAt | null, typed?: string, isCaretBefore?: boolean) => void;
	/** Where the caret is while the editor has focus, `null` otherwise */
	caret: () => Exclude<TFocusAt, 'end' | 'top'> | null;
	/** Waits until the changes typed so far are saved, as a flush before the page closes needs */
	settle: () => Promise<void>;
	/** Takes the page's text from disk without remounting, see `KernelEditorCx.receive` */
	receive: (text: string, written?: string | null, isOutside?: boolean) => Promise<TReceived>;
	/** The page's headings as typed, the same array while none changes, see `KernelEditorCx.outline` */
	outline: () => readonly TOutlineHeading[];
	/** Calls `listener` after every change of `outline`; returns what stops it */
	onOutlineChange: (listener: () => void) => () => void;
	/** The element of the heading at `index` of `outline` */
	headingElement: (index: number) => HTMLElement | null;
	/** Scrolls to the heading at `index` of `outline`, opening the toggles it is in, without moving the caret */
	revealHeading: (index: number) => void;
	/** How many words the page has as typed */
	words: () => number;
	/** Calls `listener` after every change of the page's document; returns what stops it */
	onDocChange: (listener: () => void) => () => void;
	/** Selects and shows the block anchored `anchor`, as a link to it opens it; `false` when the page has none */
	revealAnchor: (anchor: string) => boolean;
}

export type { TFocusAt, TReceived } from './KernelEditorCx';
export type { TOutlineHeading } from './spec/types';

/** The page's editor and its chrome once they are made, and whether it is read-only, for callbacks made before them */
class EditorLink {
	editor: KernelEditorCx | null = null;
	private chrome: BlockChromeCx | null = null;

	constructor(public isReadOnly: boolean) {}

	attach(editor: KernelEditorCx): void {
		this.editor = editor;
	}

	attachChrome(chrome: BlockChromeCx): void {
		this.chrome = chrome;
	}

	detachChrome(chrome: BlockChromeCx): void {
		if (this.chrome === chrome) {
			this.chrome = null;
		}
	}

	/**
	 * Asks for a change Rust writes in the page and takes it as a step of the editor's history, see
	 * `BlockHistory.takeFrom`
	 */
	take(change: () => Promise<TPageChange>, what: string): Promise<TPageChange> {
		return this.chrome?.history.takeFrom(change, () => ({ what })) ?? change();
	}

	/**
	 * Runs `write`, a write of Rust's in the page at the blocks `at` names, such as an anchor, with the typing held back
	 * from saves from when the blocks are placed, which saves the typing so far, until the editor took the page as
	 * Rust wrote it, see `KernelEditorCx.holdSaves`
	 */
	async holding<T>(at: TBlockPlaces, write: (at: TBlockPlaces) => Promise<T>): Promise<T> {
		const editor = this.editor;
		if (editor == null) {
			return write(at);
		}
		const held: { release?: () => void } = {};
		try {
			return await write(async () => {
				const places = await at();
				held.release ??= editor.holdSaves();
				return places;
			});
		} finally {
			if (held.release != null) {
				try {
					await editor.reload();
				} finally {
					// A failed reading still lets the typing save
					held.release();
				}
			}
		}
	}

	detach(editor: KernelEditorCx): void {
		if (this.editor === editor) {
			this.editor = null;
		}
	}

	setReadOnly(isReadOnly: boolean): void {
		this.isReadOnly = isReadOnly;
	}
}

/**
 * The references `get` answers now, for a host made once. A change they write in the page is one step of the editor's
 * history, which `take` asks for and makes.
 */
function liveReferences(
	get: () => TReferencesCapability | undefined,
	take: (change: () => Promise<TPageChange>, what: string) => Promise<TPageChange>,
	hold: <T>(at: TBlockPlaces, write: (at: TBlockPlaces) => Promise<T>) => Promise<T>
): TReferencesCapability {
	const current = (): TReferencesCapability => {
		const references = get();
		if (references == null) {
			throw new Error('This page has no references');
		}
		return references;
	};
	const ShownIn: TReferencesCapability['ShownIn'] = (props) =>
		React.createElement(current().ShownIn, props);
	const Embed: TReferencesCapability['Embed'] = (props) =>
		React.createElement(current().Embed, props);
	return {
		anchor: (at) => hold(at, (placed) => current().anchor(placed)),
		sync: (blocks) => take(() => current().sync(blocks), 'turning it into a synced block'),
		unsync: (at, anchor) => take(() => current().unsync(at, anchor), 'the unsync'),
		deleteOriginal: (at, anchor) =>
			take(() => current().deleteOriginal(at, anchor), 'deleting the original'),
		copyLink: (link) => current().copyLink(link),
		shownIn: (anchor) => current().shownIn(anchor),
		ShownIn,
		Embed
	};
}

const NoPagePicker: React.FC<TPagePickerProps> = () => null;
const NoLinkPicker: React.FC<TLinkPickerProps> = () => null;
/** What a preview is for as Rust takes it, by the images a block keeps of it */
const PREVIEW_FOR: Record<TPreviewImages, PreviewFor> = {
	none: 'mention',
	card: 'bookmark',
	poster: 'embed'
};
const NoLinkSearchPopup: React.FC<{ search: TLinkSearch; isTemplate: boolean }> = () => null;
