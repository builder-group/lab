import { useEventCallback, useFeatureState } from 'feature-react/state';
import React from 'react';
import { commands } from '@/environment';
import { cn, counted } from '@/lib';
import { PageIcon, useWorkspace } from '../workspace';
import { findRanges } from './find-ranges';
import { PreviewHead } from './PagePreview';
import { PAGE_RENDER } from './PageView';

/**
 * ⌘K's preview of its highlighted page or database, beside the list, as Notion's search shows the page and Spotlight
 * its file: the head, then a page's blocks through its own renderer, read-only and a little smaller, or a database's
 * pages as rows. With `query`, the words found in the page's text are marked as find in page marks them, and the
 * first scrolls into view, so a match in the text shows where it is.
 *
 * As the highlight moves, the page shown stays until the next one has drawn, which reads its file and draws its blocks
 * a moment later, so the pane never blanks in between.
 */
export const PagePreviewPane: React.FC<TPagePreviewPaneProps> = (props) => {
	const { path, query, className } = props;
	// The page drawn last, `null` before the first
	const [drawn, setDrawn] = React.useState<string | null>(null);
	const isWaiting = drawn != null && drawn !== path;
	return (
		<div className={cn('grid min-h-0', className)}>
			{isWaiting ? <Preview key={drawn} path={drawn} query={query} /> : null}
			<Preview key={path} path={path} query={query} isHidden={isWaiting} onDrawn={setDrawn} />
		</div>
	);
};

interface TPagePreviewPaneProps {
	path: string;
	/** What was typed, whose words are marked in the page's text */
	query?: string;
	className?: string;
}

/** One page's or database's preview, laid over the one before while it draws */
const Preview: React.FC<{
	path: string;
	query?: string;
	isHidden?: boolean;
	onDrawn?: (path: string) => void;
}> = (props) => {
	const { path, query, isHidden = false, onDrawn } = props;
	const workspace = useWorkspace();
	const isDatabase = !workspace.tree.isPage(path);
	const drawn = useEventCallback(() => onDrawn?.(path));
	// A database's rows come from the files known, so it draws at once
	React.useLayoutEffect(() => {
		if (isDatabase) {
			drawn();
		}
	}, [isDatabase, drawn]);
	return (
		<div
			role={isHidden ? undefined : 'region'}
			aria-label={isHidden ? undefined : 'Page preview'}
			aria-hidden={isHidden || undefined}
			className={cn(
				'col-start-1 row-start-1 flex min-h-0 flex-col gap-1 overflow-hidden',
				isHidden && 'invisible'
			)}
		>
			<PreviewHead path={path} isLarge />
			{isDatabase ? (
				<DatabaseRows folder={path} />
			) : (
				<PageBody path={path} query={query} onDrawn={drawn} />
			)}
		</div>
	);
};

/** The page's blocks, read-only, from its file as it is, its first part or the part up to the words searched for */
const PageBody: React.FC<{ path: string; query?: string; onDrawn: () => void }> = (props) => {
	const { path, query, onDrawn } = props;
	const workspace = useWorkspace();
	const [file, setFile] = React.useState<{ body: string; isHeadingTitle: boolean } | null>(null);
	const body = file?.body ?? null;
	const scrollRef = React.useRef<HTMLDivElement>(null);
	const contentRef = React.useRef<HTMLDivElement>(null);
	const [matches, setMatches] = React.useState<TMatchBox[]>([]);
	const words = React.useMemo(() => searchWords(query), [query]);

	React.useEffect(() => {
		let isCurrent = true;
		workspace
			.read(path)
			.then((text) => commands.readPageFile(text))
			.then(
				(read) =>
					isCurrent &&
					setFile({ body: shownPart(read.body, words), isHeadingTitle: read.isHeadingTitle }),
				() => isCurrent && setFile({ body: '', isHeadingTitle: false })
			);
		return () => {
			isCurrent = false;
		};
	}, [workspace, path, words]);

	// The renderer draws its blocks a moment after it mounts, so the words are marked as they show
	React.useEffect(() => {
		const scroller = scrollRef.current;
		const content = contentRef.current;
		if (scroller == null || content == null || body == null || !words.length) {
			return;
		}
		let frame = 0;
		const mark = (): void => {
			const ranges = words.flatMap((word) => findRanges(content, word));
			ranges.sort((a, b) => a.compareBoundaryPoints(Range.START_TO_START, b));
			const origin = scroller.getBoundingClientRect();
			const at = (rect: DOMRect): TMatchBox => ({
				top: rect.top - origin.top + scroller.scrollTop,
				left: rect.left - origin.left + scroller.scrollLeft,
				width: rect.width,
				height: rect.height
			});
			const boxes = ranges.flatMap((range) => Array.from(range.getClientRects(), at));
			setMatches(boxes);
			const first = boxes[0];
			if (first != null) {
				// A third down the pane, so the lines before the match show too
				scroller.scrollTop = Math.max(0, first.top - scroller.clientHeight / 3);
			}
		};
		const observer = new MutationObserver(() => {
			cancelAnimationFrame(frame);
			frame = requestAnimationFrame(mark);
		});
		observer.observe(content, { childList: true, subtree: true, characterData: true });
		frame = requestAnimationFrame(mark);
		return () => {
			observer.disconnect();
			cancelAnimationFrame(frame);
			setMatches([]);
		};
	}, [body, words]);

	// Drawn once the renderer shows its blocks, or at once for a page without any
	React.useEffect(() => {
		const content = contentRef.current;
		if (body == null || content == null) {
			return;
		}
		const isDrawn = (): boolean =>
			body.trim() === '' || content.querySelector('[data-ready]') != null;
		if (isDrawn()) {
			onDrawn();
			return;
		}
		const observer = new MutationObserver(() => {
			if (isDrawn()) {
				observer.disconnect();
				onDrawn();
			}
		});
		observer.observe(content, {
			subtree: true,
			childList: true,
			attributes: true,
			attributeFilter: ['data-ready']
		});
		return () => observer.disconnect();
	}, [body, onDrawn]);

	if (body == null) {
		return null;
	}
	return (
		<div
			ref={scrollRef}
			// Only to look at: nothing in it takes the pointer, the keys or focus from ⌘K
			inert
			className="pointer-events-none relative mt-3 min-h-0 flex-1 overflow-hidden mask-b-from-85% select-none"
		>
			<div ref={contentRef} className="w-[125%] origin-top-left scale-[0.8]">
				{/* From the body's start, so a heading that is the page's title stays in the head above */}
				{PAGE_RENDER.markdown(path, body, { isHeadingTitle: file?.isHeadingTitle })}
			</div>
			{/*
			 * Marked by boxes over the words rather than `::highlight()`, which WebKit paints elsewhere in ⌘K's glass
			 * layer, on its footer
			 */}
			{matches.map((box) => (
				<span
					key={`${box.top}:${box.left}`}
					data-search-match
					className="absolute rounded-(--radius-inner) bg-(--find-match)"
					style={box}
				/>
			))}
		</div>
	);
};

/** A database's pages as rows, the first few by name, under how many it holds */
const DatabaseRows: React.FC<{ folder: string }> = (props) => {
	const { folder } = props;
	const workspace = useWorkspace();
	const files = useFeatureState(workspace.tree.$files);
	// Rows show by their titles
	useFeatureState(workspace.tree.$fileTitles);
	const rows = React.useMemo(
		() =>
			files
				.filter(
					(file) =>
						file.kind === 'page' &&
						file.templateOf == null &&
						file.path.slice(0, file.path.lastIndexOf('/')) === folder
				)
				.map((file) => file.path),
		[files, folder]
	);
	return (
		<div className="mt-1 flex min-h-0 flex-1 flex-col overflow-hidden mask-b-from-85%">
			<p className="text-subtle mb-3 text-xs">{counted(rows.length, 'page', 'pages')}</p>
			{rows.slice(0, DATABASE_ROWS).map((row) => (
				<p
					key={row}
					className="border-separator text-base-content flex h-(--row-h) shrink-0 items-center gap-2 border-t-[0.5px] text-sm"
				>
					<PageIcon path={row} />
					<span className="min-w-0 truncate">{workspace.tree.pageTitle(row)}</span>
				</p>
			))}
		</div>
	);
};

// The rows a database's preview lists, more than its pane shows
const DATABASE_ROWS = 16;

/** Where a match shows in the preview's scrolled content */
interface TMatchBox {
	top: number;
	left: number;
	width: number;
	height: number;
}

/** The words of a search to mark, each found on its own as the index finds them */
function searchWords(query: string | undefined): string[] {
	return (query ?? '')
		.trim()
		.split(/\s+/)
		.filter((word) => word.length >= 2);
}

/**
 * The part of a page's body the preview draws: its start, and as far as the first word searched for and a little
 * past it, ending on a blank line, so a long page never draws whole for a look
 */
function shownPart(body: string, words: readonly string[]): string {
	const lower = body.toLocaleLowerCase();
	const found = words
		.map((word) => lower.indexOf(word.toLocaleLowerCase()))
		.filter((at) => at >= 0);
	const end = Math.max(SHOWN_CHARS, found.length ? Math.min(...found) + SHOWN_CHARS / 2 : 0);
	if (end >= body.length) {
		return body;
	}
	const cut = body.indexOf('\n\n', end);
	return cut < 0 ? body : body.slice(0, cut);
}

// About what fills the pane, with room to scroll to a match
const SHOWN_CHARS = 3000;
