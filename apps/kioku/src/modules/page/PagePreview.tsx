import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { PopupSurface } from '@/components';
import { commands, type PageGlimpse } from '@/environment';
import { cn } from '@/lib';
import type { TPagePreviewAt, TPagePreviewProps } from '../editor';
import { pageAncestors, PageIcon, useShownTitle, useWorkspace } from '../workspace';
import { linkOf } from './page-search';

/**
 * Notion's preview of a page, under a link to it while the pointer rests there: the page's icon, where it is, its
 * title and a glimpse of its first lines, or for a link to a block that block's. A click opens the page as the link
 * does. Rust reads the glimpse, `commands.pageGlimpse`; a link that names no one page shows none.
 */
export const PagePreview: React.FC<TPagePreviewProps> = (props) => {
	const { preview, pagePath } = props;
	const shown = useFeatureState(preview.$shown);
	if (shown == null) {
		return null;
	}
	return (
		<PreviewCard
			key={`${shown.link}:${String(shown.line.left)}:${String(shown.line.top)}`}
			preview={preview}
			pagePath={pagePath}
			shown={shown}
		/>
	);
};

const PreviewCard: React.FC<TPagePreviewProps & { shown: TPagePreviewAt }> = (props) => {
	const { preview, pagePath, shown } = props;
	const glimpse = useGlimpse(pagePath, shown.link);
	const ref = React.useRef<HTMLDivElement>(null);
	const [place, setPlace] = React.useState<{ top: number; left: number } | null>(null);

	// Under the link, inside the content area sideways, and above it only without room below
	React.useLayoutEffect(() => {
		const element = ref.current;
		if (element == null || glimpse == null) {
			return;
		}
		const { line, bounds } = shown;
		const below = line.bottom + GAP;
		const isBelow = below + element.offsetHeight <= window.innerHeight;
		setPlace({
			top: isBelow ? below : line.top - GAP - element.offsetHeight,
			left: Math.max(bounds.left, Math.min(line.left, bounds.right - element.offsetWidth))
		});
	}, [shown, glimpse]);

	if (glimpse == null) {
		return null;
	}
	return (
		<PopupSurface
			ref={ref}
			placement="fixed"
			layer="overlay"
			role="dialog"
			aria-label="Page preview"
			data-block-chrome=""
			style={place ?? { top: shown.line.bottom, left: shown.line.left, visibility: 'hidden' }}
			onPointerEnter={() => preview.hold()}
			onPointerLeave={() => preview.release()}
			// The editor keeps its focus and selection
			onMouseDown={(event) => event.preventDefault()}
			onClick={() => preview.open()}
			className="flex h-(--h-card-preview-lg) w-(--w-card) cursor-pointer flex-col gap-1 overflow-hidden px-4 pt-4"
		>
			<PreviewHead path={glimpse.path} />
			<p className="text-subtle text-2xs mt-1 min-h-0 overflow-hidden leading-relaxed whitespace-pre-line">
				{glimpse.lines.join('\n')}
			</p>
		</PopupSurface>
	);
};

/**
 * The page or database at `path` as the hover card shows it, larger, for ⌘K's preview of its highlighted result, as
 * Notion's search shows one beside its list: the icon, where it is, the title and its first lines
 */
export const PageGlimpsePane: React.FC<{ path: string; className?: string }> = (props) => {
	const { path, className } = props;
	const workspace = useWorkspace();
	const glimpse = useGlimpse(path, linkOf(workspace.tree, path));
	if (glimpse == null) {
		return null;
	}
	return (
		<div
			role="region"
			aria-label="Page preview"
			className={cn('flex min-h-0 flex-col gap-1 overflow-hidden', className)}
		>
			<PreviewHead path={glimpse.path} isLarge />
			<p className="text-muted mt-2 min-h-0 overflow-hidden text-sm leading-relaxed whitespace-pre-line">
				{glimpse.lines.join('\n')}
			</p>
		</div>
	);
};

/** What Rust reads of the page a link names, from the page `host`, or `null` until it answers or while it names none */
function useGlimpse(host: string, link: string): PageGlimpse | null {
	const workspace = useWorkspace();
	const [glimpse, setGlimpse] = React.useState<PageGlimpse | null>(null);
	React.useEffect(() => {
		let isCurrent = true;
		void commands
			.pageGlimpse(workspace.root, host, link)
			.then((found) => {
				if (isCurrent) {
					setGlimpse(found);
				}
			})
			.catch(() => undefined);
		return () => {
			isCurrent = false;
		};
	}, [workspace.root, host, link]);
	return glimpse;
}

/** The page's icon, the pages and folders it is in, first and last with "…" between, as Notion's, and its title */
const PreviewHead: React.FC<{ path: string; isLarge?: boolean }> = (props) => {
	const { path, isLarge = false } = props;
	const workspace = useWorkspace();
	const title = useShownTitle(path, workspace.tree.pageTitle(path));
	const isDatabase = !workspace.tree.isPage(path);
	const ancestors = pageAncestors(path, workspace.tree).map((a) => a.title);
	const where =
		ancestors.length > 2 ? [ancestors[0], '…', ancestors[ancestors.length - 1]] : ancestors;
	return (
		<>
			<PageIcon
				path={path}
				kind={isDatabase ? 'database' : 'page'}
				size={isLarge ? 'title' : 'row'}
				className={cn('shrink-0', !isLarge && 'size-(--icon-lg)')}
			/>
			{where.length > 0 ? (
				<p className="text-subtle mt-1 truncate text-xs">{where.join(' / ')}</p>
			) : null}
			<p className={cn('font-semibold', isLarge ? 'text-xl leading-tight' : 'truncate text-sm')}>
				{title}
			</p>
		</>
	);
};

const GAP = 4;
