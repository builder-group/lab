import { useFeatureState } from 'feature-react/state';
import React from 'react';
import {
	Button,
	EmptyState,
	IconButton,
	MenuItem,
	RotateCcwIcon,
	tellError,
	toasts,
	Undo2Icon
} from '@/components';
import type { Version, VersionFile } from '@/environment';
import { relativeTime } from '@/lib';
import { isSameReview, pageTitle, useWorkspace, type TReviewTarget } from '../workspace';
import {
	authorWords,
	changeVerb,
	versionActivity,
	versionAuthors,
	versionByline,
	type TAuthor
} from './authors';
import { KeepDiscard } from './ChangeActions';
import { ConflictReview } from './ConflictReview';
import { FileChange } from './FileChange';
import { FileLine, VersionFileList } from './FileLine';
import { versionWhen } from './history-days';
import { changeCount, partIds, partsText, type TPart } from './parts';
import { discardChange, isText, keepOutside, useReviewKeys } from './review-actions';
import { findItem, type TReviewItem } from './review-items';
import {
	AuthorDetails,
	isFullWidthText,
	ReviewFrame,
	type TActivity,
	type TAuthorLine
} from './ReviewFrame';
import { ShowChanges, type TCompareWith } from './ShowChanges';
import {
	useChangeParts,
	useReviewItems,
	useSplitTexts,
	useTexts,
	useVersion
} from './use-review-data';
import { useReviewSettings, type TReviewSettings } from './use-review-settings';
import { useText } from './use-text';

/**
 * A change or a version in the review tab: the page with what changed marked, in a frame like the page's. A change
 * this tab showed that is saved in a version or discarded elsewhere closes the tab, rather than leaving it empty.
 */
export const ReviewView: React.FC<{ target: TReviewTarget }> = (props) => {
	const { target } = props;
	const workspace = useWorkspace();
	const settings = useReviewSettings();
	const items = useReviewItems();
	const item =
		target.kind === 'version' || target.kind === 'conflict' ? null : findItem(items, target);
	const [wasShown, setWasShown] = React.useState(false);
	if (item != null && !wasShown) {
		setWasShown(true);
	}
	const isGone = item == null && wasShown;
	React.useEffect(() => {
		// Only while this review is the tab shown, so a discard that closed it already closes nothing else
		if (isGone && isSameReview(workspace.$openReview.get(), target)) {
			workspace.clearReview();
		}
	}, [isGone, target, workspace]);
	if (target.kind === 'version') {
		return <VersionReview target={target} settings={settings} />;
	}
	if (target.kind === 'conflict') {
		return <ConflictReview target={target} settings={settings} />;
	}
	if (item == null) {
		return (
			<ReviewFrame target={target} authors={[]} details={null} settings={settings}>
				<NothingChanged path={target.path} />
			</ReviewFrame>
		);
	}
	return <ChangeReview item={item} settings={settings} />;
};

/**
 * A file's change not in a version yet: Discard for the whole file, and with more than one change, Discard on each.
 * A change made outside Kioku is kept or discarded as a whole.
 */
const ChangeReview: React.FC<TChangeReviewProps> = (props) => {
	const { item, settings } = props;
	const workspace = useWorkspace();
	const change = useChangeParts(isText(item.path) ? item.path : null, item.revision);
	const parts = change?.parts ?? NO_PARTS;
	const before = item.before == null ? null : partsText(parts, 'before');
	const after = item.after == null ? null : partsText(parts, 'after');
	const canDiscardParts =
		!item.isOutside && item.status === 'modified' && isText(item.path) && changeCount(parts) > 1;

	const discard = (): void => {
		void discardChange(workspace, item).then((isDiscarded) => {
			if (isDiscarded) {
				workspace.clearReview();
			}
		});
	};
	// Rust discards the parts only while the file is still the one they were split from
	const discardParts = (changes: number[]): void => {
		if (change?.seen == null) {
			return;
		}
		const ids = partIds(parts, changes);
		void workspace.discardParts(item.path, change.seen, ids).catch((error: unknown) => {
			tellError("Couldn't discard the change", error);
		});
	};
	const keep = (): void => {
		void keepOutside(workspace, item.path).then((isKept) => {
			if (isKept) {
				workspace.clearReview();
			}
		});
	};
	useReviewKeys(item.isOutside ? keep : null, (changes) => {
		if (changes != null && canDiscardParts) {
			discardParts(changes);
		} else {
			discard();
		}
	});

	return (
		<ReviewFrame
			target={item.target}
			authors={item.authors}
			activity={changeActivity(item)}
			details={<AuthorDetails lines={changeLines(item)} />}
			settings={settings}
			isFullWidth={isFullWidthText(after ?? before)}
			action={
				item.isOutside ? (
					<KeepDiscard onKeep={keep} onDiscard={discard} />
				) : (
					<IconButton label="Discard changes" shortcut="⌘⌫" onClick={discard}>
						<Undo2Icon />
					</IconButton>
				)
			}
		>
			{change !== undefined ? (
				<FileChange
					path={item.path}
					from={item.from}
					before={before}
					after={after}
					parts={parts}
					settings={settings}
					changeLabel={item.isOutside ? 'Outside change' : 'Change'}
					renderActions={
						canDiscardParts
							? (changes) => (
									<Button variant="ghost" size="xs" onClick={() => discardParts(changes)}>
										<Undo2Icon />
										Discard
									</Button>
								)
							: undefined
					}
				/>
			) : null}
		</ReviewFrame>
	);
};

interface TChangeReviewProps {
	item: TReviewItem;
	settings: TReviewSettings;
}

const NO_PARTS: TPart[] = [];

/**
 * "You edited LifeOS · Not in a version yet", "Claude Code edited LifeOS · 5 min ago" or "Something outside Kioku
 * edited LifeOS"
 */
function changeActivity(item: TReviewItem): TActivity {
	const lead = item.authors[0];
	const agentTime = item.agents[0]?.time ?? 0;
	return {
		who: lead == null ? 'You' : authorWords(lead),
		did: changeVerb(item.status),
		page: item.path,
		when: item.isOutside
			? null
			: agentTime > 0 && lead?.kind === 'agent'
				? relativeTime(agentTime * 1000)
				: 'Not in a version yet'
	};
}

/** Who changed a file, for the authors' hover: each agent with its reasons, then you, or the outside change */
function changeLines(item: TReviewItem): TAuthorLine[] {
	if (item.isOutside) {
		return [{ who: 'Changed outside Kioku', notes: [] }];
	}
	const agents = item.agents.map((edit) => ({
		who: edit.agent,
		when: edit.time > 0 ? relativeTime(edit.time * 1000) : null,
		notes: edit.reasons
	}));
	const hasYou = item.authors.some((a) => a.kind === 'you');
	return hasYou ? [...agents, { who: 'You', notes: [] }] : agents;
}

/** A review whose change was discarded, kept or saved since */
const NothingChanged: React.FC<{ path: string | null }> = (props) => {
	const { path } = props;
	const workspace = useWorkspace();
	const canOpen = path != null && workspace.exists(path) && path.endsWith('.md');
	return (
		<EmptyState variant="boxed" title="No changes" className="mx-auto mt-12 w-full max-w-md">
			{canOpen ? (
				<Button variant="solid" onClick={() => workspace.open(path)}>
					Open page
				</Button>
			) : null}
		</EmptyState>
	);
};

// MARK: - Versions

/** A saved version: one page's change in it, or the files it changed, each opening its own */
const VersionReview: React.FC<TVersionReviewProps> = (props) => {
	const { target, settings } = props;
	const workspace = useWorkspace();
	const version = useVersion(target.id, target.path);
	const authors = version == null ? [] : versionAuthors(version, workspace.info.user);
	const file = target.path == null ? null : (version?.files[0] ?? null);
	if (version != null && file != null) {
		return <PageVersion target={target} version={version} file={file} settings={settings} />;
	}
	return (
		<ReviewFrame
			target={target}
			authors={authors}
			activity={
				version == null
					? undefined
					: {
							who: versionActivity(version, workspace.info.user).who,
							did: 'saved a version',
							when: versionWhen(version.time)
						}
			}
			details={
				version == null ? null : (
					<AuthorDetails lines={versionLines(version, workspace.info.user)} />
				)
			}
			settings={settings}
			hasModes={false}
		>
			{version === undefined ? null : version == null ? (
				<EmptyState variant="panel" title="Not in the history any more" />
			) : (
				<div className="flex flex-col pt-8">
					<h1 className="text-foreground mb-4 text-[28px] leading-[1.25] font-bold tracking-[-0.01em]">
						{version.message}
					</h1>
					<VersionFileList
						files={version.files}
						total={version.fileCount}
						renderFile={(f) => (
							<FileLine
								key={f.path}
								path={f.path}
								status={f.from != null ? 'renamed' : f.state}
								isActive={false}
								onClick={() =>
									workspace.openReview({ ...target, path: f.path, message: version.message })
								}
							/>
						)}
					/>
				</div>
			)}
		</ReviewFrame>
	);
};

interface TVersionReviewProps {
	target: Extract<TReviewTarget, { kind: 'version' }>;
	settings: TReviewSettings;
}

/** Who made a version, when, and its message, for the authors' hover */
function versionLines(version: Version, user: string): TAuthorLine[] {
	const when = new Date(version.time * 1000).toLocaleString('en-GB', {
		dateStyle: 'medium',
		timeStyle: 'short'
	});
	return [{ who: versionByline(version, user), when, notes: [version.message] }];
}

/**
 * A page at a version: the page as it was, marked against the version before, or with Compare with now against the
 * page as it is now, marking what Restore would change. Restore writes it as an edit of yours, not in a version yet.
 */
const PageVersion: React.FC<TPageVersionProps> = (props) => {
	const { target, version, file, settings } = props;
	const workspace = useWorkspace();
	const [compareWith, setCompareWith] = React.useState<TCompareWith>('previous');
	const isShowingChanges = settings.isShowingChanges;
	const isAgainstNow = compareWith === 'now';
	const changes = useFeatureState(workspace.versions.$changes);
	const diskRevision = useFeatureState(workspace.$diskRevision);
	// Read again when the page changes on disk
	const change = changes.find((c) => c.path === file.path);
	const now = useText(
		workspace.root,
		`disk:${file.path}`,
		`${diskRevision}:${change?.origin}:${change?.id}`
	);
	const [previous, atVersion] = useVersionTexts(version, file);
	const after = atVersion;
	// Without Show changes the page shows as it was, the same text on both sides
	const before = !isShowingChanges && after != null ? after : isAgainstNow ? now : previous;
	// Nothing acts on a version's parts, so Rust splits them without crediting anyone
	const parts = useSplitTexts(before, after);
	const isLoaded = before !== undefined && after !== undefined && parts !== undefined;
	const isSameAsNow = now !== undefined && after !== undefined && now === after;
	const canRestore = after != null && workspace.exists(file.path) && !isSameAsNow;
	const authors: TAuthor[] = versionAuthors(version, workspace.info.user);

	const restore = async (): Promise<void> => {
		if (after == null || now === undefined) {
			return;
		}
		try {
			// From the page as compared, so an edit that landed since merges or refuses the restore
			await workspace.restore(file.path, after, now);
		} catch (error) {
			// Such as a page changed outside Kioku meanwhile, which Rust refuses to write over
			tellError("Couldn't restore this version", error);
			return;
		}
		// Undo writes back the page as it was before, from the restored text, like Undo after a delete
		const before = now;
		toasts.add({
			title: `Restored ${pageTitle(file.path)}`,
			type: 'success',
			...(before != null
				? {
						actionProps: {
							children: 'Undo',
							onClick: () =>
								void workspace.restore(file.path, before, after).catch((error: unknown) => {
									tellError("Couldn't undo the restore", error);
								})
						}
					}
				: {})
		});
		workspace.openReview({ kind: 'change', path: file.path });
	};

	return (
		<ReviewFrame
			target={target}
			authors={authors}
			activity={{
				who: versionActivity(version, workspace.info.user).who,
				did: changeVerb(file.from != null ? 'renamed' : file.state),
				page: file.path,
				when: versionWhen(version.time)
			}}
			details={<AuthorDetails lines={versionLines(version, workspace.info.user)} />}
			settings={settings}
			isFullWidth={isFullWidthText(after)}
			controls={
				// A deleted page has nothing to show as it was
				file.state === 'deleted' ? null : (
					<ShowChanges
						isOn={isShowingChanges}
						onChange={settings.setShowingChanges}
						compareWith={compareWith}
						onCompareWith={setCompareWith}
					/>
				)
			}
			action={
				<Button
					variant="solid"
					intent="accent"
					disabled={!canRestore}
					title={isSameAsNow ? 'The page is the same as this version' : undefined}
					onClick={() => void restore()}
				>
					<RotateCcwIcon />
					Restore version
				</Button>
			}
			menu={
				version.fileCount > 1 ? (
					<MenuItem onClick={() => workspace.openReview({ ...target, path: null })}>
						Show the whole version
					</MenuItem>
				) : null
			}
		>
			{isLoaded ? (
				<FileChange
					path={file.path}
					before={before}
					after={after}
					parts={parts}
					settings={settings}
					changeLabel="Change"
				/>
			) : null}
		</ReviewFrame>
	);
};

interface TPageVersionProps {
	target: Extract<TReviewTarget, { kind: 'version' }>;
	version: Version;
	file: VersionFile;
	settings: TReviewSettings;
}

/** A file's text before and after a version: in its parent, by the path it had there, and in the version */
function useVersionTexts(
	version: Version,
	file: VersionFile
): [string | null | undefined, string | null | undefined] {
	const before = file.state === 'added' ? null : `${version.id}^:${file.from ?? file.path}`;
	const after = file.state === 'deleted' ? null : `${version.id}:${file.path}`;
	return useTexts(before, after, version.id);
}
