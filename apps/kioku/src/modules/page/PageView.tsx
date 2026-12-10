import { useCompute, useFeatureState } from 'feature-react/state';
import React from 'react';
import { createPortal } from 'react-dom';
import { tellError, tryOrTell } from '@/components';
import {
	commands,
	isNative,
	onAppMenu,
	refusesFrames,
	videoPlayerOrigin,
	webPdf,
	type Version
} from '@/environment';
import { useWhileShown } from '@/hooks';
import { cn, errorMessage, isoDay } from '@/lib';
import { PAGE_TITLE, PageFrame } from '@/ui';
import {
	PropertyList,
	TemplateBar,
	TemplatePicker,
	useDatabaseSchema,
	ViewBlockView
} from '../database';
import {
	KernelEditor,
	linkValue,
	TitleEditor,
	type TDatabaseViewProps,
	type TKernelEditorHandle,
	type TMdInline,
	type TTitleEdit,
	type TTitleEditorHandle
} from '../editor';
import {
	PageConflictBar,
	pageMarkDecorations,
	PageRenderContext,
	PageVersionInPlace,
	type TPageRender
} from '../source-control';
import {
	frontmatterText,
	isPeekClick,
	openTargetOf,
	pageText,
	parentPath,
	propertyChange,
	splitBlockLink,
	useIsReadOnly,
	useWorkspace,
	type PageCx,
	type TOpenTarget,
	type TPageIcon,
	type WorkspaceCx
} from '../workspace';
import { AmbiguousLinkPicker } from './AmbiguousLinkPicker';
import { FindInPage } from './FindInPage';
import { linkIcon, linkTitle } from './link-icon';
import { LinkPicker } from './LinkPicker';
import { LinkSearchPopup } from './LinkSearchPopup';
import { $markdownPlaces, markdownCaret, type TEditorCaret } from './markdown-mode';
import { MarkdownMode } from './MarkdownMode';
import { coverPosition, PageCover, PageHeader, type THeaderKey } from './PageHeader';
import { PagePanel, type TPagePanelSlot } from './PagePanel';
import { PagePicker } from './PagePicker';
import { PagePreview } from './PagePreview';
import { usePageReferences } from './references';
import { OpenSettingContext } from './setting-link';

/**
 * A page: its title, database properties when it is a row, and the editor. Saves to disk as you type. With `panel`,
 * the page also renders its panel there. With `markdownPlace`, the page shows its file as Markdown text in place of
 * itself while Markdown mode is on for it there, see `MarkdownMode`.
 */
export const PageView: React.FC<TPageViewProps> = (props) => {
	const { path, panel = null, markdownPlace = null, isPeek = false } = props;
	const canEditAsMarkdown = markdownPlace != null;
	// A version picked in the panel's History, shown in place of the page while the panel is open. The page stays on
	// screen until the version's text is drawn, so the pane is never empty while it loads.
	const [shownVersion, setShownVersion] = React.useState<Version | null>(null);
	const [isVersionDrawn, setIsVersionDrawn] = React.useState(false);
	const isPanelShown = panel != null;
	if (!isPanelShown && shownVersion != null) {
		setShownVersion(null);
	}
	if (shownVersion == null && isVersionDrawn) {
		setIsVersionDrawn(false);
	}
	const closeVersion = React.useCallback(() => setShownVersion(null), []);
	const drawVersion = React.useCallback(() => setIsVersionDrawn(true), []);
	const isPageHidden = shownVersion != null && isVersionDrawn;
	const workspace = useWorkspace();
	const openSetting = React.use(OpenSettingContext);
	const isMarkdownMode = useCompute(
		$markdownPlaces,
		(places) => markdownPlace != null && places.has(markdownPlace),
		[markdownPlace]
	);
	// The page's file, saving and reading; the view is keyed by who the page is, so it stays as the title renames it
	const [page] = React.useState(() =>
		workspace.openPage(path, { isTab: canEditAsMarkdown, isMarkdownMode })
	);
	const file = useFeatureState(page.$file);
	// Markdown mode's text when it was shown, `null` while the page's editor shows
	const markdown = useFeatureState(page.$markdown);
	const settings = useFeatureState(page.$settings);
	const { isFullWidth } = settings;
	const isReadOnly = useIsReadOnly();
	// A locked page, like Notion's, keeps its title, icon, properties and text as they are until it is unlocked, and
	// so does every page while the workspace only shows
	const isLocked = settings.isLocked || isReadOnly;
	// A database's template shows that database's properties, as the presets of rows made from it
	const templateOf = useCompute(
		workspace.tree.$files,
		() => workspace.tree.entry(path)?.templateOf ?? null,
		[path]
	);
	const database = templateOf ?? parentPath(path);
	const { schema, editSchema, reload: reloadSchema } = useDatabaseSchema(database);
	// A page outside a database, whose properties its panel shows; known before the schema is read
	const isPlain = useCompute(
		workspace.tree.$files,
		() => !workspace.tree.$databases.get().has(database),
		[database]
	);
	// The template choice of an empty row page, put aside once the person goes into its text, as Enter in Notion's
	// title does
	const [isPickerDismissed, setIsPickerDismissed] = React.useState(false);
	const editorRef = React.useRef<TKernelEditorHandle | null>(null);
	// The same once ready, for the panel's words and headings
	const [editor, setEditor] = React.useState<TKernelEditorHandle | null>(null);
	// Puts the caret at the title's end, `null` for a read-only title
	const titleFocusRef = React.useRef<(() => void) | null>(null);
	// The ambiguous link whose pages show for picking one, see `AmbiguousLinkPicker`
	const [linkPick, setLinkPick] = React.useState<TLinkPick | null>(null);
	/*
	 * Set once the person switched Markdown mode in this view, so its text takes the caret, in the line where the
	 * page's editor had it when the mode came on
	 */
	const [modeSwitch, setModeSwitch] = React.useState<{ caret: TEditorCaret | null } | null>(null);

	React.useEffect(() => page.mount(), [page]);

	// Anchors, synced blocks and embeds of the page's blocks
	const references = usePageReferences(path);
	// A link to a block of this page, or a copy's original, opens it at the block once the editor has the text
	const reveal = useFeatureState(workspace.$reveal);
	React.useEffect(() => {
		if (reveal == null || editor == null || reveal.path !== path || file == null) {
			return;
		}
		if (editor.revealAnchor(reveal.anchor)) {
			workspace.$reveal.set(null);
		}
	}, [workspace, reveal, editor, path, file]);

	// Switching Markdown mode goes through a read of the page, see `PageCx.setMarkdownMode`
	React.useEffect(() => {
		const caret = editorRef.current?.caret() ?? null;
		if (page.setMarkdownMode(isMarkdownMode)) {
			setModeSwitch({ caret: isMarkdownMode ? caret : null });
		}
	}, [page, isMarkdownMode]);

	// MARK: - Find

	const isFindOpen = useFeatureState(page.$isFindOpen);
	// The page's text, which Find in page searches
	const [content, setContent] = React.useState<HTMLElement | null>(null);
	const canFind = !isMarkdownMode && markdown == null;

	// ⌘F finds in the tab's page, as in Notion, while its tab shows, and so does the app menu's Edit › Find, whose ⌘F
	// the page takes before the menu; Markdown mode's text has its own
	useWhileShown(() => {
		if (!canEditAsMarkdown || !canFind) {
			return undefined;
		}
		const onKeyDown = (e: KeyboardEvent): void => {
			const isFind = e.metaKey && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'f';
			if (isFind && !e.defaultPrevented) {
				e.preventDefault();
				page.openFind();
			}
		};
		window.addEventListener('keydown', onKeyDown);
		const unlistenMenu = onAppMenu((command) => {
			if (command === 'find') {
				page.openFind();
			}
		});
		return () => {
			window.removeEventListener('keydown', onKeyDown);
			unlistenMenu();
		};
	}, [page, canEditAsMarkdown, canFind]);

	// MARK: - UI

	// The page's floating bar, while its sync waits for the person
	const bar = <PageConflictBar path={path} />;
	// Over the page's top right, where it stays while the page scrolls
	const findBar =
		isFindOpen && canFind && content != null ? (
			<div className="sticky top-2 z-30 h-0">
				<div className="flex justify-end pr-3">
					<FindInPage root={content} onClose={() => page.closeFind()} />
				</div>
			</div>
		) : null;
	if (file == null) {
		return null;
	}
	const setFrontmatter = (name: THeaderKey, value: string | number | null): void => {
		const change = propertyChange(name, value);
		// Another cover, or none, starts from the middle again
		page.setProperties(
			name === 'cover' ? { ...change, remove: [...change.remove, 'cover_position'] } : change
		);
	};
	const setIcon = (icon: TPageIcon | null): void => {
		page.setIcon(icon);
		workspace.tree.showIcon(path, icon);
	};
	const pickLinkTarget = (link: HTMLElement): void => {
		const value = link.dataset['target'] ?? '';
		void tryOrTell("Couldn't read the link", async () => {
			const target = await workspace.links.resolve(path, value);
			if (target.kind === 'ambiguous') {
				setLinkPick({ anchor: link, value, paths: target.paths });
			}
		});
	};
	const pointLink = (pick: TLinkPick, target: string): void => {
		setLinkPick(null);
		void tryOrTell("Couldn't change the link", () =>
			workspace.content.pointLink(path, pick.value, target)
		);
	};
	const cover = frontmatterText(file.properties, 'cover');
	// Markdown mode shows the page's header, but its icon, cover and properties are lines of the text below it
	const isMarkdownShown = markdown != null;
	const isHeaderReadOnly = file.isUnreadable || isMarkdownShown || isLocked;
	const isPickerShown =
		!isMarkdownShown &&
		schema != null &&
		templateOf == null &&
		!isPickerDismissed &&
		!isReadOnly &&
		!file.isUnreadable &&
		file.body.trim() === '';
	const lastEdit = async (body: string, from: number, to: number) => {
		// The file's lines: the frontmatter, then the body
		const text = pageText({ ...file, body });
		const offset = text.slice(0, text.length - body.length).split('\n').length - 1;
		const edit = await commands.blockEdit(workspace.root, path, text, from + offset, to + offset);
		if (edit == null) {
			return null;
		}
		// Unsaved lines are the person's, saved ones whoever saved the version, such as through a sync
		const author = edit.author ?? workspace.info.user;
		const person = author === workspace.info.user ? 'You' : author;
		const credited = [...edit.agents, ...(edit.outside ? ['Outside Kioku'] : [])];
		return {
			who: credited.length > 0 ? credited.join(', ') : person,
			time: edit.time,
			isUnsaved: edit.isUnsaved
		};
	};
	return (
		<>
			{shownVersion != null ? (
				<PageRenderContext value={PAGE_RENDER}>
					<PageVersionInPlace version={shownVersion} onDrawn={drawVersion} onClose={closeVersion} />
				</PageRenderContext>
			) : null}
			{/* The page stays open under a version, with its editor, typing and scroll, and shows again as it was */}
			<div className={isPageHidden ? 'hidden' : 'contents'}>
				{templateOf != null ? <TemplateBar path={path} database={templateOf} /> : null}
				{bar}
				{findBar}
				{cover != null && !isMarkdownShown ? (
					<PageCover
						path={path}
						cover={cover}
						position={coverPosition(file.properties['cover_position'])}
						readOnly={isHeaderReadOnly}
						isInPeek={isPeek}
						onSet={setFrontmatter}
					/>
				) : null}
				{/* Under Markdown mode the page stays, its editor with its state, and shows again as it was */}
				<div className={isMarkdownShown ? 'hidden' : 'contents'}>
					<PageFrame
						width={isFullWidth ? 'full' : 'page'}
						// The peek's title sits close under its bar, as Notion's does, so a new row's text starts on screen
						className={cn('pb-0', cover != null || isPeek ? 'pt-0' : 'pt-4')}
					>
						<PageHeader
							owner={path}
							icon={file.icon}
							hasCover={cover != null}
							readOnly={isHeaderReadOnly}
							isTight={isPeek}
							onSet={setFrontmatter}
							onSetIcon={setIcon}
						>
							<PageTitle
								page={page}
								path={path}
								parts={file.title}
								isSmall={isPeek}
								isTemplate={templateOf != null}
								// The title is the file's name, which isn't in the text; renaming stays in the page
								readOnly={isMarkdownShown || isLocked}
								focusRef={titleFocusRef}
								onDown={() => editorRef.current?.focus('top')}
							/>
						</PageHeader>
						{schema != null && !isMarkdownShown ? (
							<PropertyList
								path={path}
								schema={schema}
								values={file.properties}
								links={file.links}
								readOnly={isLocked}
								isUnreadable={file.isUnreadable}
								controls={{ editSchema, reload: reloadSchema }}
								templateOf={templateOf}
								onChange={(name, value) => page.setProperties(propertyChange(name, value))}
							/>
						) : null}
						{isPickerShown ? (
							<TemplatePicker
								folder={database}
								// Like Notion, picking a template on an empty row page gives it the template's text and the presets it lacks
								onPick={(name) => page.startFromTemplate(database, name)}
								onEmpty={() => {
									setIsPickerDismissed(true);
									editorRef.current?.focus('end');
								}}
							/>
						) : null}

						<div
							ref={setContent}
							className={cn(schema == null && 'mt-3')}
							// Going into the text continues with an empty page, so the template choice above it goes
							onFocus={() => setIsPickerDismissed(true)}
							onClickCapture={(e) => {
								// A link more than one page fits asks which one it means, before the editor opens anything
								const link = clickedLink(e);
								if (link?.dataset['ambiguous'] != null) {
									e.preventDefault();
									e.stopPropagation();
									pickLinkTarget(link);
									return;
								}
								if (isPeekClick(e)) {
									peekLink(workspace, path, e);
								} else if (e.metaKey) {
									openLinkInTab(workspace, path, e, openTargetOf(e));
								}
							}}
							onMouseUpCapture={(e) => {
								if (e.button === 1) {
									openLinkInTab(workspace, path, e, 'background-tab');
								}
							}}
						>
							{/* The editor stays mounted across reloads and renames, and takes new text as an outside change */}
							<KernelEditor
								initial={file.body}
								initialParsed={page.parsedBody(file.body)}
								path={path}
								isHeadingTitle={file.isHeadingTitle}
								readOnly={isLocked}
								handleRef={editorRef}
								onReady={(handle) => {
									setEditor(handle);
									page.setEditor(handle);
								}}
								onChange={(body) => page.save(body)}
								onWritten={(body) => page.written(body)}
								onSaveRefused={(error) => page.keepRefused(error)}
								readText={() => page.bodyOnDisk()}
								onOpenLink={(value) => void workspace.openLink(value, 'current-tab', path)}
								onLeaveTop={() => {
									const focusTitle = titleFocusRef.current;
									focusTitle?.();
									return focusTitle != null;
								}}
								watchLinkIcon={(value, onIcon) =>
									workspace.links.watch(path, value, (link) =>
										onIcon(linkIcon(workspace, link), linkTitle(workspace, link))
									)
								}
								lastEdit={lastEdit}
								moveTo={async (target, runs) => ({
									title: workspace.tree.pageTitle(target),
									...(await workspace.references.moveBlocks(path, runs, target))
								})}
								imageUrl={(src) => workspace.media.url(path, src) ?? src}
								linkForUrl={(url) => pageLinkForUrl(workspace, url)}
								addFile={(file) => workspace.media.addFile(path, file)}
								openFile={
									isNative
										? (src) =>
												void tryOrTell("Couldn't open the file", () =>
													workspace.media.openFile(path, src)
												)
										: undefined
								}
								fileInfo={async (src) => {
									const info = await workspace.media.fileInfo(path, src);
									return info != null
										? {
												size: info.size,
												isOnlyHere: info.note === 'onlyHere' || info.note === 'tooLarge'
											}
										: null;
								}}
								linkPreview={(url, purpose, replacing) =>
									workspace.media.linkPreview(path, url, purpose, replacing)
								}
								playerOrigin={videoPlayerOrigin}
								refusesFrames={refusesFrames}
								webPdf={webPdf}
								openFrameSettings={() => openSetting('load-embeds')}
								revealFile={
									isNative
										? (src) =>
												void tryOrTell("Couldn't show the file", () =>
													workspace.media.revealFile(path, src)
												)
										: undefined
								}
								isTemplate={templateOf != null}
								viewStateKey={`${workspace.root}/${path}`}
								DatabaseView={PageDatabaseView}
								references={references}
								LinkSearchPopup={LinkSearchPopup}
								PagePreview={PagePreview}
								PagePicker={PagePicker}
								LinkPicker={LinkPicker}
								createSubPage={(place, kind) =>
									void tryOrTell(`Couldn't make the ${kind}`, () =>
										workspace.maker.createSubPage(path, place, kind)
									)
								}
								turnIntoDatabase={(place) => workspace.references.tableToDatabase(path, place)}
								createPageFrom={(title, markdown) =>
									workspace.maker.createPageFrom(path, title, markdown)
								}
								// The peek closes on the Escape that lets go of selected blocks
								onEscapeOut={isPeek ? () => workspace.peek(null) : undefined}
							/>
						</div>
						{linkPick != null ? (
							<AmbiguousLinkPicker
								anchor={linkPick.anchor}
								paths={linkPick.paths}
								onPick={(target) => pointLink(linkPick, target)}
								onClose={() => setLinkPick(null)}
							/>
						) : null}
					</PageFrame>
				</div>
				{markdown != null ? (
					<MarkdownMode
						initial={markdown}
						readOnly={!isMarkdownMode || isReadOnly}
						autoFocus={modeSwitch != null}
						caret={markdownCaret(markdown, modeSwitch?.caret ?? null)}
						onReady={(text) => page.setText(text)}
						onChange={(text) => page.saveText(text)}
					/>
				) : null}
			</div>
			{panel != null
				? createPortal(
						<PagePanel
							path={path}
							slot={panel}
							editor={editor}
							history={{ shown: shownVersion?.id ?? null, onShow: setShownVersion }}
							// A row's and a template's properties stay under the title, as their database's
							properties={
								isPlain
									? {
											values: file.properties,
											links: file.links,
											readOnly: isLocked,
											isUnreadable: file.isUnreadable,
											onChange: (changes) => page.setProperties(changes)
										}
									: null
							}
						/>,
						panel.element
					)
				: null}
		</>
	);
};

interface TPageViewProps {
	path: string;
	/** Where the page panel shows, while it does */
	panel?: TPagePanelSlot | null;
	/** Where the page follows Markdown mode, see `markdownPlace`: a tab's page does, and the side peek's doesn't */
	markdownPlace?: string | null;
	/** Shown in the peek, with a smaller title and less room above it, as Notion's peek has */
	isPeek?: boolean;
}

interface TLinkPick {
	anchor: HTMLElement;
	/** The link as written between the brackets */
	value: string;
	paths: string[];
}

/**
 * A page's Markdown through its own renderer, read-only: unchanged blocks between changes, or with `before` a
 * changed part with its changes marked. Every block shows, a leading heading too, unless `isHeadingTitle` says the
 * Markdown is the body of a page whose title that heading is.
 */
const PagePart: React.FC<TPagePartProps> = (props) => {
	const { path, markdown, before, isHeadingTitle } = props;
	const workspace = useWorkspace();
	const references = usePageReferences(path);
	return (
		<KernelEditor
			initial={markdown}
			path={path}
			readOnly
			isPart
			before={before}
			isHeadingTitle={isHeadingTitle}
			markChanges={pageMarkDecorations}
			onChange={() => {}}
			onOpenLink={(value) => void workspace.openLink(value, 'current-tab', path)}
			watchLinkIcon={(value, onIcon) =>
				workspace.links.watch(path, value, (link) =>
					onIcon(linkIcon(workspace, link), linkTitle(workspace, link))
				)
			}
			imageUrl={(src) => workspace.media.url(path, src) ?? src}
			DatabaseView={PageDatabaseView}
			references={references}
			PagePreview={PagePreview}
			lastEdit={async () => null}
			moveTo={async () => {
				throw new Error("Blocks can't move while a page shows its changes");
			}}
		/>
	);
};

interface TPagePartProps {
	path: string;
	markdown: string;
	before?: string;
	isHeadingTitle?: boolean;
}

/**
 * How a review and a version in place show a page as the page does: its header read-only, and its blocks through
 * the page's own renderer
 */
export const PAGE_RENDER: TPageRender = {
	header: (path, icon, title) => (
		<PageHeader
			owner={path}
			icon={icon}
			hasCover={false}
			readOnly
			onSet={() => {}}
			onSetIcon={() => {}}
		>
			{title}
		</PageHeader>
	),
	markdown: (path, markdown, options) => (
		<PagePart
			// Read again when what it shows changes, which the editor reads once
			key={`${options?.before}\u0000${markdown}\u0000${options?.isHeadingTitle === true}`}
			path={path}
			markdown={markdown}
			before={options?.before}
			isHeadingTitle={options?.isHeadingTitle}
		/>
	)
};

/**
 * Opens a `[[link]]` in the page at `from` that was ⌘-clicked or middle-clicked in a tab, before the editor opens
 * it in this one.
 */
function openLinkInTab(
	workspace: WorkspaceCx,
	from: string,
	e: React.MouseEvent,
	target: TOpenTarget
): void {
	const link = clickedLink(e);
	if (link == null) {
		return;
	}
	e.preventDefault();
	e.stopPropagation();
	void workspace.openLink(linkValue(link), target, from);
}

/**
 * Opens a `[[link]]` in the page at `from` that was ⌥-clicked in the side peek, like Notion. A link to a database or
 * to no page yet opens as a click would, since the peek shows pages.
 */
function peekLink(workspace: WorkspaceCx, from: string, e: React.MouseEvent): void {
	const link = clickedLink(e);
	if (link == null) {
		return;
	}
	e.preventDefault();
	e.stopPropagation();
	const value = linkValue(link);
	const { target, anchor } = splitBlockLink(value);
	void workspace.links.resolve(from, target).then(
		(found) => {
			if (found.kind === 'page' && workspace.tree.isPage(found.path)) {
				workspace.peekPage(found.path, anchor);
			} else {
				void workspace.openLink(value, 'current-tab', from);
			}
		},
		(error: unknown) => tellError("Couldn't open the link", error)
	);
}

/** The link under a click: the link itself, or the one on a link row, which opens it from anywhere on it */
function clickedLink(e: React.MouseEvent): HTMLElement | null {
	const clicked = e.target as HTMLElement;
	return (
		clicked.closest<HTMLElement>('a[data-type="wikilink"]') ??
		clicked.closest('.kioku-link-row')?.querySelector<HTMLElement>('a[data-type="wikilink"]') ??
		null
	);
}

/**
 * The page a pasted `file://` URL names, as Copy link in the page's menu writes it, written as a `[[link]]` names it:
 * its path without `.md`. `null` for any other URL, or a page outside this workspace.
 */
function pageLinkForUrl(workspace: WorkspaceCx, url: string): string | null {
	if (!url.startsWith('file://')) {
		return null;
	}
	let path: string;
	try {
		path = decodeURIComponent(url.slice('file://'.length));
	} catch {
		return null;
	}
	const root = `${workspace.root}/`;
	if (!path.startsWith(root) || !/\.md$/i.test(path)) {
		return null;
	}
	const page = path.slice(root.length);
	return workspace.tree.has(page) ? page.replace(/\.md$/i, '') : null;
}

/** The database module's view, for database view blocks */
const PageDatabaseView: React.FC<TDatabaseViewProps> = (props) => {
	const { pagePath, ...rest } = props;
	return <ViewBlockView thisPath={pagePath} {...rest} />;
};

/**
 * Editable title that renames the file, like any title in Notion. It holds what text holds inline, date mentions
 * and page links among its words, through the editor's own title (`TitleEditor`): `@` opens the text's mention menu,
 * a mention shows as the text's chip and opens the date picker, and a link opens its page. A page without a title,
 * named `Untitled`, shows the title empty with "New page" as its placeholder, and a page just made takes the caret in
 * it. A refused rename, such as a title the page's database already has, keeps the old title and says why under it
 * until the title is edited again.
 */
const PageTitle: React.FC<TPageTitleProps> = (props) => {
	const {
		page,
		path,
		parts,
		readOnly = false,
		isSmall = false,
		isTemplate = false,
		focusRef,
		onDown
	} = props;
	const workspace = useWorkspace();
	const editorRef = React.useRef<TTitleEditorHandle>(null);
	// The title in words, which a title without `title:` edits as its text, such as one read from a file name
	const title = useCompute(workspace.tree.$fileTitles, () => workspace.tree.titleOf(path), [path]);
	const read = React.useMemo(
		() => (parts != null ? (JSON.parse(parts) as TMdInline[]) : null),
		[parts]
	);
	const [refusal, setRefusal] = React.useState<string | null>(null);
	// The title typed since it was read, which leaving it renames the page to
	const editRef = React.useRef<TTitleEdit | null>(null);
	// The latest ask for a typed title's words, so an older answer doesn't show over a newer one
	const shownAskRef = React.useRef(0);

	const showTyped = (edit: TTitleEdit): void => {
		const asked = ++shownAskRef.current;
		// The tab, the sidebar and a database's rows show the title as it is typed, before the rename writes it: its
		// text as it is, or its words as Rust reads them while it holds a mention or a link
		if (!edit.isChanged || edit.text != null) {
			workspace.showTitle(path, edit.isChanged ? edit.text : null);
			return;
		}
		void commands
			.shownTitle(workspace.root, path, { content: edit.content }, isoDay(new Date()))
			.then(
				(shown) => asked === shownAskRef.current && workspace.showTitle(path, shown),
				() => {}
			);
	};

	// A page just made takes the keys typed since it was asked for: the title's, then after an Enter the text's
	React.useEffect(() => {
		const editor = editorRef.current;
		const keys = page.takeTitleKeys(editor != null && !readOnly);
		if (keys == null || editor == null) {
			return;
		}
		editor.focusEnd();
		editor.typeAtEnd(keys.title);
		if (keys.isGoingOn) {
			// The text takes the caret, and the title's blur renames the page
			page.goOnInText('');
		}
		// Note: once per page, as `takeTitleKeys` answers once
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [page]);

	// The text hands the caret up to the title's end
	React.useEffect(() => {
		if (readOnly) {
			return;
		}
		const focusEnd = (): void => editorRef.current?.focusEnd();
		focusRef.current = focusEnd;
		return () => {
			if (focusRef.current === focusEnd) {
				focusRef.current = null;
			}
		};
	}, [focusRef, readOnly]);

	const commit = (): void => {
		const edit = editRef.current;
		editRef.current = null;
		if (edit == null || !edit.isChanged) {
			return;
		}
		void workspace.pages.rename(path, { content: edit.content }).catch((error: unknown) => {
			shownAskRef.current++;
			workspace.showTitle(path, null);
			editorRef.current?.reset();
			setRefusal(errorMessage(error));
		});
	};

	// Notion's peek titles are 32px against a page's 40px. The title starts where the text below does, whose lines
	// sit 2px inside the editor.
	const className = cn(PAGE_TITLE, 'pl-0.5', isSmall && 'text-(length:--content-title-sm)');
	return (
		<>
			<TitleEditor
				parts={read}
				text={title}
				path={path}
				readOnly={readOnly}
				isTemplate={isTemplate}
				placeholder="New page"
				label="Page title"
				className={className}
				ariaInvalid={refusal != null}
				ariaDescribedBy={refusal != null ? 'page-title-refusal' : undefined}
				handleRef={editorRef}
				onChange={(edit) => {
					editRef.current = edit;
					setRefusal(null);
					showTyped(edit);
				}}
				onCommit={commit}
				// Like Notion, the text's first block takes the caret with the title after it, and the title's blur
				// renames the page
				onEnter={(rest) => page.goOnInText(rest)}
				onDown={onDown}
				openLink={(target) => void workspace.openLink(target, 'current-tab', path)}
				watchLinkIcon={(target, onIcon) =>
					workspace.links.watch(path, target, (link) =>
						onIcon(linkIcon(workspace, link), linkTitle(workspace, link))
					)
				}
				LinkSearchPopup={LinkSearchPopup}
			/>
			{refusal != null ? (
				<p id="page-title-refusal" role="alert" className="text-error-ink mt-1 text-sm">
					{refusal}
				</p>
			) : null}
		</>
	);
};

interface TPageTitleProps {
	page: PageCx;
	path: string;
	/** `title:`'s inline nodes as the page's file gives them, `null` without the key */
	parts: string | null;
	/** Shows the title without renaming, such as a locked page's */
	readOnly?: boolean;
	/** The peek's smaller title */
	isSmall?: boolean;
	/** A template's title, whose `@` menu offers the day a page is made from it, Notion's @Today */
	isTemplate?: boolean;
	/** Set to what puts the caret at the title's end while the title can take it */
	focusRef: React.RefObject<(() => void) | null>;
	/** ↓, or → at the title's end: the caret goes to the start of the first block */
	onDown: () => void;
}
