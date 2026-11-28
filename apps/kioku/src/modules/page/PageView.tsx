import { useCompute, useFeatureState } from 'feature-react/state';
import { Bot } from 'lucide-react';
import React from 'react';
import {
	Alert,
	AlertAction,
	AlertDescription,
	AlertTitle,
	Button,
	PAGE_TITLE,
	PageFrame
} from '@/components';
import type { TSuggestionOperation } from '@/environment';
import { cn } from '@/lib';
import { PropertyList, useDatabaseSchema } from '../database';
import { ChangeDiff, keepOrTell, SuggestionReview } from '../versions';
import {
	baseName,
	frontmatterText,
	openTargetOf,
	PageCover,
	PageHeader,
	pageTitle,
	parentPath,
	parsePageFile,
	serializePageFile,
	tellError,
	useWorkspace,
	withProperty,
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
	const { schema } = useDatabaseSchema(parentPath(path));
	const [file, setFile] = React.useState<TPageFile | null>(null);
	const [loadCount, setLoadCount] = React.useState(0);
	// Which outside change the person chose to see as a page instead of as changes
	const [pageShownFor, setPageShownFor] = React.useState<string | null>(null);
	const isShowingPage = pageShownFor != null && pageShownFor === (outsideId ?? suggestionKey);
	const fileRef = React.useRef<TPageFile | null>(null);
	const lastWrittenRef = React.useRef<string | null>(null);
	const pendingRef = React.useRef<{ timer: number; text: string } | null>(null);
	const editorRef = React.useRef<TMarkdownEditorHandle | null>(null);
	// Bumped when a write was refused, so the page shows what is on disk again
	const [refusedCount, setRefusedCount] = React.useState(0);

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

	const isPending = outside != null;
	// An agent's suggestion waits outside the file, so the page stays the person's to edit meanwhile
	const isSuggested = !isPending && suggestion != null;
	if (file == null && !(isSuggested && suggestion.file.operation === 'create')) {
		return null;
	}
	const suggestionBar = isSuggested ? (
		<Alert color="attention" className="mt-6 mb-4">
			<Bot />
			<AlertTitle>{SUGGESTION_VERBS[suggestion.file.operation](suggestion.set.agent)}</AlertTitle>
			<AlertDescription>{suggestion.file.reason}</AlertDescription>
			<AlertAction>
				{file != null && suggestion.file.operation !== 'rename' ? (
					<Button
						variant="ghost"
						size="xs"
						onClick={() => setPageShownFor(isShowingPage ? null : suggestionKey)}
					>
						{isShowingPage ? 'Show suggestion' : 'Show page'}
					</Button>
				) : null}
				<Button
					variant="ghost"
					size="xs"
					onClick={() => void workspace.versions.undoSuggestion(suggestion.set.id, [path])}
				>
					Undo
				</Button>
				<Button
					size="xs"
					variant="solid"
					onClick={() =>
						void keepOrTell(() => workspace.versions.keepSuggestion(suggestion.set.id, [path]), {
							versions: workspace.versions,
							set: suggestion.set.id
						})
					}
				>
					Keep
				</Button>
			</AlertAction>
		</Alert>
	) : null;
	if (file == null) {
		return (
			<PageFrame className="pb-0">
				<PageTitle path={path} />
				{suggestionBar}
				{isSuggested ? (
					<SuggestionReview set={suggestion.set} file={suggestion.file} className="-mx-3 pb-40" />
				) : null}
			</PageFrame>
		);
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
	const isHeaderReadOnly = isPending || file.isUnreadable;
	return (
		<>
			{cover != null ? (
				<PageCover path={path} cover={cover} readOnly={isHeaderReadOnly} onSet={setFrontmatter} />
			) : null}
			<PageFrame className={cn('pb-0', cover != null ? 'pt-0' : 'pt-4')}>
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
						readOnly={isPending}
						isUnreadable={file.isUnreadable}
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

				{isPending ? (
					<Alert color="attention" className="mt-6 mb-4">
						<Bot />
						<AlertTitle>Changed outside Kioku</AlertTitle>
						<AlertAction>
							<Button
								variant="ghost"
								size="xs"
								onClick={() => setPageShownFor(isShowingPage ? null : outsideId)}
							>
								{isShowingPage ? 'Show changes' : 'Show page'}
							</Button>
							<Button variant="ghost" size="xs" onClick={() => void workspace.undo(path)}>
								Undo
							</Button>
							<Button
								size="xs"
								variant="solid"
								onClick={() => void workspace.versions.keep(outside != null ? [outside] : [])}
							>
								Keep
							</Button>
						</AlertAction>
					</Alert>
				) : null}

				{suggestionBar}

				{isPending && !isShowingPage ? (
					<ChangeDiff root={workspace.root} change={outside} className="-mx-3 pb-40 text-[16px]" />
				) : isSuggested && !isShowingPage ? (
					<SuggestionReview set={suggestion.set} file={suggestion.file} className="-mx-3 pb-40" />
				) : (
					<div
						className={cn(schema == null && 'mt-4')}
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
							watchLinkIcon={(value, onIcon) => workspace.watchLinkIcon(value, onIcon)}
							mediaUrl={(file) => workspace.mediaUrl(file)}
						/>
					</div>
				)}
			</PageFrame>
		</>
	);
};

interface TPageViewProps {
	path: string;
}

/**
 * Opens a `[[link]]` that was ⌘-clicked or middle-clicked in a tab, before the editor opens it in this one. See
 * the wikilink inline block in modules/blocks/inline/wikilink.
 */
function openLinkInTab(workspace: WorkspaceCx, e: React.MouseEvent, target: TOpenTarget): void {
	const link = (e.target as HTMLElement).closest<HTMLElement>('a[data-type="wikilink"]');
	if (link == null) {
		return;
	}
	e.preventDefault();
	e.stopPropagation();
	void workspace.openLink(link.dataset['value'] ?? '', target);
}

const SUGGESTION_VERBS: Record<TSuggestionOperation, (agent: string) => string> = {
	edit: (agent) => `${agent} suggests changes`,
	create: (agent) => `${agent} suggests this page`,
	rename: (agent) => `${agent} suggests renaming`,
	delete: (agent) => `${agent} suggests deleting this page`
};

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
