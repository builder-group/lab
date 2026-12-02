import { useCompute, useFeatureState } from 'feature-react/state';
import React from 'react';
import { createPortal } from 'react-dom';
import { PAGE_TITLE, PageFrame, tellError, tryOrTell } from '@/components';
import { commands, isNative, videoPlayerOrigin } from '@/environment';
import { cn, errorMessage } from '@/lib';
import {
	EmbeddedView,
	PropertyList,
	TemplateBanner,
	TemplatePicker,
	useDatabaseSchema
} from '../database';
import {
	KernelEditor,
	type TDatabaseViewProps,
	type TKernelEditorHandle,
	type TLinkIcon
} from '../editor';
import {
	canShowInPlace,
	PageChanges,
	PageConflictBar,
	pageMarkDecorations,
	PageRenderContext,
	PageReviewBar,
	PageVersionInPlace,
	usePageReview,
	type TPageRender
} from '../source-control';
import {
	frontmatterText,
	iconBase,
	imagePath,
	isImageIcon,
	isPeekClick,
	isTemplatePath,
	openTargetOf,
	pageText,
	parentPath,
	propertyChange,
	templateDatabase,
	useWorkspace,
	type PageCx,
	type TOpenTarget,
	type TWatchedLink,
	type WorkspaceCx
} from '../workspace';
import { AmbiguousLinkPicker } from './AmbiguousLinkPicker';
import { FindInPage } from './FindInPage';
import { LinkPicker } from './LinkPicker';
import { LinkSearchPopup } from './LinkSearchPopup';
import {
	$isMarkdownMode,
	markdownCaret,
	setMarkdownMode,
	type TEditorCaret
} from './markdown-mode';
import { MarkdownMode } from './MarkdownMode';
import { coverPosition, PageCover, PageHeader, type THeaderKey } from './PageHeader';
import { PagePanel, type TPagePanelSlot } from './PagePanel';
import { PagePicker } from './PagePicker';
import { titleLabel, TitleMentions } from './title-mentions';

/**
 * A page: its title, database properties when it is a row, and the editor. Saves to disk as you type. With `panel`,
 * the tab's page also renders its panel there. With `canEditAsMarkdown`, the page shows its file as Markdown text
 * while Markdown mode is on, see `MarkdownMode`.
 */
export const PageView: React.FC<TPageViewProps> = (props) => {
	const { path, panel = null, canEditAsMarkdown = false, isPeek = false } = props;
	// A version picked in the panel's History, shown in place of the page while the panel is open
	const [shownVersion, setShownVersion] = React.useState<string | null>(null);
	const isPanelShown = panel != null;
	if (!isPanelShown && shownVersion != null) {
		setShownVersion(null);
	}
	const closeVersion = React.useCallback(() => setShownVersion(null), []);
	const workspace = useWorkspace();
	const isMarkdownMode = useFeatureState($isMarkdownMode) && canEditAsMarkdown;
	// The page's file, saving and reading; the view is keyed by who the page is, so it stays as the title renames it
	const [page] = React.useState(() =>
		workspace.openPage(path, { isTab: canEditAsMarkdown, isMarkdownMode })
	);
	const file = useFeatureState(page.$file);
	// Markdown mode's text when it was shown, `null` while the page's editor shows
	const markdown = useFeatureState(page.$markdown);
	const { isFullWidth, isLocked } = useFeatureState(page.$settings);
	const isOutside = useCompute(
		workspace.versions.$changes,
		(list) => list.some((c) => c.path === path && c.origin === 'outside'),
		[path]
	);
	// A database's template shows that database's properties, as the presets of rows made from it
	const templateOf = useCompute(
		workspace.tree.$files,
		(files) =>
			templateDatabase(
				path,
				files.filter((f) => f.kind === 'database').map((f) => f.path)
			),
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
	// Puts the caret at the title's end, `null` for a journal page's fixed title
	const titleFocusRef = React.useRef<(() => void) | null>(null);
	const review = usePageReview(path);
	// The ambiguous link whose pages show for picking one, see `AmbiguousLinkPicker`
	const [linkPick, setLinkPick] = React.useState<TLinkPick | null>(null);
	/*
	 * Set once the person switched Markdown mode in this view, so its text takes the caret, in the line where the
	 * page's editor had it when the mode came on
	 */
	const [modeSwitch, setModeSwitch] = React.useState<{ caret: TEditorCaret | null } | null>(null);

	React.useEffect(() => page.mount(), [page]);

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

	// ⌘F finds in the tab's page, as in Notion; Markdown mode's text has its own
	React.useEffect(() => {
		if (!canEditAsMarkdown || !canFind) {
			return;
		}
		const onKeyDown = (e: KeyboardEvent): void => {
			const isFind = e.metaKey && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'f';
			if (isFind && !e.defaultPrevented) {
				e.preventDefault();
				page.openFind();
			}
		};
		window.addEventListener('keydown', onKeyDown);
		return () => window.removeEventListener('keydown', onKeyDown);
	}, [page, canEditAsMarkdown, canFind]);

	// MARK: - UI

	// A change from outside Kioku keeps the page read-only until it is reviewed, and shows in place
	const isInPlace = canShowInPlace(review);

	// The page's floating bars, of which the host shows the most pressing
	const bar = (
		<>
			{review != null ? <PageReviewBar review={review} /> : null}
			<PageConflictBar path={path} />
		</>
	);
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
		if (name === 'icon') {
			workspace.showIcon(path, typeof value === 'string' ? value : null);
		}
	};
	const pickLinkTarget = (link: HTMLElement): void => {
		const value = link.dataset['value'] ?? '';
		void tryOrTell("Couldn't read the link", async () => {
			const target = await workspace.links.resolve(path, value);
			if (target.kind === 'ambiguous') {
				setLinkPick({ anchor: link, value, paths: target.paths });
			}
		});
	};
	const pointLink = (pick: TLinkPick, target: string): void => {
		setLinkPick(null);
		void tryOrTell("Couldn't change the link", () => workspace.pointLink(path, pick.value, target));
	};
	const cover = frontmatterText(file.properties, 'cover');
	// Markdown mode shows the page's header, but its icon, cover and properties are lines of the text below it
	const isMarkdownShown = markdown != null;
	// A locked page, like Notion's, keeps its title, icon, properties and text as they are until it is unlocked
	const isHeaderReadOnly =
		isOutside || isInPlace || file.isUnreadable || isMarkdownShown || isLocked;
	const isPickerShown =
		!isMarkdownShown &&
		schema != null &&
		templateOf == null &&
		!isPickerDismissed &&
		!isOutside &&
		!isInPlace &&
		!file.isUnreadable &&
		file.body.trim() === '';
	const lastEdit = async (body: string, from: number, to: number) => {
		// The file's lines: the frontmatter, then the body
		const text = pageText({ ...file, body });
		const offset = text.slice(0, text.length - body.length).split('\n').length - 1;
		const edit = await workspace.blockEdit(path, text, from + offset, to + offset);
		if (edit == null) {
			return null;
		}
		// Unsaved lines are the person's, saved ones whoever saved the version, such as through a sync
		const author = edit.author ?? workspace.info.user;
		const person = author === workspace.info.user ? 'You' : author;
		return {
			who: edit.agents.length > 0 ? edit.agents.join(', ') : person,
			time: edit.time,
			isUnsaved: edit.isUnsaved
		};
	};
	return (
		<>
			{shownVersion != null ? (
				<PageRenderContext value={PAGE_RENDER}>
					<PageVersionInPlace path={path} versionId={shownVersion} onClose={closeVersion} />
				</PageRenderContext>
			) : null}
			{/* The page stays open under a version, with its editor, typing and scroll, and shows again as it was */}
			<div className={shownVersion != null ? 'hidden' : 'contents'}>
				{bar}
				{findBar}
				{cover != null ? (
					<PageCover
						path={path}
						cover={cover}
						position={coverPosition(file.properties['cover_position'])}
						readOnly={isHeaderReadOnly}
						onSet={setFrontmatter}
					/>
				) : null}
				<PageFrame
					width={isFullWidth ? 'full' : 'page'}
					// The peek's title sits close under its bar, as Notion's does, so a new row's text starts on screen
					className={cn('pb-0', cover != null || isPeek ? 'pt-0' : 'pt-4')}
				>
					{templateOf != null ? <TemplateBanner database={templateOf} /> : null}
					<PageHeader
						owner={path}
						icon={frontmatterText(file.properties, 'icon')}
						hasCover={cover != null}
						readOnly={isHeaderReadOnly}
						isTight={isPeek}
						onSet={setFrontmatter}
					>
						<PageTitle
							page={page}
							path={path}
							isSmall={isPeek}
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
							readOnly={isOutside || isInPlace || isLocked}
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

					{markdown != null ? (
						<MarkdownMode
							initial={markdown}
							// An outside change waiting for review keeps it read-only, as it does the page
							readOnly={isOutside || isInPlace || !isMarkdownMode}
							autoFocus={modeSwitch != null}
							caret={markdownCaret(markdown, modeSwitch?.caret ?? null)}
							handleRef={page.textRef}
							onChange={(text) => page.saveText(text)}
							onDone={() => setMarkdownMode(false)}
						/>
					) : null}
					{isInPlace && review != null && !isMarkdownShown ? (
						<div className={cn(schema == null && 'mt-4')}>
							<PageChanges
								review={review}
								renderPart={(markdown, before) => (
									<PagePart
										key={`${before}\u0000${markdown}`}
										path={path}
										markdown={markdown}
										before={before}
									/>
								)}
							/>
						</div>
					) : null}
					<div
						ref={setContent}
						// The editor stays while the changes or Markdown mode show, so it keeps its state once they go
						hidden={isInPlace || isMarkdownShown}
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
							path={path}
							hasTitleKey={Object.hasOwn(file.properties, 'title')}
							readOnly={isOutside || isLocked}
							handleRef={editorRef}
							onReady={(handle) => {
								setEditor(handle);
								page.setEditor(handle);
							}}
							onChange={(body) => page.save(body)}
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
							moveTo={async (target, markdown) => ({
								title: workspace.tree.pageTitle(target),
								...(await workspace.appendBlocks(target, markdown))
							})}
							imageUrl={(src) => {
								const media = imagePath(path, src);
								return media == null ? src : workspace.media.url(media);
							}}
							linkForUrl={(url) => pageLinkForUrl(workspace, url)}
							addFile={async (file) => {
								const added = await workspace.media.addFile(path, file);
								return added != null ? markdownPath(added) : null;
							}}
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
							videoPlayer={videoPlayerOrigin}
							revealFile={
								isNative
									? (src) => {
											const media = imagePath(path, src);
											if (media != null) {
												void commands.revealInFinder(workspace.root, media);
											}
										}
									: undefined
							}
							isTemplate={isTemplatePath(path)}
							viewStateKey={`${workspace.root}/${path}`}
							DatabaseView={PageDatabaseView}
							LinkSearchPopup={LinkSearchPopup}
							PagePicker={PagePicker}
							LinkPicker={LinkPicker}
							createSubPage={(place, kind) =>
								void tryOrTell(`Couldn't make the ${kind}`, () =>
									workspace.createSubPage(path, place, kind)
								)
							}
							createPageFrom={(title, markdown) => workspace.createPageFrom(path, title, markdown)}
							// The peek closes on the Escape that lets go of selected blocks
							onEscapeOut={isPeek ? () => workspace.peek(null) : undefined}
						/>
					</div>
					{linkPick != null && !isOutside ? (
						<AmbiguousLinkPicker
							anchor={linkPick.anchor}
							paths={linkPick.paths}
							onPick={(target) => pointLink(linkPick, target)}
							onClose={() => setLinkPick(null)}
						/>
					) : null}
				</PageFrame>
			</div>
			{panel != null
				? createPortal(
						<PagePanel
							path={path}
							slot={panel}
							editor={editor}
							history={{ shown: shownVersion, onShow: setShownVersion }}
							// A row's and a template's properties stay under the title, as their database's
							properties={
								isPlain
									? {
											values: file.properties,
											readOnly: isOutside || isInPlace || isLocked,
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
	/** Where the tab's page panel shows, while it does */
	panel?: TPagePanelSlot | null;
	/** Whether the page follows Markdown mode, as a tab's page does and the side peek's doesn't */
	canEditAsMarkdown?: boolean;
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
 * changed part with its changes marked
 */
export const PagePart: React.FC<TPagePartProps> = (props) => {
	const { path, markdown, before } = props;
	const workspace = useWorkspace();
	return (
		<KernelEditor
			initial={markdown}
			path={path}
			readOnly
			isPart
			before={before}
			markChanges={pageMarkDecorations}
			onChange={() => {}}
			onOpenLink={(value) => void workspace.openLink(value, 'current-tab', path)}
			watchLinkIcon={(value, onIcon) =>
				workspace.links.watch(path, value, (link) =>
					onIcon(linkIcon(workspace, link), linkTitle(workspace, link))
				)
			}
			imageUrl={(src) => {
				const media = imagePath(path, src);
				return media == null ? src : workspace.media.url(media);
			}}
			DatabaseView={PageDatabaseView}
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
}

/**
 * How a review and a version in place show a page as the page does: its header read-only, and its blocks through
 * the page's own renderer
 */
export const PAGE_RENDER: TPageRender = {
	header: (path, icon, title) => (
		<PageHeader owner={path} icon={icon} hasCover={false} readOnly onSet={() => {}}>
			{title}
		</PageHeader>
	),
	markdown: (path, markdown, before) => (
		<PagePart key={`${before}\u0000${markdown}`} path={path} markdown={markdown} before={before} />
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
	void workspace.openLink(link.dataset['value'] ?? '', target, from);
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
	const value = link.dataset['value'] ?? '';
	void workspace.links.resolve(from, value).then(
		(found) => {
			if (found.kind === 'page' && found.path.endsWith('.md')) {
				workspace.peekPage(found.path);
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
 * A linked page's icon for its `[[link]]`: an emoji, or an image icon by a URL that loads it, or for a link that
 * more than one page fits, how many. A link to a database without an icon shows none, as Notion's do, rather than
 * the page glyph.
 */
/** The title of the page or database a link names, as it shows, `null` while it names no one page */
function linkTitle(workspace: WorkspaceCx, link: TWatchedLink): string | null {
	return link.target.kind === 'page' ? workspace.tree.pageTitle(link.target.path) : null;
}

function linkIcon(workspace: WorkspaceCx, link: TWatchedLink): TLinkIcon | null {
	const { target, icon, iconOwner, isDatabase } = link;
	if (target.kind === 'ambiguous') {
		return { ambiguous: target.paths.length };
	}
	if (icon == null) {
		return isDatabase ? { none: true } : null;
	}
	if (!isImageIcon(icon)) {
		return { emoji: icon };
	}
	const file = iconOwner != null ? imagePath(iconBase(iconOwner), icon) : null;
	return file != null ? { image: workspace.media.url(file) } : null;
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
	return workspace.exists(page) ? page.replace(/\.md$/i, '') : null;
}

/** The database module's view, for database view blocks */
const PageDatabaseView: React.FC<TDatabaseViewProps> = (props) => {
	const { pagePath, ...rest } = props;
	return <EmbeddedView thisPath={pagePath} {...rest} />;
};

/**
 * Editable title that renames the file, or a fixed date title for journal pages. A page without a title, named
 * `Untitled`, shows the title empty with "Untitled" as its placeholder, and a page just made takes the caret in it.
 * A refused rename, such as a title the page's database already has, keeps the old title and says why under it
 * until the title is edited again.
 */
const PageTitle: React.FC<TPageTitleProps> = (props) => {
	const { page, path, readOnly = false, isSmall = false, focusRef, onDown } = props;
	const workspace = useWorkspace();
	const inputRef = React.useRef<HTMLInputElement>(null);
	const title = workspace.tree.titleOf(path);
	const isDated = title !== '' && workspace.tree.pageTitle(path) !== title;
	const [draft, setDraft] = React.useState(title);
	const [draftFor, setDraftFor] = React.useState(title);
	const [refusal, setRefusal] = React.useState<string | null>(null);
	// What the blur renames to, which a key changes before the blur it causes renders
	const draftRef = React.useRef(draft);
	if (draftFor !== title) {
		setDraftFor(title);
		setDraft(title);
		setRefusal(null);
	}
	const edit = (next: string): void => {
		draftRef.current = next;
		setDraft(next);
		// The tab, the sidebar and a database's rows show the title as it is typed, before the rename writes it
		workspace.showTitle(path, next.trim() === title ? null : next);
	};
	// The title shows a date in it as Today while it is, and as written while it has the caret
	const [isFocused, setIsFocused] = React.useState(false);
	// `@` in the title opens the text's mention menu, whose pick types a date or a page's title
	const [mentions] = React.useState(
		() => new TitleMentions((link) => workspace.tree.titleOf(link))
	);
	React.useEffect(
		() =>
			mentions.listen((text, caret) => {
				draftRef.current = text;
				setDraft(text);
				requestAnimationFrame(() => inputRef.current?.setSelectionRange(caret, caret));
			}),
		[mentions]
	);
	React.useEffect(() => {
		draftRef.current = draft;
	}, [draft]);

	// A page just made takes the keys typed since it was asked for: the title's, then after an Enter the text's
	React.useEffect(() => {
		const input = inputRef.current;
		const keys = page.takeTitleKeys(input != null);
		if (keys == null || input == null) {
			return;
		}
		input.focus();
		if (keys.title !== '') {
			const next = draftRef.current + keys.title;
			edit(next);
			requestAnimationFrame(() => input.setSelectionRange(next.length, next.length));
		}
		if (keys.isGoingOn) {
			// The text takes the caret, and the title's blur renames the page
			page.goOnInText('');
		}
		// Note: once per page, as `takeTitleKeys` answers once
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [page]);

	// The text hands the caret up to the title's end
	React.useEffect(() => {
		if (isDated || readOnly) {
			return;
		}
		const focusEnd = (): void => {
			const input = inputRef.current;
			if (input != null) {
				input.focus();
				input.setSelectionRange(input.value.length, input.value.length);
			}
		};
		focusRef.current = focusEnd;
		return () => {
			if (focusRef.current === focusEnd) {
				focusRef.current = null;
			}
		};
	}, [focusRef, isDated, readOnly]);

	const commit = (): void => {
		const next = draftRef.current;
		if (next.trim() === title) {
			edit(title);
			return;
		}
		void workspace.rename(path, next).catch((error: unknown) => {
			edit(title);
			setRefusal(errorMessage(error));
		});
	};

	const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>): void => {
		const input = event.currentTarget;
		if (mentions.$query.get() != null && !event.nativeEvent.isComposing) {
			if (event.key === 'Escape') {
				event.preventDefault();
				mentions.close();
				return;
			}
			if (mentions.key(event.key)) {
				event.preventDefault();
				return;
			}
		}
		const caret = input.selectionStart ?? input.value.length;
		const isCaret = caret === input.selectionEnd;
		const isAtEnd = isCaret && caret === input.value.length;
		if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
			event.preventDefault();
			// Enter in the middle splits the title; at its start the title stays, since it is the page's name
			const rest = isCaret && caret > 0 ? input.value.slice(caret) : '';
			if (rest !== '') {
				edit(input.value.slice(0, caret).trimEnd());
			}
			// Like Notion, the text's first block takes the caret with the title after it, and the title's blur renames
			// the page
			page.goOnInText(rest.trimStart());
		} else if (event.key === 'ArrowDown' || (event.key === 'ArrowRight' && isAtEnd)) {
			event.preventDefault();
			onDown();
		} else if (event.key !== 'Escape') {
			return;
		}
		// Esc leaves the title, keeping what was typed
		if (document.activeElement === input) {
			input.blur();
		}
	};

	// Notion's peek titles are 32px against a page's 40px. The title starts where the text below does, whose lines
	// sit 2px inside the editor.
	const className = cn(PAGE_TITLE, 'pl-0.5', isSmall && 'text-(length:--content-title-peek)');
	if (isDated || readOnly) {
		return (
			<h1 className={cn(className, title === '' && !isDated && 'text-base-content/20')}>
				{isDated ? workspace.tree.pageTitle(path) : titleLabel(title) || 'New page'}
			</h1>
		);
	}
	return (
		<>
			<input
				ref={inputRef}
				value={isFocused ? draft : titleLabel(draft)}
				onChange={(e) => {
					edit(e.target.value);
					setRefusal(null);
					mentions.update(e.currentTarget);
				}}
				onSelect={(e) => mentions.update(e.currentTarget)}
				onFocus={() => setIsFocused(true)}
				onBlur={() => {
					setIsFocused(false);
					mentions.close();
					commit();
				}}
				onKeyDown={onKeyDown}
				placeholder="New page"
				aria-label="Page title"
				aria-invalid={refusal != null}
				aria-describedby={refusal != null ? 'page-title-refusal' : undefined}
				className={className}
			/>
			<LinkSearchPopup search={mentions} isTemplate={false} />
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
	/** Shows the title without renaming, as a journal page's fixed title does */
	readOnly?: boolean;
	/** The peek's smaller title */
	isSmall?: boolean;
	/** Set to what puts the caret at the title's end while the title can take it */
	focusRef: React.RefObject<(() => void) | null>;
	/** ↓, or → at the title's end: the caret goes to the start of the first block */
	onDown: () => void;
}

/**
 * A workspace file as a page's Markdown links it: `addImage`'s answer with each segment URL-escaped, so a name with
 * spaces stays one link
 */
function markdownPath(path: string): string {
	return path
		.split('/')
		.map((segment) => {
			try {
				return encodeURIComponent(decodeURIComponent(segment));
			} catch {
				return encodeURIComponent(segment);
			}
		})
		.join('/');
}
