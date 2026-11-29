import { useCompute, useFeatureState } from 'feature-react/state';
import React from 'react';
import { PAGE_TITLE, PageFrame, tellError, toasts, tryOrTell } from '@/components';
import { cn } from '@/lib';
import type { TLinkIcon } from '../blocks';
import {
	propertyChange,
	PropertyList,
	TemplateBanner,
	TemplatePicker,
	useDatabaseSchema
} from '../database';
import { isKernelEditor, KernelEditor, type TKernelEditorHandle } from '../editor';
import {
	canShowInPlace,
	PageChanges,
	pageMarkDecorations,
	PageReviewBar,
	usePageReview
} from '../review';
import {
	baseName,
	DATABASE_FILE,
	frontmatterText,
	iconBase,
	imagePath,
	isImageIcon,
	isTemplatePath,
	openTargetOf,
	PageCover,
	PageHeader,
	pageText,
	pageTitle,
	parentPath,
	parsePageFile,
	templateDatabase,
	templatePath,
	templateStart,
	useWorkspace,
	type TOpenTarget,
	type TPageFile,
	type WorkspaceCx
} from '../workspace';
import { LinkSearchPopup } from './LinkSearchPopup';
import { MarkdownEditor, PageDatabaseView } from './MarkdownEditor';
import { PagePicker } from './PagePicker';
import { useKernelReload } from './use-kernel-reload';

const SAVE_DELAY_MS = 300;

/** A page: its title, database properties when it is a row, and the editor. Saves to disk as you type. */
export const PageView: React.FC<TPageViewProps> = (props) => {
	const { path } = props;
	const workspace = useWorkspace();
	const diskRevision = useFeatureState(workspace.$diskRevision);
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
	const { schema, editSchema } = useDatabaseSchema(database);
	// The template choice of an empty row page, put aside once the person continues with an empty page
	const [isPickerDismissed, setIsPickerDismissed] = React.useState(false);
	const [file, setFile] = React.useState<TPageFile | null>(null);
	const [loadCount, setLoadCount] = React.useState(0);
	const fileRef = React.useRef<TPageFile | null>(null);
	const lastWrittenRef = React.useRef<string | null>(null);
	// The file's text as the page last read or wrote it, which typing merges from with an agent's write since
	const diskTextRef = React.useRef<string | null>(null);
	const pendingRef = React.useRef<{ timer: number; text: string } | null>(null);
	const savingRef = React.useRef<Promise<void> | null>(null);
	const editorRef = React.useRef<TKernelEditorHandle | null>(null);
	// Bumped when a write was refused, so the page shows what is on disk again
	const [refusedCount, setRefusedCount] = React.useState(0);
	const review = usePageReview(path);

	// MARK: - Loading and saving

	const flush = React.useCallback(async () => {
		// The editor reports typing a moment after it, so take what it holds now, before anything waits: a flush
		// as the page closes runs while its editor unmounts
		const editor = editorRef.current;
		// The kernel's editor writes its text through the Markdown engine a moment after typing; wait for it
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
		const saving = (async (): Promise<void> => {
			try {
				const wrote = await workspace.savePage(path, pending.text, diskTextRef.current);
				diskTextRef.current = pending.text;
				if (wrote === 'replaced') {
					tellReplaced(workspace, path);
				}
			} catch (error) {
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
	}, [workspace, path]);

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
			pendingRef.current = { text, timer: window.setTimeout(() => void flush(), SAVE_DELAY_MS) };
		},
		[flush]
	);

	// The kernel's editor takes new text in place, see `useKernelReload`
	const isKernel = isKernelEditor();
	const reloadKernel = useKernelReload({
		isKernel,
		path,
		flush,
		editorRef,
		fileRef,
		lastWrittenRef,
		diskTextRef,
		pendingRef,
		setFile,
		setLoadCount
	});

	// Reloads when the file may have changed on disk: an undo, a link written from another page, a pull, an agent's
	// write. Typing not written yet goes to disk first, or the save timer would write it over the reloaded text, and
	// the next keystroke would drop it again.
	React.useEffect(() => {
		if (isKernel) {
			reloadKernel();
			return;
		}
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
			diskTextRef.current = text;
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
	}, [workspace, path, flush, diskRevision, diskId, refusedCount, isKernel, reloadKernel]);

	// Write what's typed before switching pages or closing, and before a rename or delete moves the file
	React.useEffect(() => {
		const unregister = workspace.registerFlush(path, flush);
		return () => {
			unregister();
			void flush();
		};
	}, [workspace, path, flush]);

	// MARK: - UI

	// A change from outside Kioku keeps the page read-only until it is reviewed, and shows in place
	const isInPlace = canShowInPlace(review);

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

	// Floats over the top of the page, where the header's Add icon row is, so the page doesn't move when it comes
	const bar =
		review != null ? (
			<div className="sticky top-0 z-20 h-0">
				<div className="mx-auto w-full max-w-[804px] px-12 pt-1.5">
					<PageReviewBar review={review} />
				</div>
			</div>
		) : null;
	if (file == null) {
		return null;
	}
	// Rust changes the properties' lines in the file as it is, after the page's typing. The page shows the new
	// values at once and then takes the text Rust wrote, without reloading its editor.
	const changeProperties = (changes: ReturnType<typeof propertyChange>): void => {
		const before = fileRef.current ?? file;
		if (before.isUnreadable) {
			return;
		}
		const shown = Object.fromEntries(
			Object.entries({ ...before.properties, ...changes.set }).filter(
				([name]) => !changes.remove.includes(name)
			)
		);
		fileRef.current = { ...before, properties: shown };
		setFile(fileRef.current);
		void (async () => {
			try {
				const text = await workspace.setProperties(path, changes);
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
	};
	const setFrontmatter = (name: 'icon' | 'cover', value: string | null): void => {
		changeProperties(propertyChange(name, value));
		if (name === 'icon') {
			workspace.showIcon(path, value);
		}
	};
	const cover = frontmatterText(file.properties, 'cover');
	const isHeaderReadOnly = isOutside || isInPlace || file.isUnreadable;
	const isPickerShown =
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
			const text = await workspace.read(templatePath(database, name));
			const current = fileRef.current ?? file;
			const start = templateStart(current, text, new Date(), baseName(path));
			const page = pageText({ ...current, body: start.body });
			const next = parsePageFile(
				await workspace.withProperties(page, { set: start.set, remove: [] })
			);
			setFile(next);
			save(next);
			// The editor starts again from the template's text; the kernel's takes it in place
			const receive = editorRef.current?.receive;
			if (isKernel && receive != null) {
				await receive(next.body);
			} else {
				setLoadCount((n) => n + 1);
			}
		});
	};
	const editorProps = {
		initial: file.body,
		path,
		readOnly: isOutside,
		handleRef: editorRef,
		onChange: (body: string) => save({ ...(fileRef.current ?? file), body }),
		onOpenLink: (value: string) => void workspace.openLink(value),
		watchLinkIcon: (value: string, onIcon: (icon: TLinkIcon | null) => void) =>
			workspace.watchLinkIcon(value, (icon) => onIcon(linkIcon(workspace, value, icon))),
		mediaUrl: (media: string) => workspace.mediaUrl(media),
		lastEdit: async (body: string, from: number, to: number) => {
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
		},
		moveTo: async (target: string, markdown: string) => ({
			title: pageTitle(target),
			undo: await workspace.appendBlocks(target, markdown)
		})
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
						readOnly={isOutside || isInPlace}
						isUnreadable={file.isUnreadable}
						editSchema={editSchema}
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

				{isInPlace && review != null ? (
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
					// The editor stays while the changes show, so it keeps its state once they are kept or discarded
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
					{/* The kernel's editor stays mounted across reloads and takes new text as an outside change */}
					{isKernel ? (
						<KernelEditor
							key={path}
							{...editorProps}
							imageUrl={(src) => {
								const media = imagePath(path, src);
								return media == null ? src : workspace.mediaUrl(media);
							}}
							addImage={async (file) => {
								const bytes = new Uint8Array(await file.arrayBuffer());
								const added = await workspace.addImage(path, { name: file.name, bytes });
								return markdownPath(added);
							}}
							isTemplate={isTemplatePath(path)}
							DatabaseView={PageDatabaseView}
							LinkSearchPopup={LinkSearchPopup}
							PagePicker={PagePicker}
						/>
					) : (
						<MarkdownEditor key={`${path}:${loadCount}`} {...editorProps} />
					)}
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
	if (isKernelEditor()) {
		return (
			<KernelEditor
				initial={markdown}
				path={path}
				readOnly
				isPart
				before={before}
				markChanges={pageMarkDecorations}
				onChange={() => {}}
				onOpenLink={(value) => void workspace.openLink(value)}
				watchLinkIcon={(value, onIcon) =>
					workspace.watchLinkIcon(value, (icon) => onIcon(linkIcon(workspace, value, icon)))
				}
				mediaUrl={(file) => workspace.mediaUrl(file)}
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
	}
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

/**
 * Tells the person their typing took the place of lines an agent changed at the same time, so that edit isn't lost
 * without a word. See `commands::save_page`.
 */
function tellReplaced(workspace: WorkspaceCx, path: string): void {
	const change = workspace.versions.$changes.get().find((c) => c.path === path);
	const agents = [...new Set((change?.agents ?? []).map((edit) => edit.agent))];
	const who = agents.length > 0 ? agents.join(' and ') : 'Another edit';
	toasts.add({
		title: `Your typing replaced part of ${agents.length > 0 ? `${who}’s edit` : 'another edit'}`,
		description: `${who} changed the same lines of ${pageTitle(path)} while you typed. Your text is there now.`,
		type: 'warning'
	});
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
