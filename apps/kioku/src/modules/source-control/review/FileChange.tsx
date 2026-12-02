import React from 'react';
import { ChevronRightIcon, EmptyState } from '@/components';
import { DATABASE_FILE, SETTINGS_FILE } from '@/environment';
import { cn } from '@/lib';
import { isText } from '../changes/review-actions';
import { TextDiff } from '../diff/DiffView';
import type { TPart } from '../diff/parts';
import { RenderedDiff } from '../diff/RenderedDiff';
import { SourceDiff } from '../diff/SourceDiff';
import { SchemaChanges, SettingsChanges } from '../diff/ViewChanges';
import { PageRenderContext, PageSnapshot } from './ReviewFrame';
import type { TReviewSettings } from './use-review-settings';

/**
 * A file's change, as the page or as Markdown. As the page, a page shows whole as it reads, with its changes
 * highlighted in place, `database.yaml` and `kioku.yaml` read in words and other text as plain lines. A deleted file's
 * Markdown starts folded, since its whole text struck through tells little. The same text on both
 * sides, a version with Show changes off, shows as Markdown without a diff.
 */
export const FileChange: React.FC<TFileChangeProps> = (props) => {
	const { path, before, after, settings } = props;
	if (!isText(path)) {
		return <EmptyState variant="panel" title="Not text" />;
	}
	// As the page, a deleted page is its title and "N blocks removed", folded already
	if (after == null && before != null && settings.mode === 'markdown') {
		return (
			<DeletedFile lines={lineCount(before)}>
				<Change {...props} />
			</DeletedFile>
		);
	}
	return <Change {...props} />;
};

interface TFileChangeProps {
	path: string;
	/** The path it had before, for a renamed file */
	from?: string | null;
	before: string | null;
	after: string | null;
	/** The change from `before` to `after` in parts */
	parts: TPart[];
	settings: TReviewSettings;
	changeLabel: string;
	renderActions?: (changes: number[]) => React.ReactNode;
}

const Change: React.FC<TFileChangeProps> = (props) => {
	const { path, from, before, after, parts, settings, changeLabel, renderActions } = props;
	const render = React.use(PageRenderContext);
	if (settings.mode === 'markdown') {
		return before === after ? (
			<PlainSource text={after ?? ''} />
		) : (
			<SourceDiff path={path} before={before} after={after} diffStyle={settings.diffStyle} />
		);
	}
	if (path === DATABASE_FILE || path.endsWith(`/${DATABASE_FILE}`)) {
		return <SchemaChanges path={path} before={before ?? ''} after={after ?? ''} />;
	}
	if (path === SETTINGS_FILE) {
		return <SettingsChanges before={before ?? ''} after={after ?? ''} />;
	}
	if (render == null || !path.endsWith('.md')) {
		return before === after ? (
			<EmptyState variant="panel" title="Only renamed" />
		) : (
			<TextDiff parts={parts} />
		);
	}
	return (
		<PageSnapshot path={path} from={from} text={after ?? before}>
			<RenderedDiff
				parts={parts}
				changeLabel={changeLabel}
				isScrolledToFirst
				renderActions={renderActions}
				renderPart={(markdown, old) => render.markdown(path, markdown, old)}
			/>
		</PageSnapshot>
	);
};

/** "Deleted · 42 lines" as one row the width of the page, showing what was deleted when clicked */
const DeletedFile: React.FC<{ lines: number; children: React.ReactNode }> = (props) => {
	const { lines, children } = props;
	const [isOpen, setIsOpen] = React.useState(false);
	return (
		<div className="flex flex-col gap-4">
			<button
				type="button"
				aria-expanded={isOpen}
				onClick={() => setIsOpen(!isOpen)}
				className="group/deleted bg-base-100 shadow-card focus-visible:outline-ring-inset flex h-9 w-full items-center gap-2 rounded-(--radius-card) border-[0.5px] border-(--card-edge) px-3 text-left text-sm transition-colors duration-100 outline-none select-none hover:bg-[color:color-mix(in_oklab,var(--base-content)_3%,var(--base-100))]"
			>
				<ChevronRightIcon
					className={cn(
						'text-faint size-(--icon-sm) shrink-0 transition-transform duration-100',
						isOpen && 'rotate-90'
					)}
				/>
				<span className="text-base-content font-medium">Deleted</span>
				<span className="text-subtle flex-1">
					{lines} {lines === 1 ? 'line' : 'lines'}
				</span>
				<span className="text-error-ink text-xs font-medium tabular-nums">−{lines}</span>
			</button>
			{isOpen ? children : null}
		</div>
	);
};

/** A text as it is, in the line diff's card and type, for Markdown without changes to mark */
const PlainSource: React.FC<{ text: string }> = (props) => {
	const { text } = props;
	return (
		<pre className="bg-base-100 shadow-card text-base-content text-code-block overflow-hidden rounded-(--radius-card) border-[0.5px] border-(--card-edge) px-4 py-3 font-mono leading-[1.55] break-words whitespace-pre-wrap">
			{text}
		</pre>
	);
};

function lineCount(text: string): number {
	return text === '' ? 0 : text.replace(/\n$/, '').split('\n').length;
}
