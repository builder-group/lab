import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { Button, Input, Kbd } from '@/components';
import { cn, relativeTime } from '@/lib';
import { isSameReview, useWorkspace } from '../workspace';
import { AuthorAvatar } from './AuthorAvatar';
import { QuickActions } from './ChangeActions';
import { keepOrTell } from './keep-or-tell';
import { openReviewFrom } from './review-actions';
import type { TReviewGroup, TReviewItem } from './review-items';
import { FileLine } from './StatusLetter';
import { useReviewGroups } from './use-review-data';
import { VersionGraph } from './VersionGraph';

/**
 * The sidebar's changes in three separate sections, each with a header, a line saying what it holds and its own
 * surface: what waits for your review on a card, an agent's suggestions and outside changes; your own edits not in a
 * version yet as plain rows, with an optional name and Save version; and the version graph. With `path` it is that
 * page's history: its waiting changes and the versions that touched it, like VS Code's Timeline. The rows only
 * navigate; a file opens its review in the main area.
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
	const waiting = groups.filter((g) => g.kind !== 'yours');
	const yours = groups.find((g) => g.kind === 'yours')?.items ?? [];
	return (
		<div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-2 pt-1 pb-3">
			{waiting.length > 0 ? (
				<Section
					title="Waiting for your review"
					meaning="From agents or outside Kioku. Not applied until you keep them."
					className="bg-panel border-border-2 rounded-lg border-[0.5px] py-1.5"
				>
					<div className="flex flex-col gap-2">
						{waiting.map((group) => (
							<WaitingGroup
								key={group.kind === 'agent' ? group.set.id : group.kind}
								group={group}
							/>
						))}
					</div>
				</Section>
			) : null}
			{path == null || yours.length > 0 ? (
				<Section title="Not in a version yet" meaning="Your own edits, saved on disk.">
					{!yours.length ? (
						<p className="text-muted-foreground-2 px-2 text-xs leading-6">
							Everything is in a version
						</p>
					) : null}
					{yours.map((item) => (
						<FileRow key={item.path} item={item} />
					))}
					{path == null && yours.length > 0 ? <SaveBox /> : null}
				</Section>
			) : null}
			<Section
				title="Versions"
				meaning={path == null ? 'Saved points, newest first.' : 'Versions that changed this page.'}
			>
				<VersionGraph path={path} />
			</Section>
		</div>
	);
};

/** One of the sidebar's sections: its header, what it holds in a line, then its rows on its own surface */
const Section: React.FC<TSectionProps> = (props) => {
	const { title, meaning, className, children } = props;
	const id = React.useId();
	return (
		<section aria-labelledby={id} className="flex shrink-0 flex-col">
			<div className="px-2 pb-1">
				<h2 id={id} className="text-foreground text-xs leading-5 font-semibold">
					{title}
				</h2>
				<p className="text-muted-foreground-2 text-2xs leading-4">{meaning}</p>
			</div>
			<div className={cn('flex flex-col', className)}>{children}</div>
		</section>
	);
};

interface TSectionProps {
	title: string;
	meaning: string;
	className?: string;
	children: React.ReactNode;
}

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
		<div className="flex shrink-0 flex-col gap-1.5 pt-1.5">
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
				size="sm"
				className="w-full"
				disabled={!yours.length || isSaving}
				onClick={() => void save()}
			>
				Save version
				<Kbd>⌘S</Kbd>
			</Button>
		</div>
	);
};

/**
 * An agent's change set, with its avatar, name, time and title, or the files changed outside Kioku, then their
 * files. Several files have Keep all and Discard all on hover; one file is kept on its review or its page.
 */
const WaitingGroup: React.FC<{ group: Exclude<TReviewGroup, { kind: 'yours' }> }> = (props) => {
	const { group } = props;
	const workspace = useWorkspace();
	const { versions } = workspace;
	const paths = group.items.map((i) => i.path);
	const isAgent = group.kind === 'agent';
	const label = isAgent ? `Suggested by ${group.set.agent}` : 'Changed outside Kioku';
	const hasGroupActions = group.items.length > 1;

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
		<section aria-label={label} className="flex flex-col px-1">
			<div className="group/header flex min-h-6 items-center gap-1.5 px-2">
				<AuthorAvatar
					author={
						group.kind === 'agent'
							? { kind: 'agent', name: group.set.agent, session: group.set.session }
							: { kind: 'outside' }
					}
				/>
				<h3 className="text-foreground flex min-w-0 flex-1 items-baseline gap-1.5 text-xs font-medium">
					<span className="truncate">{group.kind === 'agent' ? group.set.agent : label}</span>
					{group.kind === 'agent' ? (
						<span className="text-muted-foreground-2 shrink-0 font-normal">
							{relativeTime(group.set.updated * 1000)}
						</span>
					) : null}
				</h3>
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
