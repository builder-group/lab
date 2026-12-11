import React from 'react';
import {
	Button,
	EmptyState,
	IconButton,
	MenuItem,
	tellError,
	ToolbarButton,
	Undo2Icon
} from '@/components';
import type { Version, VersionFile } from '@/environment';
import { fullTime, recentTime, relativeTime } from '@/lib';
import {
	isSameReview,
	opensPage,
	useIsReadOnly,
	useWorkspace,
	type TReviewTarget
} from '../../workspace';
import {
	authorWords,
	changeVerb,
	versionActivity,
	versionAuthors,
	versionByline,
	type TAuthor
} from '../authors';
import { discardChange, discardLabel } from '../changes/review-actions';
import { changeCount, partIds, partsText, type TPart } from '../diff/parts';
import { FileLine, VersionFileList } from '../FileLine';
import { CompareWith } from '../history/CompareWith';
import { usePageVersion } from '../history/use-page-version';
import { fileStatus, findItem, isMixed, isText, type TReviewItem } from '../review-items';
import { useChangeParts, useReviewItems, useVersion } from '../use-review-data';
import { ConflictReview } from './ConflictReview';
import { FileChange } from './FileChange';
import {
	AuthorDetails,
	ReviewFrame,
	useIsFullWidth,
	type TActivity,
	type TAuthorLine
} from './ReviewFrame';
import { useReviewKeys } from './use-review-keys';
import { useReviewSettings, type TReviewSettings } from './use-review-settings';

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
		if (isGone && isSameReview(workspace.tabs.$review.get(), target)) {
			workspace.tabs.clearReview();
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
			<ReviewFrame target={target} authors={[]} details={null} settings={settings} hasModes={false}>
				<NothingChanged path={target.path} />
			</ReviewFrame>
		);
	}
	return <ChangeReview item={item} settings={settings} />;
};

/** A file's change not in a version yet: Discard for the whole file, and with more than one change, Discard on each */
const ChangeReview: React.FC<TChangeReviewProps> = (props) => {
	const { item, settings } = props;
	const workspace = useWorkspace();
	const isReadOnly = useIsReadOnly();
	const change = useChangeParts(isText(item.path) ? item.path : null, item.revision);
	const parts = change?.parts ?? NO_PARTS;
	const before = item.before == null ? null : partsText(parts, 'before');
	const after = item.after == null ? null : partsText(parts, 'after');
	const isFullWidth = useIsFullWidth(after ?? before);
	const canDiscardParts =
		!isReadOnly && item.status === 'modified' && isText(item.path) && changeCount(parts) > 1;

	// Your own edits stay when only a credited change goes, so the review stays on them
	const discard = (): void => {
		const isWhole = !isMixed(item);
		void discardChange(workspace, item).then((isDiscarded) => {
			if (isDiscarded && isWhole) {
				workspace.tabs.clearReview();
			}
		});
	};
	// Rust discards the parts only while the file is still the one they were split from
	const discardParts = (changes: number[]): void => {
		if (change?.seen == null) {
			return;
		}
		const ids = partIds(parts, changes);
		void workspace.changes.discardParts(item.path, change.seen, ids).catch((error: unknown) => {
			tellError("Couldn't discard the change", error);
		});
	};
	useReviewKeys((changes) => {
		if (isReadOnly) {
			return;
		}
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
			isFullWidth={isFullWidth}
			tools={
				isReadOnly ? null : (
					<IconButton label={discardLabel(item)} shortcut="⌘⌫" onClick={discard}>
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
					changeLabel="Change"
					renderActions={
						canDiscardParts
							? (changes) => (
									<ToolbarButton
										label="Discard this change"
										shortcut="⌘⌫"
										onClick={() => discardParts(changes)}
									>
										<Undo2Icon />
									</ToolbarButton>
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

// "Claude Code and you", "Claude Code, Codex, and you"
const AUTHOR_LIST = new Intl.ListFormat('en', { type: 'conjunction' });

/**
 * "You edited Life Hub · Not in a version yet", "Claude Code edited Life Hub · 5 min ago", "Claude Code and you edited
 * Life Hub · 5 min ago" or "Something outside Kioku edited Life Hub": everyone whose edits are in it, as the marks
 * beside it show them
 */
function changeActivity(item: TReviewItem): TActivity {
	const lead = item.authors[0];
	const agentTime = item.agents[0]?.time ?? 0;
	const names = item.authors.map((author, i) =>
		i > 0 && author.kind === 'you' ? 'you' : authorWords(author)
	);
	return {
		who: names.length > 0 ? AUTHOR_LIST.format(names) : 'You',
		isEveryone: true,
		did: changeVerb(item.status),
		page: item.path,
		when:
			agentTime > 0 && (lead?.kind === 'agent' || lead?.kind === 'outside')
				? relativeTime(agentTime)
				: 'Not in a version yet'
	};
}

/** Who changed a file, for the authors' hover: each agent with its reasons and the outside change, then you */
function changeLines(item: TReviewItem): TAuthorLine[] {
	const agents = item.agents.map((edit) => ({
		who: edit.outside ? 'Changed outside Kioku' : edit.agent,
		when: edit.time > 0 ? relativeTime(edit.time) : null,
		notes: edit.reasons
	}));
	const hasYou = item.authors.some((a) => a.kind === 'you');
	return hasYou ? [...agents, { who: 'You', notes: [] }] : agents;
}

/** A review whose change was discarded, kept or saved since */
const NothingChanged: React.FC<{ path: string | null }> = (props) => {
	const { path } = props;
	const workspace = useWorkspace();
	return (
		<EmptyState variant="boxed" title="No changes" className="mx-auto mt-12 w-full max-w-md">
			{path != null && workspace.tree.isPage(path) ? (
				<Button variant="default" {...opensPage((target) => workspace.tabs.open(path, target))}>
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
							when: recentTime(version.time * 1000)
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
				<EmptyState variant="default" title="Not in the history any more" />
			) : (
				<div className="flex flex-col pt-8">
					<h1 className="text-base-content mb-4 text-(length:--content-h1) leading-tight font-bold tracking-[-0.01em]">
						{version.message}
					</h1>
					<VersionFileList
						files={version.files}
						total={version.fileCount}
						renderFile={(f) => (
							<FileLine
								key={f.path}
								path={f.path}
								status={fileStatus(f)}
								isActive={false}
								onClick={() =>
									workspace.tabs.openReview({ ...target, path: f.path, message: version.message })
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
	const when = fullTime(version.time * 1000);
	return [{ who: versionByline(version, user), when, notes: [version.message] }];
}

/**
 * A page at a version: the page as it was, marked against the version before, or Compared with: Now against the
 * page as it is now, marking what Restore would change, or Nothing, without marks. Restore writes it as an edit of
 * yours, not in a version yet.
 */
const PageVersion: React.FC<TPageVersionProps> = (props) => {
	const { target, version, file, settings } = props;
	const workspace = useWorkspace();
	const { shown, canRestore, restore } = usePageVersion(
		version,
		file,
		target.path ?? file.path,
		settings.compareWith
	);
	const isFullWidth = useIsFullWidth(shown?.after);
	const authors: TAuthor[] = versionAuthors(version, workspace.info.user);
	// A restored page shows as your change, which Discard takes back
	const restoreAndShow = async (): Promise<void> => {
		const path = await restore();
		if (path != null) {
			workspace.tabs.openReview({ kind: 'change', path });
		}
	};

	return (
		<ReviewFrame
			target={target}
			authors={authors}
			activity={{
				who: versionActivity(version, workspace.info.user).who,
				did: changeVerb(fileStatus(file)),
				page: file.path,
				when: recentTime(version.time * 1000)
			}}
			details={<AuthorDetails lines={versionLines(version, workspace.info.user)} />}
			settings={settings}
			isFullWidth={isFullWidth}
			controls={
				// A deleted page has nothing to show as it was
				file.state === 'deleted' ? null : (
					<CompareWith value={settings.compareWith} onChange={settings.setCompareWith} />
				)
			}
			tools={
				/*
				 * On the header's plate, where a change's Discard is, so a change and a version share one header; labeled, since
				 * restoring is what a version is opened for and a glyph alone isn't found, as Notion labels its own
				 */
				<Button variant="ghost" isDisabled={!canRestore} onClick={() => void restoreAndShow()}>
					Restore
				</Button>
			}
			menu={
				version.fileCount > 1 ? (
					<MenuItem onClick={() => workspace.tabs.openReview({ ...target, path: null })}>
						Show the whole version
					</MenuItem>
				) : null
			}
		>
			{shown != null ? (
				<FileChange
					path={file.path}
					before={shown.before}
					after={shown.after}
					parts={shown.parts}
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
