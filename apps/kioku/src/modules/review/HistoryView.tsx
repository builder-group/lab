import { useFeatureState } from 'feature-react/state';
import { ChevronRight } from 'lucide-react';
import React from 'react';
import { Button, EmptyState } from '@/components';
import type { TVersion } from '@/environment';
import { cn, relativeTime } from '@/lib';
import { isSameReview, pageTitle, useWorkspace, type TReviewTarget } from '../workspace';
import { AuthorAvatar, AuthorStack } from './AuthorAvatar';
import { versionAuthors, versionByline } from './authors';
import { useVersions } from './use-review-data';

/**
 * Earlier versions below the changes, like the graph under VS Code's source control: of the open page, or of the
 * whole workspace, each with its authors. Folds away to its header; a version opens its diff in the main area.
 */
export const VersionsSection: React.FC<{
	isOpen: boolean;
	onOpenChange: (isOpen: boolean) => void;
}> = (props) => {
	const { isOpen, onOpenChange } = props;
	const workspace = useWorkspace();
	const openPath = useFeatureState(workspace.$openPath);
	const openReview = useFeatureState(workspace.$openReview);
	const [isAll, setIsAll] = React.useState(false);
	// A review of a page's change, or of one of its versions, counts as that page
	const pagePath = openPath ?? openReview?.path ?? null;
	const path = isAll ? null : pagePath;

	return (
		<section
			aria-label="Versions"
			className={cn(
				'border-border-1 flex shrink-0 flex-col border-t-[0.5px]',
				isOpen && 'max-h-[50%] min-h-0'
			)}
		>
			<div className="flex h-8 shrink-0 items-center gap-1 px-2 pt-1">
				<button
					type="button"
					aria-expanded={isOpen}
					onClick={() => onOpenChange(!isOpen)}
					className="text-muted-foreground-2 hover:text-foreground focus-visible:outline-ring-inset flex flex-1 items-center gap-1 rounded px-2 py-1 text-left text-xs font-medium transition-colors duration-100 outline-none"
				>
					<ChevronRight
						className={cn('size-3 transition-transform duration-150', isOpen && 'rotate-90')}
					/>
					Versions
					{isOpen && path != null ? (
						<span className="text-muted-foreground-3 truncate font-normal">
							· {pageTitle(path)}
						</span>
					) : null}
				</button>
				{isOpen && pagePath != null ? (
					<Button variant="ghost" size="xs" onClick={() => setIsAll(!isAll)}>
						{isAll ? 'This page' : 'All'}
					</Button>
				) : null}
			</div>
			{isOpen ? (
				path == null && !isAll ? (
					<EmptyState variant="panel" title="Open a page to see its versions" />
				) : (
					<VersionList path={path} />
				)
			) : null}
		</section>
	);
};

const VersionList: React.FC<{ path: string | null }> = (props) => {
	const { path } = props;
	const workspace = useWorkspace();
	const versions = useVersions(path);
	const changes = useFeatureState(workspace.versions.$yours);
	const openReview = useFeatureState(workspace.$openReview);
	const unsaved = path == null ? null : (changes.find((c) => c.path === path) ?? null);

	return (
		<div className="flex min-h-0 flex-1 flex-col gap-px overflow-y-auto px-2 pb-3">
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
