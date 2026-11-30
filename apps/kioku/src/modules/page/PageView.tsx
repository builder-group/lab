import { useCompute, useFeatureState } from 'feature-react/state';
import React from 'react';
import { createPortal } from 'react-dom';
import { PAGE_TITLE, PageFrame, tellError, toasts, tryOrTell } from '@/components';
import {
	commands,
	DATABASE_FILE,
	isErrorKind,
	isNative,
	type PropertyChanges
} from '@/environment';
import { cn, errorMessage } from '@/lib';
import {
	changedProperties,
	EmbeddedView,
	propertyChange,
	PropertyList,
	TemplateBanner,
	TemplatePicker,
	useDatabaseSchema
} from '../database';
import {
	KernelEditor,
	type TDatabaseViewProps,
	type TKernelEditorHandle,
	type TLinkIcon,
	type TMarkdownTextHandle
} from '../editor';
import {
	canShowInPlace,
	PageChanges,
	pageMarkDecorations,
	PageRenderContext,
	PageReviewBar,
	PageVersionInPlace,
	usePageReview,
	type TPageRender
} from '../source-control';
import {
	baseName,
	frontmatterText,
	iconBase,
	imagePath,
	isImageIcon,
	isPeekClick,
	isTemplatePath,
	isUntitledName,
	joinPath,
	KeyHold,
	openTargetOf,
	pageText,
	pageTitle,
	parentPath,
	parsePageFile,
	templateDatabase,
	useWorkspace,
	type TOpenTarget,
	type TPageFile,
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
import { LOCKED_KEY, pageSettings, registerPageSettings, WIDTH_KEY } from './page-settings';
import { PageCover, PageHeader } from './PageHeader';
import { PagePanel, type TPagePanelSlot } from './PagePanel';
import { PagePicker } from './PagePicker';
import { titleLabel, TitleMentions } from './title-mentions';
import { usePageReload } from './use-page-reload';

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
	const diskRevision = useFeatureState(workspace.$diskRevision);
	const isMarkdownMode = useFeatureState($isMarkdownMode) && canEditAsMarkdown;
	const change = useCompute(
		workspace.versions.$changes,
		(list) => list.find((c) => c.path === path) ?? null,
		[path]
	);
	// The file's content on disk, which changes with an agent's write or an outside change, so the page reloads
	const diskId = change?.id ?? null;
	const isOutside = change?.origin === 'outside';
	// A database's template shows that database's properties, as the presets of rows made from it
	const templateOf = useCompute(
		workspace.$files,
		(files) =>
			templateDatabase(
				path,
				files.filter((f) => f.path.endsWith(`/${DATABASE_FILE}`)).map((f) => parentPath(f.path))
			),
		[path]
	);
	const database = templateOf ?? parentPath(path);
	const { schema, editSchema, reload: reloadSchema } = useDatabaseSchema(database);
	// A page outside a database, whose properties its panel shows; known before the schema is read
	const isPlain = useCompute(
		workspace.$files,
		(files) => !files.some((f) => f.path === joinPath(database, DATABASE_FILE)),
		[database]
	);
	// The template choice of an empty row page, put aside once the person goes into its text, as Enter in Notion's
	// title does
	const [isPickerDismissed, setIsPickerDismissed] = React.useState(false);
	// The page's path now: the view stays as its title renames the file, so saves and reads go by this
	const pathRef = React.useRef(path);
	React.useLayoutEffect(() => {
		pathRef.current = path;
	}, [path]);
	const [file, setFile] = React.useState<TPageFile | null>(null);
	const fileRef = React.useRef<TPageFile | null>(null);
	const lastWrittenRef = React.useRef<string | null>(null);
	// The file's text as the page last read or wrote it, which typing merges from with an agent's write since
	const diskTextRef = React.useRef<string | null>(null);
	const pendingRef = React.useRef<{ timer: number; text: string } | null>(null);
	const savingRef = React.useRef<Promise<void> | null>(null);
	const editorRef = React.useRef<TKernelEditorHandle | null>(null);
	// The same once ready, for the panel's words and headings
	const [editor, setEditor] = React.useState<TKernelEditorHandle | null>(null);
	// Puts the caret at the title's end, `null` for a journal page's fixed title
	const titleFocusRef = React.useRef<(() => void) | null>(null);
	// Bumped when a write was refused, so the page shows what is on disk again
	const [refusedCount, setRefusedCount] = React.useState(0);
	const review = usePageReview(path);
	// The ambiguous link whose pages show for picking one, see `AmbiguousLinkPicker`
	const [linkPick, setLinkPick] = React.useState<TLinkPick | null>(null);
	// Markdown mode's text when it was shown, `null` while the page's editor shows; the reload hook sets it
	const [markdown, setMarkdown] = React.useState<string | null>(null);
	const markdownRef = React.useRef<TMarkdownTextHandle | null>(null);
	const isMarkdownRef = React.useRef(isMarkdownMode);
	// While Markdown mode has the page, its text is the typing, and the page's editor lacks it until the mode is left
	const isEditorBehindRef = React.useRef(false);
	// Reads the file again, set once the reload hook is made
	const reloadRef = React.useRef<(() => void) | null>(null);
	// Whether the person switched the mode in this view, so Markdown mode takes the caret
	const [isModeSwitched, setIsModeSwitched] = React.useState(false);
	// Where the page's editor had the caret when Markdown mode came on, so the text puts it in the same line
	const [caretAtSwitch, setCaretAtSwitch] = React.useState<TEditorCaret | null>(null);

	// MARK: - Loading and saving

	const flush = React.useCallback(async () => {
		// The editor reports typing a moment after it, so take what it holds now, before anything waits: a flush
		// as the page closes runs while its editor unmounts
		const editor = isEditorBehindRef.current ? null : editorRef.current;
		// The editor writes its text through the Markdown engine a moment after typing; wait for it
		if (editor?.settle != null) {
			await editor.settle();
		}
		const typed = editor?.currentText() ?? null;
		const current = fileRef.current;
		if (typed != null && current != null && typed !== current.body) {
			const next = { ...current, body: typed };
			const text = pageText(next);
			fileRef.current = next;
			if (text !== lastWrittenRef.current) {
				lastWrittenRef.current = text;
				window.clearTimeout(pendingRef.current?.timer);
				pendingRef.current = { text, timer: 0 };
			}
		}
		// A save on its way finishes first, so a close or a rename that flushes waits for it too, and saves stay
		// in order, each from the text the one before wrote
		await savingRef.current;
		const pending = pendingRef.current;
		if (pending == null) {
			// Another flush took it, and its save may have started meanwhile
			await savingRef.current;
			return;
		}
		window.clearTimeout(pending.timer);
		pendingRef.current = null;
		const isMarkdownTyping = isEditorBehindRef.current;
		if (isMarkdownTyping) {
			// The panel's properties follow the frontmatter as typed
			fileRef.current = parsePageFile(pending.text);
			setFile(fileRef.current);
		}
		const saving = (async (): Promise<void> => {
			try {
				const wrote = await workspace.savePage(pathRef.current, pending.text, diskTextRef.current);
				diskTextRef.current = pending.text;
				if (wrote === 'replaced') {
					tellReplaced(workspace, pathRef.current);
				}
				// Merged with a write since, such as an agent's: Markdown mode shows the file as it is now
				if (isMarkdownTyping && wrote !== 'written') {
					reloadRef.current?.();
				}
			} catch (error) {
				// Deleted meanwhile, such as by an agent or a pull: the typing stays in the editor while its tab is open,
				// and in a toast that writes the page again
				if (isErrorKind(error, 'deletedSinceRead')) {
					tellDeleted(workspace, pathRef.current, pending.text);
					return;
				}
				// Such as a page that changed outside Kioku meanwhile: Rust refuses to write over that change
				tellError("Couldn't save this page", error);
				lastWrittenRef.current = null;
				setRefusedCount((n) => n + 1);
			}
		})();
		savingRef.current = saving;
		await saving;
		if (savingRef.current === saving) {
			savingRef.current = null;
		}
	}, [workspace]);

	// The editor reports once typing pauses, so its text goes to disk at once
	const save = React.useCallback(
		(next: TPageFile) => {
			fileRef.current = next;
			const text = pageText(next);
			if (text === lastWrittenRef.current) {
				if (pendingRef.current != null) {
					window.clearTimeout(pendingRef.current.timer);
					pendingRef.current = null;
				}
				return;
			}
			lastWrittenRef.current = text;
			if (pendingRef.current != null) {
				window.clearTimeout(pendingRef.current.timer);
			}
			pendingRef.current = { text, timer: window.setTimeout(() => void flush(), 0) };
		},
		[flush]
	);

	// Markdown mode reports each change, and its text goes to disk once typing pauses
	const saveMarkdown = React.useCallback(
		(text: string) => {
			if (text === lastWrittenRef.current) {
				return;
			}
			lastWrittenRef.current = text;
			window.clearTimeout(pendingRef.current?.timer);
			pendingRef.current = { text, timer: window.setTimeout(() => void flush(), SAVE_DELAY_MS) };
		},
		[flush]
	);

	// The editor takes new text in place, see `usePageReload`
	const reload = usePageReload({
		pathRef,
		flush,
		editorRef,
		fileRef,
		lastWrittenRef,
		diskTextRef,
		pendingRef,
		markdownRef,
		isMarkdownRef,
		isEditorBehindRef,
		setMarkdown,
		setFile
	});
	React.useEffect(() => {
		reloadRef.current = reload;
	}, [reload]);

	// Entering and leaving Markdown mode go through a read, one at a time with the others: entering writes the
	// editor's typing and shows the file, leaving writes the text's typing and hands the file to the editor
	React.useEffect(() => {
		if (isMarkdownRef.current === isMarkdownMode) {
			return;
		}
		isMarkdownRef.current = isMarkdownMode;
		if (isMarkdownMode) {
			setCaretAtSwitch(editorRef.current?.caret?.() ?? null);
		}
		setIsModeSwitched(true);
		reload();
	}, [isMarkdownMode, reload]);

	// Reads the file again when it may have changed on disk: an undo, a link written from another page, a pull, an
	// agent's write
	React.useEffect(() => {
		reload();
	}, [diskRevision, diskId, refusedCount, reload]);

	// Write what's typed before switching pages or closing, and before a rename or delete moves the file
	React.useEffect(() => {
		const unregister = workspace.registerFlush(path, flush);
		return () => {
			unregister();
			void flush();
		};
	}, [workspace, path, flush]);

	// MARK: - Properties

	// In Markdown mode, Rust changes the lines in the file once its typing is written, and the text then reads the
	// file again. Typing meanwhile is written from the text before the change, so it merges with it.
	const changePropertiesAsText = React.useCallback(
		(changes: PropertyChanges): void => {
			void (async () => {
				try {
					await flush();
					const before = parsePageFile(lastWrittenRef.current ?? '');
					if (before.isUnreadable) {
						return;
					}
					await workspace.setProperties(path, changes, before.properties);
				} catch (error) {
					tellError("Couldn't change the property", error);
				}
				reload();
			})();
		},
		[workspace, path, flush, reload]
	);
	// Rust changes the properties' lines in the file as it is, after the page's typing. The page shows the new
	// values at once and then takes the text Rust wrote, without reloading its editor.
	const changeProperties = React.useCallback(
		(changes: PropertyChanges): void => {
			const before = fileRef.current;
			if (before == null || before.isUnreadable) {
				return;
			}
			fileRef.current = { ...before, properties: changedProperties(before.properties, changes) };
			setFile(fileRef.current);
			if (isEditorBehindRef.current) {
				changePropertiesAsText(changes);
				return;
			}
			void (async () => {
				try {
					const text = await workspace.setProperties(path, changes, before.properties);
					const written = parsePageFile(text);
					// Typing since the write stays, below the new frontmatter
					const next = { ...written, body: (fileRef.current ?? written).body };
					diskTextRef.current = text;
					fileRef.current = next;
					lastWrittenRef.current = pageText(next);
					if (pendingRef.current != null) {
						pendingRef.current.text = pageText(next);
					}
					setFile(next);
				} catch (error) {
					// Such as a value an agent changed meanwhile: the page shows what is on disk again
					tellError("Couldn't change the property", error);
					lastWrittenRef.current = null;
					setRefusedCount((n) => n + 1);
				}
			})();
		},
		[workspace, path, changePropertiesAsText]
	);

	// MARK: - Page settings and find

	const { isFullWidth, isLocked } = pageSettings(file?.properties ?? {});
	const [isFindOpen, setIsFindOpen] = React.useState(false);
	// The page's text, which Find in page searches
	const [content, setContent] = React.useState<HTMLElement | null>(null);
	const canFind = !isMarkdownMode && markdown == null;

	// The page's menu, in the top bar, sets these through the page, so they follow its typing like a property. It is
	// the tab's page's; the side peek's page has none.
	React.useEffect(() => {
		if (!canEditAsMarkdown) {
			return;
		}
		return registerPageSettings(path, {
			isFullWidth,
			isLocked,
			setFullWidth: (isFull) => changeProperties(propertyChange(WIDTH_KEY, isFull ? 'full' : null)),
			setLocked: (locked) => changeProperties(propertyChange(LOCKED_KEY, locked ? true : null)),
			find: () => setIsFindOpen(true)
		});
	}, [path, canEditAsMarkdown, isFullWidth, isLocked, changeProperties]);

	// ⌘F finds in the tab's page, as in Notion; Markdown mode's text has its own
	React.useEffect(() => {
		if (!canEditAsMarkdown || !canFind) {
			return;
		}
		const onKeyDown = (e: KeyboardEvent): void => {
			const isFind = e.metaKey && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'f';
			if (isFind && !e.defaultPrevented) {
				e.preventDefault();
				setIsFindOpen(true);
			}
		};
		window.addEventListener('keydown', onKeyDown);
		return () => window.removeEventListener('keydown', onKeyDown);
	}, [canEditAsMarkdown, canFind]);

	// MARK: - UI

	// A change from outside Kioku keeps the page read-only until it is reviewed, and shows in place
	const isInPlace = canShowInPlace(review);

	// Enter in the title goes on in a text line at the top, with `rest`, the title after the caret, after the caret,
	// and `typed`, keys typed after an Enter before the page showed, typed there. The editor can show a moment after
	// the title; keys typed until then are held for it and typed after.
	const goOnInText = React.useCallback((rest: string, typed: string): void => {
		const goOn = (editor: TKernelEditorHandle, held: string): void => {
			editor.focus('start', rest, true);
			if (typed + held !== '') {
				editor.focus(null, typed + held);
			}
		};
		if (editorRef.current != null) {
			goOn(editorRef.current, '');
			return;
		}
		const hold = new KeyHold();
		// The title's blur renames the page meanwhile
		if (document.activeElement instanceof HTMLElement) {
			document.activeElement.blur();
		}
		const until = performance.now() + 3000;
		const focus = (): void => {
			if (editorRef.current != null) {
				goOn(editorRef.current, hold.release());
			} else if (performance.now() < until) {
				requestAnimationFrame(focus);
			} else {
				hold.release();
			}
		};
		requestAnimationFrame(focus);
	}, []);

	// Floats over the top of the page, where the header's Add icon row is, so the page doesn't move when it comes
	const bar =
		review != null ? (
			<div className="sticky top-0 z-20 h-0">
				<div
					className={cn('mx-auto w-full px-12 pt-1.5', !isFullWidth && 'max-w-(--w-page-column)')}
				>
					<PageReviewBar review={review} />
				</div>
			</div>
		) : null;
	// Over the page's top right, where it stays while the page scrolls
	const findBar =
		isFindOpen && canFind && content != null ? (
			<div className="sticky top-2 z-30 h-0">
				<div className="flex justify-end pr-3">
					<FindInPage root={content} onClose={() => setIsFindOpen(false)} />
				</div>
			</div>
		) : null;
	if (file == null) {
		return null;
	}
	const setFrontmatter = (name: 'icon' | 'cover', value: string | null): void => {
		changeProperties(propertyChange(name, value));
		if (name === 'icon') {
			workspace.showIcon(path, value);
		}
	};
	const pickLinkTarget = (link: HTMLElement): void => {
		const value = link.dataset['value'] ?? '';
		void tryOrTell("Couldn't read the link", async () => {
			const target = await workspace.resolveLink(path, value);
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
	// Like Notion, picking a template on an empty row page gives it the template's text and the presets it lacks
	const startFromTemplate = (name: string): void => {
		void tryOrTell("Couldn't start from the template", async () => {
			const current = fileRef.current ?? file;
			const next = parsePageFile(
				await workspace.startFromTemplate(database, name, path, pageText(current))
			);
			setFile(next);
			save(next);
			// The editor takes the template's text in place
			await editorRef.current?.receive(next.body);
		});
	};
	const lastEdit = async (body: string, from: number, to: number) => {
		// The file's lines: the frontmatter, then the body
		const text = pageText({ ...(fileRef.current ?? file), body });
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
					<PageCover path={path} cover={cover} readOnly={isHeaderReadOnly} onSet={setFrontmatter} />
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
							path={path}
							isSmall={isPeek}
							// The title is the file's name, which isn't in the text; renaming stays in the page
							readOnly={isMarkdownShown || isLocked}
							focusRef={titleFocusRef}
							// Like Notion, Enter in the title goes on in the text's first block, taking the title after the caret
							onEnter={(rest) => goOnInText(rest, '')}
							onTyped={(typed) => goOnInText('', typed)}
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
							onChange={(name, value) => changeProperties(propertyChange(name, value))}
						/>
					) : null}
					{isPickerShown ? (
						<TemplatePicker
							folder={database}
							onPick={startFromTemplate}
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
							autoFocus={isModeSwitched}
							caret={markdownCaret(markdown, caretAtSwitch)}
							handleRef={markdownRef}
							onChange={saveMarkdown}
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
							readOnly={isOutside || isLocked}
							handleRef={editorRef}
							onReady={setEditor}
							onChange={(body) => save({ ...(fileRef.current ?? file), body })}
							onOpenLink={(value) => void workspace.openLink(value, 'current-tab', path)}
							onLeaveTop={() => {
								const focusTitle = titleFocusRef.current;
								focusTitle?.();
								return focusTitle != null;
							}}
							watchLinkIcon={(value, onIcon) =>
								workspace.watchLink(path, value, (link) => onIcon(linkIcon(workspace, link)))
							}
							lastEdit={lastEdit}
							moveTo={async (target, markdown) => ({
								title: pageTitle(target),
								undo: await workspace.appendBlocks(target, markdown)
							})}
							imageUrl={(src) => {
								const media = imagePath(path, src);
								return media == null ? src : workspace.mediaUrl(media);
							}}
							linkForUrl={(url) => pageLinkForUrl(workspace, url)}
							addFile={async (file) => {
								const bytes = new Uint8Array(await file.arrayBuffer());
								const added = await workspace.addImage(path, { name: file.name, bytes });
								return markdownPath(added);
							}}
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
											onChange: changeProperties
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

// Markdown mode writes 300 ms after typing stops, as the page's editor does
const SAVE_DELAY_MS = 300;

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
				workspace.watchLink(path, value, (link) => onIcon(linkIcon(workspace, link)))
			}
			imageUrl={(src) => {
				const media = imagePath(path, src);
				return media == null ? src : workspace.mediaUrl(media);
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
	void workspace.resolveLink(from, value).then(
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
 * Tells the person their typing took the place of lines an agent changed at the same time, so that edit isn't lost
 * without a word. See `commands::save_page`.
 */
function tellReplaced(workspace: WorkspaceCx, path: string): void {
	const change = workspace.versions.$changes.get().find((c) => c.path === path);
	const agents = [...new Set((change?.agents ?? []).map((edit) => edit.agent))];
	const who = agents.length > 0 ? agents.join(' and ') : 'Another edit';
	toasts.add({
		title: `Your typing replaced part of ${agents.length > 0 ? `${who}'s edit` : 'another edit'}`,
		description: `${who} changed the same lines of ${pageTitle(path)} while you typed. Your text is there now.`,
		type: 'warning'
	});
}

/**
 * Tells that the page was deleted while the person typed, with Write it again, which makes the page again from
 * `text`, the typing the save had. The toast stays until it is closed, and a later save's toast replaces it.
 */
function tellDeleted(workspace: WorkspaceCx, path: string, text: string): void {
	const shown = deletedToasts.get(path);
	if (shown != null) {
		toasts.close(shown);
	}
	const id = toasts.add({
		title: `${pageTitle(path)} was deleted while you typed`,
		description: 'Your typing is kept here until you write the page again.',
		type: 'warning',
		timeout: 0,
		actionProps: {
			children: 'Write it again',
			onClick: () => {
				toasts.close(id);
				deletedToasts.delete(path);
				void tryOrTell("Couldn't write the page again", async () => {
					await workspace.write(path, text, null);
					workspace.open(path);
				});
			}
		}
	});
	deletedToasts.set(path, id);
}

// The toast of each page deleted while its typing was saved, see `tellDeleted`
const deletedToasts = new Map<string, string>();

/**
 * A linked page's icon for its `[[link]]`: an emoji, or an image icon by a URL that loads it, or for a link that
 * more than one page fits, how many. A link to a database without an icon shows none, as Notion's do, rather than
 * the page glyph.
 */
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
	return file != null ? { image: workspace.mediaUrl(file) } : null;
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
	const { path, readOnly = false, isSmall = false, focusRef, onEnter, onTyped, onDown } = props;
	const workspace = useWorkspace();
	const inputRef = React.useRef<HTMLInputElement>(null);
	const name = baseName(path);
	const title = isUntitledName(name) ? '' : name;
	const isDated = pageTitle(path) !== name;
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
	const [mentions] = React.useState(() => new TitleMentions());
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
		const focus = workspace.takeTitleFocus(path);
		const input = inputRef.current;
		if (focus == null || input == null) {
			focus?.typed();
			return;
		}
		input.focus();
		const [typed = '', ...lines] = focus.typed().split('\n');
		if (typed !== '') {
			const next = draftRef.current + typed;
			edit(next);
			requestAnimationFrame(() => input.setSelectionRange(next.length, next.length));
		}
		if (lines.length > 0) {
			// The text takes the caret, and the title's blur renames the page
			onTyped(lines.join('\n'));
		}
		// Note: once per opening, as `takeTitleFocus` answers once
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [workspace, path]);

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
			// The text takes the caret, and the title's blur renames the page
			onEnter(rest.trimStart());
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

	// Notion's peek titles are 32px against a page's 40px
	const className = cn(PAGE_TITLE, isSmall && 'text-(length:--content-title-peek)');
	if (isDated || readOnly) {
		return (
			<h1 className={cn(className, title === '' && !isDated && 'text-muted-foreground-3')}>
				{isDated ? pageTitle(path) : titleLabel(title) || 'Untitled'}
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
				placeholder="Untitled"
				aria-label="Page title"
				aria-invalid={refusal != null}
				aria-describedby={refusal != null ? 'page-title-refusal' : undefined}
				className={className}
			/>
			<LinkSearchPopup search={mentions} isTemplate={false} />
			{refusal != null ? (
				<p id="page-title-refusal" role="alert" className="text-destructive mt-1 text-sm">
					{refusal}
				</p>
			) : null}
		</>
	);
};

interface TPageTitleProps {
	path: string;
	/** Shows the title without renaming, as a journal page's fixed title does */
	readOnly?: boolean;
	/** The peek's smaller title */
	isSmall?: boolean;
	/** Set to what puts the caret at the title's end while the title can take it */
	focusRef: React.RefObject<(() => void) | null>;
	/** Enter in the title, with the title after the caret; the title's blur renames the page */
	onEnter: (rest: string) => void;
	/** Text typed after an Enter before the page showed, for the text's first line */
	onTyped: (text: string) => void;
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
