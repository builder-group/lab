import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { Button, Input, Kbd } from '@/components';
import { relativeTime } from '@/lib';
import { isSameReview, useWorkspace } from '../workspace';
import { AuthorAvatar } from './AuthorAvatar';
import type { TAuthor } from './authors';
import { QuickActions } from './ChangeActions';
import { keepOrTell } from './keep-or-tell';
import { openReviewFrom } from './review-actions';
import type { TReviewGroup, TReviewItem } from './review-items';
import { FileLine } from './StatusLetter';
import { useReviewGroups } from './use-review-data';
import { VersionGraph } from './VersionGraph';

/**
 * The sidebar's changes and history, like VS Code's source control: what isn't in a version yet on top, each agent's
 * change set, files changed outside Kioku and your own edits, with an optional name and Save version while you have
 * edits to save; the version graph below. With `path` it is that page's: its waiting changes and the versions that
 * touched it, like VS Code's Timeline. The list only navigates; a file opens its review in the main area.
 */
export const ChangesView: React.FC<{ path: string | null }> = (props) => {
	const { path } = props;
	const all = useReviewGroups();
	const groups = React.useMemo(
		() =>
			path == null
				? all
				: all.flatMap((group) => {
						const items = group.items.filter((i) => i.path === path);
						return items.length > 0 ? [{ ...group, items }] : [];
					}),
		[all, path]
	);
	const hasYours = path == null && groups.some((g) => g.kind === 'yours');
	return (
		<div className="flex min-h-0 flex-1 flex-col">
			{path == null && groups.length > 0 ? <PendingHeader hasYours={hasYours} /> : null}
			{hasYours ? <SaveBox /> : null}
			<div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-2 pt-1 pb-3">
				{path == null && !groups.length ? (
					<p className="text-muted-foreground-2 px-2 py-0.5 text-xs">Nothing to review or save</p>
				) : null}
				{groups.map((group) => (
					<GroupSection key={group.kind === 'agent' ? group.set.id : group.kind} group={group} />
				))}
				<VersionGraph path={path} />
			</div>
		</div>
	);
};

/** What isn't in a version yet, and when your edits become one. Nothing counts down. */
const PendingHeader: React.FC<{ hasYours: boolean }> = (props) => {
	const { hasYours } = props;
	const { versions } = useWorkspace();
	const settings = useFeatureState(versions.$settings);
	return (
		<div className="flex shrink-0 flex-col px-4 pb-1.5">
			{/* Like the version graph's heading below */}
			<h2 className="text-muted-foreground-2 flex h-6 items-center text-xs font-medium">
				Not in a version yet
			</h2>
			{hasYours ? (
				<p className="text-muted-foreground-2 text-2xs -mt-0.5 leading-4">
					{settings.isAutomatic
						? `Becomes a version after ${settings.idleMinutes} min idle or when you close Kioku`
						: 'Becomes a version when you save one'}
				</p>
			) : null}
		</div>
	);
};

/** VS Code's commit box: an optional name and Save version, which ⌘S also does with the name typed here */
const SaveBox: React.FC = () => {
	const { versions } = useWorkspace();
	const yours = useFeatureState(versions.$yours);
	const name = useFeatureState(versions.$draftName);
	const message = useFeatureState(versions.$message);
	const [isSaving, setIsSaving] = React.useState(false);

	const save = async (): Promise<void> => {
		setIsSaving(true);
		try {
			await versions.save();
		} finally {
			setIsSaving(false);
		}
	};

	return (
		<div className="flex shrink-0 flex-col gap-1.5 px-2 pb-2">
			<Input
				size="sm"
				value={name}
				onChange={(e) => versions.$draftName.set(e.target.value)}
				onKeyDown={(e) => {
					if (e.key === 'Enter' && !e.nativeEvent.isComposing && yours.length > 0) {
						e.preventDefault();
						void save();
					}
				}}
				placeholder={message ?? 'Name this version'}
				aria-label="Version name"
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

/**
 * A group's header with its author, then its files. A change set or outside changes with several files have Keep
 * all and Discard all on hover; one file is kept on its review or its page.
 */
const GroupSection: React.FC<{ group: TReviewGroup }> = (props) => {
	const { group } = props;
	const workspace = useWorkspace();
	const { versions } = workspace;
	const paths = group.items.map((i) => i.path);
	const header = groupHeader(group, workspace.info.user);
	const hasGroupActions = group.kind !== 'yours' && group.items.length > 1;

	const keepAll = (): void => {
		if (group.kind === 'agent') {
			void keepOrTell(() => versions.keepSuggestion(group.set.id, paths), {
				versions,
				set: group.set.id
			});
		} else {
			void versions.keep(versions.$outside.get().filter((c) => paths.includes(c.path)));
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
		<section aria-label={header.label} className="flex flex-col">
			<div className="group/header flex min-h-6 items-center gap-1.5 px-2">
				<AuthorAvatar author={header.author} />
				<h3 className="text-foreground flex min-w-0 flex-1 items-baseline gap-1.5 text-xs font-medium">
					<span className="truncate">{header.name}</span>
					{header.detail != null ? (
						<span className="text-muted-foreground-2 shrink-0 font-normal">{header.detail}</span>
					) : null}
				</h3>
				<span
					className={
						hasGroupActions
							? 'text-muted-foreground-2 text-2xs tabular-nums group-hover/header:hidden group-has-focus-visible/header:hidden'
							: 'text-muted-foreground-2 text-2xs tabular-nums'
					}
				>
					{group.items.length}
				</span>
				{hasGroupActions ? (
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
			{group.kind === 'agent' ? (
				<p
					title={group.set.title}
					className="text-muted-foreground-1 truncate pr-2 pb-0.5 pl-[30px] text-xs leading-5"
				>
					{group.set.title}
				</p>
			) : null}
			{group.items.map((item) => (
				<FileRow key={item.path} item={item} />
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
				detail: null,
				author: { kind: 'you', name: user }
			};
	}
}

/** A changed file, opening its review: the current tab, or a new one when that tab's page has unsaved edits */
const FileRow: React.FC<{ item: TReviewItem }> = (props) => {
	const { item } = props;
	const workspace = useWorkspace();
	const openReview = useFeatureState(workspace.$openReview);
	return (
		<FileLine
			path={item.path}
			status={item.status}
			isActive={isSameReview(openReview, item.target)}
			onClick={(e) => openReviewFrom(workspace, item.target, e)}
		/>
	);
};
