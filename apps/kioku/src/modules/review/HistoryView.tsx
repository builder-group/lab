import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { EmptyState, SegmentedControl } from '@/components';
import type { TVersion } from '@/environment';
import { relativeTime } from '@/lib';
import { isSameReview, pageTitle, useWorkspace, type TReviewTarget } from '../workspace';
import { AuthorAvatar, AuthorStack } from './AuthorAvatar';
import { versionAuthors, versionByline } from './authors';
import { useVersions } from './use-review-data';

/**
 * Versions like VS Code's Timeline: of the open page, or of the whole workspace, each with its authors. A version
 * opens its diff in the main area.
 */
export const HistoryView: React.FC = () => {
	const workspace = useWorkspace();
	const openPath = useFeatureState(workspace.$openPath);
	const openReview = useFeatureState(workspace.$openReview);
	const [scope, setScope] = React.useState<'page' | 'all'>('page');
	// A review of a page's change, or of one of its versions, counts as that page
	const pagePath = openPath ?? openReview?.path ?? null;
	const path = scope === 'page' ? pagePath : null;

	return (
		<div className="flex min-h-0 flex-1 flex-col">
			<div className="flex shrink-0 items-center gap-2 px-2 pt-1 pb-2">
				<SegmentedControl
					value={scope}
					onValueChange={setScope}
					options={SCOPES}
					className="w-full [&>button]:flex-1"
				/>
			</div>
			{scope === 'page' && pagePath == null ? (
				<EmptyState variant="panel" title="Open a page to see its history" />
			) : (
				<VersionList path={path} />
			)}
		</div>
	);
};

const SCOPES = [
	{ value: 'page', label: 'This page' },
	{ value: 'all', label: 'All' }
] as const;

const VersionList: React.FC<{ path: string | null }> = (props) => {
	const { path } = props;
	const workspace = useWorkspace();
	const versions = useVersions(path);
	const changes = useFeatureState(workspace.versions.$yours);
	const openReview = useFeatureState(workspace.$openReview);
	const unsaved = path == null ? null : (changes.find((c) => c.path === path) ?? null);

	return (
		<div className="flex min-h-0 flex-1 flex-col gap-px overflow-y-auto px-2 pb-3">
			{path != null ? (
				<p className="text-muted-foreground-2 truncate px-2 pb-1 text-xs">{pageTitle(path)}</p>
			) : null}
			{unsaved != null ? (
				<HistoryRow
					target={{ kind: 'yours', path: unsaved.path }}
					isActive={isSameReview(openReview, { kind: 'yours', path: unsaved.path })}
					leading={<AuthorAvatar author={{ kind: 'you', name: workspace.info.user }} size="xs" />}
					title="Not in a version yet"
					byline="Your edits"
				/>
			) : null}
			{versions != null && !versions.length ? (
				<EmptyState variant="panel" title="No versions yet" />
			) : null}
			{versions?.map((version) => {
				const target = versionTarget(version, path);
				return (
					<HistoryRow
						key={version.id}
						target={target}
						isActive={isSameReview(openReview, target)}
						leading={<AuthorStack authors={versionAuthors(version, workspace.info.user)} />}
						title={version.message}
						byline={`${versionByline(version, workspace.info.user)} · ${relativeTime(version.time * 1000)}`}
					/>
				);
			})}
		</div>
	);
};

function versionTarget(version: TVersion, path: string | null): TReviewTarget {
	return { kind: 'version', id: version.id, path, message: version.message };
}

const HistoryRow: React.FC<THistoryRowProps> = (props) => {
	const { target, isActive, leading, title, byline } = props;
	const workspace = useWorkspace();
	const open = (): void => {
		const current = workspace.tabs.$current.get();
		const isReviewOrEmpty = workspace.$openReview.get() != null || current.path == null;
		workspace.openReview(target, isReviewOrEmpty ? 'current-tab' : 'new-tab');
	};
	return (
		<button
			type="button"
			data-active={isActive ? '' : undefined}
			onClick={open}
			className="hover:bg-secondary data-active:bg-secondary focus-visible:outline-ring-inset flex w-full shrink-0 items-start gap-2 rounded px-2 py-1.5 text-left transition-colors duration-100 outline-none"
		>
			<span className="pt-0.5">{leading}</span>
			<span className="flex min-w-0 flex-1 flex-col gap-0.5">
				<span className="text-foreground line-clamp-2 text-sm leading-snug">{title}</span>
				<span className="text-2xs text-muted-foreground-2 truncate">{byline}</span>
			</span>
		</button>
	);
};

interface THistoryRowProps {
	target: TReviewTarget;
	isActive: boolean;
	leading: React.ReactNode;
	title: string;
	byline: string;
}
