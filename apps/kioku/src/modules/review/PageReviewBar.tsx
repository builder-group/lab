import { useCompute } from 'feature-react/state';
import React from 'react';
import { Button } from '@/components';
import type { TFileSuggestion } from '@/environment';
import { cn } from '@/lib';
import { changeCount, splitPage } from '../versions/hunks';
import { pageTitle, useWorkspace } from '../workspace';
import { AuthorAvatar } from './AuthorAvatar';
import { useTexts } from './use-review-data';

/**
 * One slim bar on a page with changes waiting: "Claude Code suggests 3 changes · Review", or that it changed
 * outside Kioku. Review opens the change in this tab; the page itself shows no diff.
 */
export const PageReviewBar: React.FC<{ path: string; className?: string }> = (props) => {
	const { path, className } = props;
	const workspace = useWorkspace();
	const outside = useCompute(
		workspace.versions.$outside,
		(list) => list.find((c) => c.path === path) ?? null,
		[path]
	);
	const suggestion = useCompute(
		workspace.versions.$pendingSuggestions,
		(list) => list.find((s) => s.file.path === path) ?? null,
		[path]
	);

	if (outside != null) {
		return (
			<Bar className={className} onReview={() => workspace.openReview({ kind: 'outside', path })}>
				<AuthorAvatar author={{ kind: 'outside' }} />
				<span className="text-foreground font-medium">Changed outside Kioku</span>
				<span className="text-muted-foreground-1 truncate">· read-only until you review it</span>
			</Bar>
		);
	}
	if (suggestion == null) {
		return null;
	}
	const { set, file } = suggestion;
	return (
		<Bar
			className={className}
			onReview={() => workspace.openReview({ kind: 'suggestion', set: set.id, path })}
		>
			<AuthorAvatar author={{ kind: 'agent', name: set.agent }} />
			<span className="text-foreground font-medium">{set.agent}</span>
			<SuggestionWords file={file} />
		</Bar>
	);
};

const Bar: React.FC<TBarProps> = (props) => {
	const { onReview, className, children } = props;
	return (
		<div
			role="status"
			className={cn(
				'bg-card shadow-card flex h-9 items-center gap-2 rounded-(--radius-card) border-[0.5px] border-(--card-hairline) pr-1 pl-2.5 text-sm',
				className
			)}
		>
			<span className="flex min-w-0 flex-1 items-center gap-1.5">{children}</span>
			<Button variant="solid" size="xs" onClick={onReview}>
				Review
			</Button>
		</div>
	);
};

interface TBarProps {
	onReview: () => void;
	className?: string;
	children: React.ReactNode;
}

/** "suggests 3 changes", counted once the texts load */
const SuggestionWords: React.FC<{ file: TFileSuggestion }> = (props) => {
	const { file } = props;
	const [before, after] = useTexts(file.base, file.proposed, `${file.base}:${file.proposed}`);
	const count =
		file.operation === 'edit' && before !== undefined && after !== undefined
			? changeCount(splitPage(before ?? '', after ?? ''))
			: null;
	const words =
		file.operation === 'create'
			? 'suggests this page'
			: file.operation === 'delete'
				? 'suggests deleting this page'
				: file.operation === 'rename'
					? `suggests renaming it to ${pageTitle(file.to ?? '')}`
					: count == null || count === 1
						? 'suggests a change'
						: `suggests ${count} changes`;
	return <span className="text-muted-foreground-1 truncate">{words}</span>;
};
