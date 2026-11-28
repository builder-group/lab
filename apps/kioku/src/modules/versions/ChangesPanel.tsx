import { useFeatureState } from 'feature-react/state';
import { Bot, ChevronRight, FileInput, FileMinus, FilePen, FilePlus } from 'lucide-react';
import React from 'react';
import { Button, Kbd, Switch, Textarea } from '@/components';
import type { TChange, TChangeSet, TFileSuggestion } from '@/environment';
import { cn } from '@/lib';
import { DATABASE_FILE, pageTitle, parentPath, useWorkspace } from '../workspace';
import { ChangeDiff } from './ChangeDiff';
import { describeChanges } from './describe-changes';
import { keepOrTell, SuggestionReview } from './SuggestionReview';

/** Everything that changed since the last version: agent suggestions and outside changes to review, then your own edits */
export const ChangesPanel: React.FC = () => {
	const workspace = useWorkspace();
	const { versions } = workspace;
	const outside = useFeatureState(versions.$outside);
	const yours = useFeatureState(versions.$yours);
	const sets = useFeatureState(versions.$suggestions);
	const autoSave = useFeatureState(versions.$autoSave);
	const [message, setMessage] = React.useState('');
	const [isSaving, setIsSaving] = React.useState(false);

	const save = async (): Promise<void> => {
		setIsSaving(true);
		try {
			await versions.save(message);
			setMessage('');
		} finally {
			setIsSaving(false);
		}
	};

	const isEmpty = !outside.length && !yours.length && !sets.length;
	return (
		<div className="flex h-full flex-col">
			<div className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
				{isEmpty ? (
					<p className="text-muted-foreground-2 px-2 py-10 text-center text-sm">
						Everything is saved
					</p>
				) : null}

				{sets.map((set) => (
					<ChangeSetSection key={set.id} set={set} />
				))}

				{outside.length > 0 ? (
					<section className="mb-3">
						<SectionHeader
							title="Needs your review"
							isAttention
							action={
								outside.length > 1 ? (
									<Button variant="ghost" size="xs" onClick={() => void versions.keep(outside)}>
										Keep all
									</Button>
								) : null
							}
						/>
						{outside.map((change) => (
							<ChangeRow key={change.path} change={change} isOutside />
						))}
					</section>
				) : null}

				{yours.length > 0 ? (
					<section>
						<SectionHeader title="Your edits" />
						{yours.map((change) => (
							<ChangeRow key={change.path} change={change} />
						))}
					</section>
				) : null}
			</div>

			<div className="border-border-1 flex flex-col gap-2 border-t-[0.5px] p-3">
				<Textarea
					value={message}
					onChange={(e) => setMessage(e.target.value)}
					placeholder={yours.length > 0 ? describeChanges(yours) : 'Describe this version'}
					aria-label="Version message"
					disabled={!yours.length}
					className="min-h-[52px] leading-snug"
				/>
				<Button
					variant="solid"
					intent="accent"
					size="base"
					className="w-full"
					disabled={!yours.length || isSaving}
					onClick={() => void save()}
				>
					Save version
					<Kbd variant="onFill">⌘S</Kbd>
				</Button>
				<label className="text-muted-foreground-1 mt-1 flex items-center justify-between gap-2 text-xs">
					Save a version after 2 minutes without edits
					<Switch checked={autoSave} onCheckedChange={(checked) => versions.setAutoSave(checked)} />
				</label>
			</div>
		</div>
	);
};

const SectionHeader: React.FC<TSectionHeaderProps> = (props) => {
	const { title, isAttention = false, action } = props;
	return (
		<div className="flex h-8 items-center gap-2 px-2 pt-1">
			<h3
				className={cn(
					'flex flex-1 items-center gap-1.5 text-xs font-medium',
					isAttention ? 'text-attention' : 'text-muted-foreground-2'
				)}
			>
				{isAttention ? <span className="bg-attention size-1.5 rounded-full" /> : null}
				{title}
			</h3>
			{action}
		</div>
	);
};

interface TSectionHeaderProps {
	title: string;
	isAttention?: boolean;
	action?: React.ReactNode;
}

export const ChangeRow: React.FC<TChangeRowProps> = (props) => {
	const { change, isOutside = false } = props;
	const workspace = useWorkspace();
	const [isOpen, setIsOpen] = React.useState(isOutside);
	const Icon =
		change.state === 'added' ? FilePlus : change.state === 'deleted' ? FileMinus : FilePen;
	const canOpen = change.state !== 'deleted' && change.path.endsWith('.md');

	return (
		<div>
			<div className="group hover:bg-secondary flex h-7 items-center gap-1.5 rounded-md pr-0.5 pl-1.5 transition-colors duration-100">
				<button
					type="button"
					className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
					onClick={() => setIsOpen(!isOpen)}
				>
					<ChevronRight
						className={cn(
							'text-muted-foreground-3 size-3 shrink-0 transition-transform duration-150',
							isOpen && 'rotate-90'
						)}
					/>
					<Icon className="text-icon-muted size-3.5 shrink-0" />
					<FileLabel path={change.path} />
				</button>
				{canOpen ? (
					<Button
						variant="ghost"
						size="xs"
						className="hidden group-hover:inline-flex"
						onClick={() => workspace.open(change.path)}
					>
						Open
					</Button>
				) : null}
				{!isOutside ? (
					<Button
						variant="ghost"
						size="xs"
						className="hidden group-hover:inline-flex"
						onClick={() => void workspace.revert(change.path)}
					>
						Revert
					</Button>
				) : null}
				{isOutside ? (
					<>
						<Button variant="ghost" size="xs" onClick={() => void workspace.undo(change.path)}>
							Undo
						</Button>
						<Button
							size="xs"
							variant="solid"
							onClick={() => void workspace.versions.keep([change])}
						>
							Keep
						</Button>
					</>
				) : null}
			</div>
			{isOpen ? (
				<div className="bg-card shadow-card mx-1 mt-0.5 mb-2 overflow-hidden rounded-(--radius-card) border-[0.5px] border-(--card-hairline) py-1.5">
					<ChangeDiff root={workspace.root} change={change} />
				</div>
			) : null}
		</div>
	);
};

interface TChangeRowProps {
	change: TChange;
	isOutside?: boolean;
}

/** One agent session's suggestions, kept or undone together or file by file */
const ChangeSetSection: React.FC<{ set: TChangeSet }> = (props) => {
	const { set } = props;
	const { versions } = useWorkspace();
	const pending = set.files.filter((f) => f.status === 'pending');
	const paths = pending.map((f) => f.path);
	return (
		<section className="mb-3" aria-label={`Suggested by ${set.agent}`}>
			<div className="flex items-start gap-2 px-2 pt-2 pb-1">
				<Bot className="text-attention mt-px size-3.5 shrink-0" />
				<div className="min-w-0 flex-1">
					<h3 className="text-attention text-xs font-medium">{set.agent}</h3>
					<p className="text-muted-foreground-1 line-clamp-2 text-xs">{set.title}</p>
				</div>
				{pending.length > 1 ? (
					<div className="flex shrink-0 gap-1">
						<Button
							variant="ghost"
							size="xs"
							onClick={() => void versions.undoSuggestion(set.id, paths)}
						>
							Undo all
						</Button>
						<Button
							size="xs"
							variant="solid"
							onClick={() =>
								void keepOrTell(() => versions.keepSuggestion(set.id, paths), {
									versions,
									set: set.id
								})
							}
						>
							Keep all
						</Button>
					</div>
				) : null}
			</div>
			{pending.map((file) => (
				<SuggestionRow key={file.path} set={set} file={file} />
			))}
		</section>
	);
};

const SuggestionRow: React.FC<{ set: TChangeSet; file: TFileSuggestion }> = (props) => {
	const { set, file } = props;
	const workspace = useWorkspace();
	const [isOpen, setIsOpen] = React.useState(true);
	const Icon = SUGGESTION_ICONS[file.operation];
	const canOpen = file.operation !== 'delete' && file.path.endsWith('.md');
	return (
		<div role="group" aria-label={pageTitle(file.path)}>
			<div className="group hover:bg-secondary flex h-7 items-center gap-1.5 rounded-md pr-0.5 pl-1.5 transition-colors duration-100">
				<button
					type="button"
					className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
					onClick={() => setIsOpen(!isOpen)}
				>
					<ChevronRight
						className={cn(
							'text-muted-foreground-3 size-3 shrink-0 transition-transform duration-150',
							isOpen && 'rotate-90'
						)}
					/>
					<Icon className="text-icon-muted size-3.5 shrink-0" />
					<FileLabel path={file.path} />
				</button>
				{canOpen ? (
					<Button
						variant="ghost"
						size="xs"
						className="hidden group-hover:inline-flex"
						onClick={() => workspace.open(file.path)}
					>
						Open
					</Button>
				) : null}
				<Button
					variant="ghost"
					size="xs"
					onClick={() => void workspace.versions.undoSuggestion(set.id, [file.path])}
				>
					Undo
				</Button>
				<Button
					size="xs"
					variant="solid"
					onClick={() =>
						void keepOrTell(() => workspace.versions.keepSuggestion(set.id, [file.path]), {
							versions: workspace.versions,
							set: set.id
						})
					}
				>
					Keep
				</Button>
			</div>
			{/* The set's title is usually its first reason, so it isn't said twice */}
			{file.reason !== set.title ? (
				<p className="text-muted-foreground-1 mb-1 pl-[42px] text-xs leading-snug">{file.reason}</p>
			) : null}
			{isOpen ? (
				<div className="bg-card shadow-card mx-1 mt-0.5 mb-2 overflow-hidden rounded-(--radius-card) border-[0.5px] border-(--card-hairline) py-1.5">
					<SuggestionReview
						set={set}
						file={file}
						hasPartActions={false}
						isCompact
						className="text-[13px]"
					/>
				</div>
			) : null}
		</div>
	);
};

const SUGGESTION_ICONS: Record<TFileSuggestion['operation'], React.FC<{ className?: string }>> = {
	edit: FilePen,
	create: FilePlus,
	rename: FileInput,
	delete: FileMinus
};

/**
 * A changed file by the name people know it by: a page by its title with the folder it's in, and a database's
 * `database.yaml` by the database's name, so a deep imported path doesn't crowd out what changed
 */
const FileLabel: React.FC<{ path: string }> = (props) => {
	const { path } = props;
	const isSchema = path.endsWith(`/${DATABASE_FILE}`);
	const title = isSchema ? pageTitle(parentPath(path)) : pageTitle(path);
	const detail = isSchema ? 'columns and views' : (parentPath(path).split('/').pop() ?? '');
	return (
		<>
			<span className="text-foreground max-w-[75%] shrink-0 truncate text-sm" title={path}>
				{title}
			</span>
			{detail !== '' ? (
				<span className="text-muted-foreground-2 min-w-0 truncate text-xs">{detail}</span>
			) : null}
		</>
	);
};
