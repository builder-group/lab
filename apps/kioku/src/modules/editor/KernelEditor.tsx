import type { Node as ProseNode } from '@milkdown/kit/prose/model';
import type { Decoration } from '@milkdown/kit/prose/view';
import { useEventCallback, useFeatureState } from 'feature-react/state';
import React from 'react';
import { toasts } from '@/components';
import { cn } from '@/lib';
import {
	$codeWrap,
	BlockGutter,
	BlockMenu,
	BlockPortalOutlet,
	BlockPortals,
	SelectionToolbar,
	SlashMenu,
	type TBlockEdit,
	type TBlockHost,
	type TLinkSearch,
	type TMoved,
	type TPagePickerProps
} from '../blocks';
import { BUILT_IN_BLOCKS } from './blocks';
import { MenuCatalog } from './chrome/catalog';
import { KernelChromeCx } from './chrome/KernelChromeCx';
import { KernelLinkSearch } from './chrome/KernelLinkSearch';
import { KernelSlashCx } from './chrome/KernelSlashCx';
import { KernelToolbarCx } from './chrome/KernelToolbarCx';
import { BUILT_IN_INLINES } from './inline/inline';
import { KernelEditorCx, type TFocusAt, type TReceived } from './KernelEditorCx';
import { markdownHost } from './markdown/host';
import { BlockRegistry } from './spec/registry';
import './kernel.css';

/**
 * A page's text on Kioku's own editor kernel, in place of `MarkdownEditor` while `kioku.editor=kernel` is set (see
 * `flag.ts`). It takes the same props, reuses the block chrome's gutter, block menu and `/` menu, and stays mounted
 * when the page's text changes on disk: `initial` is read once, and the page view hands new text to the handle's
 * `receive`. See `docs/architecture.md`, "Editor".
 */
export const KernelEditor: React.FC<TKernelEditorProps> = (props) => {
	const {
		initial,
		path,
		readOnly,
		isPart = false,
		before,
		markChanges,
		addImage,
		onChange,
		lastEdit,
		moveTo,
		handleRef,
		onOpenLink,
		watchLinkIcon,
		imageUrl,
		isTemplate = false,
		viewStateKey,
		DatabaseView = NoDatabaseView,
		LinkSearchPopup = NoLinkSearchPopup,
		PagePicker = NoPagePicker
	} = props;
	const rootRef = React.useRef<HTMLDivElement>(null);
	const frameRef = React.useRef<HTMLDivElement>(null);
	const handleChange = useEventCallback(onChange);
	const handleLastEdit = useEventCallback(lastEdit);
	const handleMoveTo = useEventCallback(moveTo);
	const handleOpenLink = useEventCallback(onOpenLink);
	const handleWatchLinkIcon = useEventCallback(watchLinkIcon);
	const handleImageUrl = useEventCallback((src: string) => imageUrl?.(src) ?? src);
	const handleAddImage = useEventCallback(
		(file: File): Promise<string> => addImage?.(file) ?? Promise.reject(new Error('No images here'))
	);
	const [isReady, setIsReady] = React.useState(false);
	const isCodeWrapped = useFeatureState($codeWrap);
	const initialRef = React.useRef(initial);
	React.useEffect(() => {
		initialRef.current = initial;
	});

	// What blocks may ask of the app, and where their React parts render
	const [host] = React.useState<TBlockHost>(() => ({
		openLink: (value) => handleOpenLink(value),
		watchLinkIcon: (value, onIcon) => handleWatchLinkIcon(value, onIcon),
		DatabaseView
	}));
	// Parts render as their blocks come near the visible part of the page, so a long page opens quickly
	const [portals] = React.useState(() => new BlockPortals({ isLazy: true }));
	const [linkSearch] = React.useState(() => new KernelLinkSearch());
	const [slash] = React.useState(() => new KernelSlashCx(REGISTRY, MENUS));
	// The page's editor once made, and whether it is read-only, for the chrome's and the editor's callbacks
	const [link] = React.useState(() => new EditorLink(readOnly));
	const [chrome] = React.useState(
		() =>
			new KernelChromeCx(
				slash,
				{
					source: (blocks) => blocks.markdown,
					lastEdit: async () => null,
					moveTo: (target, markdown) => handleMoveTo(target, markdown),
					PagePicker
				},
				REGISTRY,
				MENUS,
				{
					bytesOf: (blocks) => link.editor?.bytesOf(blocks.map((b) => b.node)) ?? null,
					writeBlocks: (blocks) =>
						link.editor?.writeBlocks(blocks.map((b) => b.node)) ?? Promise.resolve(''),
					lastEdit: async (blocks) => {
						const lines = link.editor?.linesOf(blocks.map((b) => b.node));
						return lines != null ? handleLastEdit(lines.text, lines.from, lines.to) : null;
					}
				}
			)
	);

	const [toolbar] = React.useState(() => new KernelToolbarCx(chrome, MENUS));

	React.useEffect(() => {
		const frame = frameRef.current;
		return frame != null ? chrome.mount(frame) : undefined;
	}, [chrome]);

	// The editor is made once per page from `initial`; new text reaches it through the handle's `receive`
	React.useEffect(() => {
		const root = rootRef.current;
		if (root == null) {
			return;
		}
		const editor = new KernelEditorCx({
			registry: REGISTRY,
			host: markdownHost,
			// A part of a page in review keeps no open toggles, which would take the place of the page's
			rememberAs: isPart || before != null ? null : (viewStateKey ?? path),
			label: before != null ? 'Changed text' : isPart ? 'Unchanged text' : 'Page text',
			changes: before != null && markChanges != null ? { before, mark: markChanges } : undefined,
			addImage: addImage != null ? (file) => handleAddImage(file) : undefined,
			// Key handlers run in this order: the page search, the / menu, then block selection's keys
			plugins: [
				linkSearch.kernelPlugin(),
				slash.kernelPlugin(),
				chrome.kernelPlugin(),
				toolbar.kernelPlugin()
			],
			views: { host, portals, imageUrl: (src) => handleImageUrl(src) },
			isReadOnly: () => link.isReadOnly,
			onChange: (text) => handleChange(text),
			onError: (error) =>
				toasts.add({
					title: "Couldn't save this page",
					description: error instanceof Error ? error.message : String(error),
					type: 'error'
				})
		});
		link.attach(editor);
		const mounted = editor.mount(root, initial);
		const handle: TKernelEditorHandle = {
			currentText: () => editor.currentText(),
			focus: (at, typed) => editor.focus(at, typed),
			caret: () => editor.caret(),
			settle: () => editor.settle(),
			receive: (text) => editor.receive(text)
		};
		let isCurrent = true;
		void mounted.ready.then(() => {
			if (!isCurrent) {
				return;
			}
			// The page may have read newer text while the editor was being made
			void editor.receive(initialRef.current);
			setIsReady(true);
			if (handleRef != null) {
				handleRef.current = handle;
			}
		});
		return () => {
			isCurrent = false;
			if (handleRef != null && handleRef.current === handle) {
				handleRef.current = null;
			}
			mounted.unmount();
			portals.destroy();
			link.detach(editor);
		};
		// One editor per page: the page view keys this component by path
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
						'milkdown kioku-kernel',
						isPart ? 'kioku-part' : 'min-h-[50vh]',
						'duration-fast opacity-0 transition-opacity data-ready:opacity-100'
					)}
				/>
				<BlockGutter chrome={chrome} />
			</div>
			<BlockMenu chrome={chrome} />
			<SlashMenu slash={slash} />
			<SelectionToolbar toolbar={toolbar} />
			<BlockPortalOutlet portals={portals} host={host} pagePath={path} readOnly={readOnly} />
			<LinkSearchPopup search={linkSearch} isTemplate={isTemplate} />
		</>
	);
};

/** `MarkdownEditor`'s props, and the page search Move to opens */
export interface TKernelEditorProps {
	initial: string;
	path: string;
	readOnly: boolean;
	/**
	 * A part of a page in review, such as the unchanged blocks between two changes: as tall as its text, and named
	 * as a part to screen readers rather than as the page's text
	 */
	isPart?: boolean;
	/** The part's text before a change, to mark what changed in it with `markChanges` */
	before?: string;
	/** Decorates the changes from one document to the other, the review's `pageMarkDecorations` */
	markChanges?: (before: ProseNode, after: ProseNode) => Decoration[];
	onChange: (markdown: string) => void;
	onOpenLink: (value: string) => void;
	watchLinkIcon: TBlockHost['watchLinkIcon'];
	mediaUrl: (path: string) => string;
	lastEdit: (body: string, from: number, to: number) => Promise<TBlockEdit | null>;
	moveTo: (path: string, markdown: string) => Promise<TMoved>;
	handleRef?: React.RefObject<TKernelEditorHandle | null>;
	/** Saves an image pasted or dropped into the page and answers its `src`; left out, images can't be pasted */
	addImage?: (file: File) => Promise<string>;
	/** The URL that loads an image written as `src` on this page; left out, `src` as written */
	imageUrl?: (src: string) => string;
	/** The page is a template, where the mention menu's Today is the day a page is made from it */
	isTemplate?: boolean;
	/** What the page's open toggles are kept by on this device, such as its workspace and path; `path` when left out */
	viewStateKey?: string;
	/** The database module's view, for database view blocks */
	DatabaseView?: TBlockHost['DatabaseView'];
	/** The page search `[[` and `@` open */
	LinkSearchPopup?: React.FC<{ search: TLinkSearch; isTemplate: boolean }>;
	PagePicker?: React.FC<TPagePickerProps>;
}

export interface TKernelEditorHandle {
	/** The text as last saved, `null` before the person changed anything */
	currentText: () => string | null;
	/** Focuses the editor with the caret at `at`, see `KernelEditorCx.focus`, and types `typed` there */
	focus: (at: TFocusAt | null, typed?: string) => void;
	/** Where the caret is while the editor has focus, `null` otherwise */
	caret?: () => Exclude<TFocusAt, 'end'> | null;
	/** Waits until the changes typed so far are saved, as a flush before the page closes needs */
	settle?: () => Promise<void>;
	/** Takes the page's text from disk without remounting, see `KernelEditorCx.receive` */
	receive?: (text: string) => Promise<TReceived>;
}

export type { TFocusAt, TReceived } from './KernelEditorCx';

const REGISTRY = new BlockRegistry(BUILT_IN_BLOCKS);
const MENUS = new MenuCatalog(REGISTRY, BUILT_IN_INLINES);

/** The page's editor once it is made, and whether it is read-only, for callbacks made before it */
class EditorLink {
	editor: KernelEditorCx | null = null;

	constructor(public isReadOnly: boolean) {}

	attach(editor: KernelEditorCx): void {
		this.editor = editor;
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

const NoPagePicker: React.FC<TPagePickerProps> = () => null;
const NoDatabaseView: TBlockHost['DatabaseView'] = () => null;
const NoLinkSearchPopup: React.FC<{ search: TLinkSearch; isTemplate: boolean }> = () => null;
