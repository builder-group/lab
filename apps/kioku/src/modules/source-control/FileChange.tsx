import React from 'react';
import { EmptyState } from '@/components';
import { DATABASE_FILE, SETTINGS_FILE } from '@/environment';
import { TextDiff } from './DiffView';
import type { TPart } from './parts';
import { RenderedDiff } from './RenderedDiff';
import { isText } from './review-actions';
import { PageRenderContext, PageSnapshot } from './ReviewFrame';
import { SourceDiff } from './SourceDiff';
import type { TReviewSettings } from './use-review-settings';
import { SchemaChanges, SettingsChanges } from './ViewChanges';

/**
 * A file's change, as the page or as Markdown. As the page, a page shows whole as it reads, with its changes
 * highlighted in place, `database.yaml` and `kioku.yaml` read in words and other text as plain lines.
 */
export const FileChange: React.FC<TFileChangeProps> = (props) => {
	const { path, from, before, after, parts, settings, changeLabel, renderActions } = props;
	const render = React.use(PageRenderContext);
	if (!isText(path)) {
		return <EmptyState variant="panel" title="Not text" />;
	}
	if (settings.mode === 'markdown') {
		return <SourceDiff path={path} before={before} after={after} diffStyle={settings.diffStyle} />;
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
