import { useFeatureState } from 'feature-react/state';
import { RotateCcw } from 'lucide-react';
import React from 'react';
import { Button, IconButton, Kbd, Textarea } from '@/components';
import { cn, relativeTime } from '@/lib';
import { describeChanges } from '../versions/describe-changes';
import {
	DATABASE_FILE,
	isSameReview,
	openTargetOf,
	PageIcon,
	pageTitle,
	parentPath,
	useWorkspace,
	type WorkspaceCx
} from '../workspace';
import { AuthorAvatar } from './AuthorAvatar';
import type { TAuthor } from './authors';
import { QuickActions } from './ChangeActions';
import { keepOrTell } from './keep-or-tell';
import { keepOutside, reviewKeyOf } from './review-actions';
import type { TReviewGroup, TReviewItem } from './review-items';
import { ChangeStats } from './ReviewFrame';
import { useLineCounts, useReviewGroups } from './use-review-data';

/**
 * The sidebar's Changes, like VS Code's source control: each agent's change set, files changed outside Kioku and
 * your own edits, with a version message and Save version on top while you have edits to save. A file opens its
 * diff in the main area.
 */
export const ChangesView: React.FC = () => {
	const groups = useReviewGroups();
	const hasYours = groups.some((g) => g.kind === 'yours');
	return (
		<div className="flex min-h-0 flex-1 flex-col">
			{hasYours ? <SaveBox /> : null}
			<div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-2 pt-1 pb-3">
				{!groups.length ? (
					<p className="text-muted-foreground-2 px-2 py-1 text-sm">Nothing of yours to save</p>
				) : null}
				{groups.map((group) => (
					<GroupSection key={group.kind === 'agent' ? group.set.id : group.kind} group={group} />
				))}
			</div>
		</div>
	);
};

/** VS Code's commit box: a message and Save version for your edits */
const SaveBox: React.FC = () => {
	const { versions } = useWorkspace();
	const yours = useFeatureState(versions.$yours);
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

	return (
		<div className="flex shrink-0 flex-col gap-1.5 px-2 pt-1 pb-3">
			<Textarea
				value={message}
				onChange={(e) => setMessage(e.target.value)}
				onKeyDown={(e) => {
					// ⌘↩ saves from the message, like VS Code's commit
					if (e.key === 'Enter' && e.metaKey && yours.length > 0) {
						e.preventDefault();
						void save();
					}
				}}
				placeholder={describeChanges(yours)}
				aria-label="Version message"
				className="min-h-[44px] text-sm leading-snug"
			/>
			<Button
				variant="solid"
				intent="accent"
				size="sm"
				className="w-full"
				disabled={!yours.length || isSaving}
				onClick={() => void save()}
			>
				Save version
				<Kbd variant="onFill">⌘S</Kbd>
			</Button>
		</div>
	);
};

/** A group's header with its author, then its files */
const GroupSection: React.FC<{ group: TReviewGroup }> = (props) => {
	const { group } = props;
	const workspace = useWorkspace();
	const { versions } = workspace;
	const paths = group.items.map((i) => i.path);
	const header = groupHeader(group, workspace.info.user);

	const keepAll = (): void => {
		if (group.kind === 'agent') {
			void keepOrTell(() => versions.keepSuggestion(group.set.id, paths), {
				versions,
				set: group.set.id
			});
		} else {
			void versions.keep(versions.$outside.get());
		}
	};
	const discardAll = async (): Promise<void> => {
		if (group.kind === 'agent') {
			await versions.undoSuggestion(group.set.id, paths);
			return;
		}
		for (const path of paths) {
			await workspace.undo(path);
		}
	};

	return (
		<section aria-label={header.label} className="flex flex-col gap-px">
			<div className="group/header flex min-h-8 items-start gap-2 px-2 pt-1.5 pb-1">
				<AuthorAvatar author={header.author} className="mt-0.5" />
				<div className="min-w-0 flex-1">
					<h3 className="text-foreground flex items-baseline gap-1.5 text-sm font-medium">
						<span className="truncate">{header.name}</span>
						{header.detail != null ? (
							<span className="text-muted-foreground-2 shrink-0 text-xs font-normal">
								{header.detail}
							</span>
						) : null}
					</h3>
					{group.kind === 'agent' ? (
						<p className="text-muted-foreground-1 line-clamp-2 text-xs leading-snug">
							{group.set.title}
						</p>
					) : null}
				</div>
				<span
					className={cn(
						'text-muted-foreground-2 pt-0.5 text-xs whitespace-nowrap tabular-nums',
						group.kind !== 'yours' &&
							'group-hover/header:hidden group-has-focus-visible/header:hidden'
					)}
				>
					{group.items.length === 1 ? '1 file' : `${group.items.length} files`}
				</span>
				{group.kind !== 'yours' ? (
					<div className="hidden shrink-0 gap-0.5 group-hover/header:flex group-has-focus-visible/header:flex">
						<QuickActions
							keepLabel="Keep all"
							discardLabel="Discard all"
							onKeep={keepAll}
							onDiscard={() => void discardAll()}
						/>
					</div>
				) : null}
			</div>
			{group.items.map((item) => (
				<FileRow key={item.path} item={item} group={group} />
			))}
		</section>
	);
};

function groupHeader(
	group: TReviewGroup,
	user: string
): { label: string; name: string; detail: string | null; author: TAuthor } {
	switch (group.kind) {
		case 'agent':
			return {
				label: `Suggested by ${group.set.agent}`,
				name: group.set.agent,
				detail: relativeTime(group.set.updated * 1000),
				author: { kind: 'agent', name: group.set.agent, session: group.set.session }
			};
		case 'outside':
			return {
				label: 'Changed outside Kioku',
				name: 'Changed outside Kioku',
				detail: null,
				author: { kind: 'outside' }
			};
		case 'yours':
			return {
				label: 'Your edits',
				name: 'Your edits',
				detail: 'not in a version',
				author: { kind: 'you', name: user }
			};
	}
}

/**
 * A changed file: its icon, title and folder, and its counts; on hover, VS Code's quick actions, or Revert for
 * your own edit. ⌘↵ and ⌘⌫ keep or discard the focused file. A click opens its review in the current tab, or in a
 * new one when the current tab's page has edits of yours not in a version.
 */
const FileRow: React.FC<{ item: TReviewItem; group: TReviewGroup }> = (props) => {
	const { item, group } = props;
	const workspace = useWorkspace();
	const { versions } = workspace;
	const openReview = useFeatureState(workspace.$openReview);
	const counts = useLineCounts(item.before, item.after, item.revision);
	const isActive = isSameReview(openReview, item.target);
	const isSchema = item.path.endsWith(`/${DATABASE_FILE}`) || item.path === DATABASE_FILE;
	const title = isSchema ? pageTitle(parentPath(item.path)) : pageTitle(item.path);
	const folder = isSchema ? 'columns and views' : (parentPath(item.path).split('/').pop() ?? '');

	const open = (e: React.MouseEvent): void => {
		const target = e.metaKey
			? openTargetOf(e)
			: hasUnsavedWork(workspace)
				? 'new-tab'
				: 'current-tab';
		workspace.openReview(item.target, target);
	};

	const keep = (): void => {
		if (group.kind === 'agent') {
			void keepOrTell(() => versions.keepSuggestion(group.set.id, [item.path]), {
				versions,
				set: group.set.id
			});
		} else {
			void keepOutside(workspace, item.path);
		}
	};
	const discard = (): void => {
		if (group.kind === 'agent') {
			void versions.undoSuggestion(group.set.id, [item.path]);
		} else {
			void workspace.undo(item.path);
		}
	};

	return (
		<div
			role="group"
			aria-label={title}
			data-active={isActive ? '' : undefined}
			className="group/row hover:bg-secondary data-active:bg-secondary flex h-7 min-w-0 shrink-0 items-center gap-1 rounded pr-0.5 transition-colors duration-100"
		>
			<button
				type="button"
				onClick={open}
				onKeyDown={(e) => {
					const action = group.kind === 'yours' ? null : reviewKeyOf(e);
					if (action != null) {
						e.preventDefault();
						(action === 'keep' ? keep : discard)();
					}
				}}
				title={item.path}
				className="focus-visible:outline-ring-inset flex h-full min-w-0 flex-1 items-center gap-1.5 rounded pl-2 text-left text-sm outline-none"
			>
				<PageIcon path={item.path} className="size-(--icon-sm) text-[13px]" />
				<span
					className={cn(
						'max-w-[70%] shrink-0 truncate',
						item.status === 'deleted' ? 'text-muted-foreground-1 line-through' : 'text-foreground'
					)}
				>
					{title}
				</span>
				{folder !== '' ? (
					<span className="text-muted-foreground-2 min-w-0 truncate text-xs">{folder}</span>
				) : null}
			</button>
			<span className="pr-1.5 group-hover/row:hidden group-has-focus-visible/row:hidden">
				<ChangeStats counts={counts} status={item.status} />
			</span>
			<div className="hidden shrink-0 items-center gap-0.5 group-hover/row:flex group-has-focus-visible/row:flex">
				{group.kind === 'yours' ? (
					<IconButton
						label="Revert to the last version"
						size="2xs"
						onClick={() => void workspace.revert(item.path)}
					>
						<RotateCcw />
					</IconButton>
				) : (
					<QuickActions keepLabel="Keep" discardLabel="Discard" onKeep={keep} onDiscard={discard} />
				)}
			</div>
		</div>
	);
};

/** Whether the current tab shows a page with edits of yours not in a version yet */
function hasUnsavedWork(workspace: WorkspaceCx): boolean {
	const current = workspace.tabs.$current.get().path;
	return current != null && workspace.versions.$yours.get().some((c) => c.path === current);
}
