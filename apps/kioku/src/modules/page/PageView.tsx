import { useCompute, useEventCallback, useFeatureState } from 'feature-react/state';
import React from 'react';
import { PAGE_TITLE, PageFrame } from '@/components';
import { cn } from '@/lib';
import type { TLinkIcon } from '../blocks';
import { PropertyList, TemplateBanner, TemplatePicker, useDatabaseSchema } from '../database';
import { canShowInPlace, PageChanges, PageReviewBar, usePageReview } from '../review';
import {
	baseName,
	DATABASE_FILE,
	frontmatterText,
	iconBase,
	imagePath,
	isImageIcon,
	openTargetOf,
	PageCover,
	PageHeader,
	pageTitle,
	parentPath,
	parsePageFile,
	serializePageFile,
	tellError,
	templateDatabase,
	templatePath,
	tryOrTell,
	useWorkspace,
	withProperty,
	withTemplate,
	type TOpenTarget,
	type TPageFile,
	type WorkspaceCx
} from '../workspace';
import { MarkdownEditor, type TMarkdownEditorHandle } from './MarkdownEditor';

const SAVE_DELAY_MS = 300;

/** A page: its title, database properties when it is a row, and the editor. Saves to disk as you type. */
export const PageView: React.FC<TPageViewProps> = (props) => {
	const { path } = props;
	const workspace = useWorkspace();
	const diskRevision = useFeatureState(workspace.$diskRevision);
	const outside = useCompute(
		workspace.versions.$outside,
		(list) => list.find((c) => c.path === path) ?? null,
		[path]
	);
	const outsideId = outside?.id ?? null;
	const suggestion = useCompute(
		workspace.versions.$pendingSuggestions,
		(list) => list.find((s) => s.file.path === path) ?? null,
		[path]
	);
	// Changes when a suggestion is kept in part or whole, so the page reloads what was written
	const suggestionKey =
		suggestion == null
			? null
			: `${suggestion.set.id}:${suggestion.file.base}:${suggestion.file.proposed}`;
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
	const { schema, editSchema } = useDatabaseSchema(database);
	// The template choice of an empty row page, put aside once the person continues with an empty page
	const [isPickerDismissed, setIsPickerDismissed] = React.useState(false);
	const [file, setFile] = React.useState<TPageFile | null>(null);
	const [loadCount, setLoadCount] = React.useState(0);
	const fileRef = React.useRef<TPageFile | null>(null);
	const lastWrittenRef = React.useRef<string | null>(null);
	const pendingRef = React.useRef<{ timer: number; text: string } | null>(null);
	const editorRef = React.useRef<TMarkdownEditorHandle | null>(null);
	// Bumped when a write was refused, so the page shows what is on disk again
	const [refusedCount, setRefusedCount] = React.useState(0);
	// The file's text as last read or written, which a suggestion shows in place only while it is its base
	const [diskText, setDiskText] = React.useState<string | null>(null);
	const review = usePageReview(path);
	// The change set whose suggestion the person put aside to write on the page meanwhile, by clicking its text or E
	const [editingSet, setEditingSet] = React.useState<string | null>(null);
	// Where the caret goes once the editor shows: the block of text clicked and how far into it
	const caretRef = React.useRef<{ text: string; offset: number } | null>(null);

	// MARK: - Loading and saving

	const flush = React.useCallback(async () => {
		// The editor reports typing a moment after it, so take what it holds now
		const typed = editorRef.current?.currentText() ?? null;
		const current = fileRef.current;
		if (typed != null && current != null && typed !== current.body) {
			const next = { ...current, body: typed };
			const text = serializePageFile(next);
			fileRef.current = next;
			if (text !== lastWrittenRef.current) {
				lastWrittenRef.current = text;
				window.clearTimeout(pendingRef.current?.timer);
				pendingRef.current = { text, timer: 0 };
			}
		}
		const pending = pendingRef.current;
		if (pending == null) {
			return;
		}
		window.clearTimeout(pending.timer);
		pendingRef.current = null;
		try {
			await workspace.write(path, pending.text);
			setDiskText(pending.text);
		} catch (error) {
			// Such as a page that changed outside Kioku meanwhile: Rust refuses to write over that change
			tellError("Couldn't save this page", error);
			lastWrittenRef.current = null;
			setRefusedCount((n) => n + 1);
		}
	}, [workspace, path]);

	const save = React.useCallback(
		(next: TPageFile) => {
			fileRef.current = next;
			const text = serializePageFile(next);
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
			pendingRef.current = { text, timer: window.setTimeout(() => void flush(), SAVE_DELAY_MS) };
		},
		[flush]
	);

	// Reloads when the file may have changed on disk: an undo, a link written from another page, a pull, a kept
	// suggestion. Typing not written yet goes to disk first, or the save timer would write it over the reloaded
	// text, and the next keystroke would drop it again.
	React.useEffect(() => {
		let isCurrent = true;
		const load = async (): Promise<void> => {
			let text: string | null;
			do {
				await flush();
				text = await workspace.read(path).catch(() => null);
			} while (pendingRef.current != null && isCurrent);
			if (!isCurrent) {
				return;
			}
			setDiskText(text);
			// Unchanged since this page wrote it: keep the editor, and with it the cursor
			if (text != null && fileRef.current != null && text === lastWrittenRef.current) {
				return;
			}
			const parsed = text == null ? null : parsePageFile(text);
			lastWrittenRef.current = text;
			fileRef.current = parsed;
			setFile(parsed);
			setLoadCount((n) => n + 1);
		};
		void load();
		return () => {
			isCurrent = false;
		};
	}, [workspace, path, flush, diskRevision, outsideId, suggestionKey, refusedCount]);

	// Write what's typed before switching pages or closing, and before a rename or delete moves the file
	React.useEffect(() => {
		const unregister = workspace.registerFlush(path, flush);
		return () => {
			unregister();
			void flush();
		};
	}, [workspace, path, flush]);

	// MARK: - UI

	// A change from outside Kioku keeps the page read-only until it is reviewed. An agent's suggestion waits
	// outside the file: the page shows it in place, and clicking its text or E shows the page to write on meanwhile.
	const isPending = outside != null;
	const isEditing = review?.kind === 'suggestion' && editingSet === review.set.id;
	const canShow = canShowInPlace(review, diskText);
	const isInPlace = canShow && !isEditing;
	const canEdit = review?.kind === 'suggestion' && canShow;
	const setEditing = useEventCallback((next: boolean): void => {
		if (review?.kind !== 'suggestion') {
			return;
		}
		if (next) {
			setEditingSet(review.set.id);
			return;
		}
		// Typing goes to disk first, so the changes show against what was typed
		void flush().then(() => setEditingSet(null));
	});

	// E edits the page, like clicking its text, unless something else takes typing
	React.useEffect(() => {
		if (!isInPlace || !canEdit) {
			return;
		}
		const onKey = (event: KeyboardEvent): void => {
			const isPlain = !event.metaKey && !event.ctrlKey && !event.altKey;
			if (event.key !== 'e' || !isPlain || takesTyping(event.target) || event.defaultPrevented) {
				return;
			}
			event.preventDefault();
			caretRef.current = null;
			setEditing(true);
		};
		window.addEventListener('keydown', onKey);
		return () => window.removeEventListener('keydown', onKey);
	}, [isInPlace, canEdit, setEditing]);

	// A journal page just opened takes the caret in its text as soon as its editor is ready
	React.useEffect(() => {
		if (loadCount === 0 || !workspace.takeBodyFocus(path)) {
			return;
		}
		let frame = 0;
		let tries = 0;
		const focus = (): void => {
			if (editorRef.current != null) {
				editorRef.current.focus('end');
			} else if (tries++ < 60) {
				frame = requestAnimationFrame(focus);
			}
		};
		focus();
		return () => cancelAnimationFrame(frame);
	}, [workspace, path, loadCount]);

	// The editor takes focus once it shows, with the caret where the text was clicked
	React.useEffect(() => {
		if (isEditing) {
			editorRef.current?.focus(caretRef.current);
			caretRef.current = null;
		}
	}, [isEditing]);

	// A click into the unchanged text edits the page there; a click on a change focuses it for ⌘↵ and ⌘⌫
	const editFromClick = (event: React.MouseEvent): void => {
		const target = event.target instanceof Element ? event.target : null;
		const isControl = target?.closest('a, button, input, [data-change], .kioku-link-row') != null;
		if (!canEdit || isControl || window.getSelection()?.isCollapsed === false) {
			return;
		}
		caretRef.current = caretAt(event.clientX, event.clientY);
		setEditing(true);
	};

	// Floats over the top of the page, where the header's Add icon row is, so the page doesn't move when it comes
	const bar =
		review != null ? (
			<div className="sticky top-0 z-20 h-0">
				<div className="mx-auto w-full max-w-[804px] px-12 pt-1.5">
					<PageReviewBar
						review={review}
						isEditing={isEditing}
						onEditingChange={canEdit ? setEditing : null}
					/>
				</div>
			</div>
		) : null;
	if (file == null) {
		return suggestion?.file.operation === 'create' ? (
			<>
				{bar}
				<PageFrame className="pt-12 pb-0">
					<PageTitle path={path} />
				</PageFrame>
			</>
		) : null;
	}
	const setFrontmatter = (name: 'icon' | 'cover', value: string | null): void => {
		const current = fileRef.current ?? file;
		if (current.isUnreadable) {
			return;
		}
		const next = withProperty(current, name, value);
		setFile(next);
		save(next);
		if (name === 'icon') {
			workspace.showIcon(path, value);
		}
	};
	const cover = frontmatterText(file.properties, 'cover');
	const isHeaderReadOnly = isPending || isInPlace || file.isUnreadable;
	const isPickerShown =
		schema != null &&
		templateOf == null &&
		!isPickerDismissed &&
		!isPending &&
		!isInPlace &&
		!file.isUnreadable &&
		file.body.trim() === '';
	// Like Notion, picking a template on an empty row page gives it the template's text and the presets it lacks
	const startFromTemplate = (name: string): void => {
		void tryOrTell("Couldn't start from the template", async () => {
			const text = await workspace.read(templatePath(database, name));
			const next = withTemplate(fileRef.current ?? file, text, new Date(), baseName(path));
			setFile(next);
			save(next);
			// The editor starts again from the template's text
			setLoadCount((n) => n + 1);
		});
	};
	return (
		<>
			{bar}
			{cover != null ? (
				<PageCover path={path} cover={cover} readOnly={isHeaderReadOnly} onSet={setFrontmatter} />
			) : null}
			<PageFrame className={cn('pb-0', cover != null ? 'pt-0' : 'pt-4')}>
				{templateOf != null ? <TemplateBanner database={templateOf} /> : null}
				<PageHeader
					owner={path}
					icon={frontmatterText(file.properties, 'icon')}
					hasCover={cover != null}
					readOnly={isHeaderReadOnly}
					onSet={setFrontmatter}
				>
					<PageTitle path={path} />
				</PageHeader>
				{schema != null ? (
					<PropertyList
						path={path}
						schema={schema}
						values={file.properties}
						readOnly={isPending || isInPlace}
						isUnreadable={file.isUnreadable}
						editSchema={editSchema}
						templateOf={templateOf}
						onChange={(name, value) => {
							const current = fileRef.current ?? file;
							if (current.isUnreadable) {
								return;
							}
							const next = withProperty(current, name, value);
							setFile(next);
							save(next);
						}}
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

				{isInPlace && review != null ? (
					<div
						className={cn(schema == null && 'mt-4', canEdit && 'cursor-text')}
						onClick={editFromClick}
					>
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
					// The editor stays while the changes show, so editing again brings back the caret where it was
					hidden={isInPlace}
					className={cn(schema == null && 'mt-3')}
					onClickCapture={(e) => {
						if (e.metaKey) {
							openLinkInTab(workspace, e, openTargetOf(e));
						}
					}}
					onMouseUpCapture={(e) => {
						if (e.button === 1) {
							openLinkInTab(workspace, e, 'background-tab');
						}
					}}
				>
					<MarkdownEditor
						key={`${path}:${loadCount}`}
						initial={file.body}
						path={path}
						readOnly={isPending}
						handleRef={editorRef}
						onChange={(body) => save({ ...(fileRef.current ?? file), body })}
						onOpenLink={(value) => void workspace.openLink(value)}
						watchLinkIcon={(value, onIcon) =>
							workspace.watchLinkIcon(value, (icon) => onIcon(linkIcon(workspace, value, icon)))
						}
						mediaUrl={(file) => workspace.mediaUrl(file)}
						lastEdit={async (body, from, to) => {
							// The file's lines: the frontmatter as it would be written, then the body
							const text = serializePageFile({ ...(fileRef.current ?? file), body });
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
						}}
						moveTo={async (target, markdown) => ({
							title: pageTitle(target),
							undo: await workspace.appendBlocks(target, markdown)
						})}
					/>
				</div>
			</PageFrame>
		</>
	);
};

interface TPageViewProps {
	path: string;
}

/**
 * A page's Markdown through its own renderer, read-only: unchanged blocks between changes, or with `before` a
 * changed part with its changes marked
 */
export const PagePart: React.FC<TPagePartProps> = (props) => {
	const { path, markdown, before } = props;
	const workspace = useWorkspace();
	return (
		<MarkdownEditor
			initial={markdown}
			path={path}
			readOnly
			isPart
			before={before}
			onChange={() => {}}
			onOpenLink={(value) => void workspace.openLink(value)}
			watchLinkIcon={(value, onIcon) =>
				workspace.watchLinkIcon(value, (icon) => onIcon(linkIcon(workspace, value, icon)))
			}
			mediaUrl={(file) => workspace.mediaUrl(file)}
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
 * Opens a `[[link]]` that was ⌘-clicked or middle-clicked in a tab, before the editor opens it in this one. See
 * the wikilink inline block in modules/blocks/inline/wikilink.
 */
function openLinkInTab(workspace: WorkspaceCx, e: React.MouseEvent, target: TOpenTarget): void {
	const clicked = e.target as HTMLElement;
	// A link, or a link row, which opens its link from anywhere on it
	const link =
		clicked.closest<HTMLElement>('a[data-type="wikilink"]') ??
		clicked.closest('.kioku-link-row')?.querySelector<HTMLElement>('a[data-type="wikilink"]');
	if (link == null) {
		return;
	}
	e.preventDefault();
	e.stopPropagation();
	void workspace.openLink(link.dataset['value'] ?? '', target);
}

/** Whether a key pressed on `target` types into it, such as in an input or the editor */
function takesTyping(target: EventTarget | null): boolean {
	return (
		target instanceof HTMLElement &&
		(target.isContentEditable || target.closest('input, textarea, select, [role="dialog"]') != null)
	);
}

/**
 * The block of text at a point and how many characters into it, read from the page's unchanged blocks, so the
 * editor can put the caret there. WebKit's `caretRangeFromPoint`, which the app's WKWebView has.
 */
function caretAt(x: number, y: number): { text: string; offset: number } | null {
	const range = document.caretRangeFromPoint(x, y);
	const node = range?.startContainer ?? null;
	const block = (node instanceof Element ? node : node?.parentElement)?.closest(
		'p, h1, h2, h3, h4, h5, h6, td, th'
	);
	if (range == null || node == null || block == null) {
		return null;
	}
	// The characters before the point within the block
	const before = document.createRange();
	before.setStart(block, 0);
	before.setEnd(node, range.startOffset);
	return { text: block.textContent, offset: before.toString().length };
}

/** A linked page's icon for its `[[link]]`: an emoji, or an image icon by a URL that loads it */
function linkIcon(workspace: WorkspaceCx, value: string, icon: string | null): TLinkIcon | null {
	if (icon == null || !isImageIcon(icon)) {
		return icon == null ? null : { emoji: icon };
	}
	const page = workspace.linkedPage(value);
	const file = page != null ? imagePath(iconBase(page), icon) : null;
	return file != null ? { image: workspace.mediaUrl(file) } : null;
}

/** Editable title that renames the file, or a fixed date title for journal pages */
const PageTitle: React.FC<{ path: string }> = (props) => {
	const { path } = props;
	const workspace = useWorkspace();
	const name = baseName(path);
	const isDated = pageTitle(path) !== name;
	const [draft, setDraft] = React.useState(name);
	const [draftFor, setDraftFor] = React.useState(name);
	if (draftFor !== name) {
		setDraftFor(name);
		setDraft(name);
	}

	const commit = (): void => {
		if (draft.trim() === '' || draft === name) {
			setDraft(name);
			return;
		}
		// A failed rename, such as a name taken by a file only differing in case, keeps the old title
		void workspace.rename(path, draft).catch(() => setDraft(name));
	};

	const className = PAGE_TITLE;
	if (isDated) {
		return <h1 className={className}>{pageTitle(path)}</h1>;
	}
	return (
		<input
			value={draft}
			onChange={(e) => setDraft(e.target.value)}
			onBlur={commit}
			onKeyDown={(e) => {
				if (e.key === 'Enter') {
					e.currentTarget.blur();
				}
				if (e.key === 'Escape') {
					setDraft(name);
				}
			}}
			placeholder="Untitled"
			aria-label="Page title"
			className={className}
		/>
	);
};
