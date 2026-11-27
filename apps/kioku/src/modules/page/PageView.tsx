import { useCompute, useFeatureState } from 'feature-react/state';
import { Bot } from 'lucide-react';
import React from 'react';
import { Button } from '@/components';
import { cn } from '@/lib';
import { PropertyList, useDatabaseSchema } from '../database';
import { ChangeDiff } from '../versions';
import {
	baseName,
	pageTitle,
	parentPath,
	parsePageFile,
	serializePageFile,
	useWorkspace,
	withProperty,
	type TPageFile
} from '../workspace';
import { MarkdownEditor } from './MarkdownEditor';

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
	const { schema } = useDatabaseSchema(parentPath(path));
	const [file, setFile] = React.useState<TPageFile | null>(null);
	const [loadCount, setLoadCount] = React.useState(0);
	// Which outside change the person chose to see as a page instead of as changes
	const [pageShownFor, setPageShownFor] = React.useState<string | null>(null);
	const isShowingPage = pageShownFor != null && pageShownFor === outsideId;
	const fileRef = React.useRef<TPageFile | null>(null);
	const lastWrittenRef = React.useRef<string | null>(null);
	const pendingRef = React.useRef<{ timer: number; text: string } | null>(null);

	// MARK: - Loading and saving

	const flush = React.useCallback(async () => {
		const pending = pendingRef.current;
		if (pending == null) {
			return;
		}
		window.clearTimeout(pending.timer);
		pendingRef.current = null;
		await workspace.write(path, pending.text);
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

	React.useEffect(() => {
		let isCurrent = true;
		void workspace
			.read(path)
			.catch(() => null)
			.then((text) => {
				if (!isCurrent) {
					return;
				}
				const parsed = text == null ? null : parsePageFile(text);
				lastWrittenRef.current = text;
				fileRef.current = parsed;
				setFile(parsed);
				setLoadCount((n) => n + 1);
			});
		return () => {
			isCurrent = false;
		};
	}, [workspace, path, diskRevision, outsideId]);

	// Write what's typed before switching pages or closing, and before a rename or delete moves the file
	React.useEffect(() => {
		const unregister = workspace.registerFlush(path, flush);
		return () => {
			unregister();
			void flush();
		};
	}, [workspace, path, flush]);

	// MARK: - UI

	if (file == null) {
		return null;
	}
	const isPending = outside != null;
	return (
		<div className="mx-auto w-full max-w-[720px] px-14 pt-16">
			<PageTitle path={path} />
			{schema != null ? (
				<PropertyList
					schema={schema}
					values={file.properties}
					readOnly={isPending}
					onChange={(name, value) => {
						const next = withProperty(fileRef.current ?? file, name, value);
						setFile(next);
						save(next);
					}}
				/>
			) : null}

			{isPending ? (
				<div className="bg-attention-tint mt-6 mb-4 flex items-center gap-3 rounded-lg px-3 py-2.5">
					<Bot className="text-attention size-4 shrink-0" />
					<div className="min-w-0 flex-1">
						<p className="text-fg text-sm font-medium">Changed outside Kioku</p>
						<p className="text-fg-2 text-xs">
							An agent or another app edited this page. Keep or undo the changes to continue
							editing.
						</p>
					</div>
					<Button size="xs" onClick={() => setPageShownFor(isShowingPage ? null : outsideId)}>
						{isShowingPage ? 'Show changes' : 'Show page'}
					</Button>
					<Button size="xs" onClick={() => void workspace.undo(path)}>
						Undo
					</Button>
					<Button
						size="xs"
						variant="secondary"
						onClick={() => void workspace.versions.keep([path])}
					>
						Keep
					</Button>
				</div>
			) : null}

			{isPending && !isShowingPage ? (
				<ChangeDiff root={workspace.root} change={outside} className="-mx-3 pb-40 text-[15px]" />
			) : (
				<div className={cn(schema == null && 'mt-4')}>
					<MarkdownEditor
						key={`${path}:${loadCount}`}
						initial={file.body}
						readOnly={isPending}
						onChange={(body) => save({ ...(fileRef.current ?? file), body })}
					/>
				</div>
			)}
		</div>
	);
};

interface TPageViewProps {
	path: string;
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

	const className =
		'w-full bg-transparent text-[34px] leading-tight font-bold tracking-[-0.03em] text-fg outline-none placeholder:text-fg-3';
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
