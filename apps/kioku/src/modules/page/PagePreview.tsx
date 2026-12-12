import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { AnchoredCard } from '@/components';
import { commands, type PageGlimpse } from '@/environment';
import { cn } from '@/lib';
import { PAGE_PREVIEW_CARD, type TPagePreviewAt, type TPagePreviewProps } from '../editor';
import { PageIcon, pagePlace, useShownTitle, useWorkspace } from '../workspace';

/**
 * Notion's preview of a page, under a link to it while the pointer rests there: the page's icon, where it is, its
 * title and a glimpse of its first lines, or for a link to a block that block's. A click opens the page as the link
 * does. Rust reads the glimpse, `commands.pageGlimpse`; a link that names no one page shows none. The library's
 * `AnchoredCard` places it under the link's text, inside the content area sideways and above the link only without
 * room below, while `PagePreviewCx` says when it shows and holds it.
 */
export const PagePreview: React.FC<TPagePreviewProps> = (props) => {
	const { preview, pagePath } = props;
	const shown = useFeatureState(preview.$shown);
	// The link shown last, kept while its card fades out
	const [last, setLast] = React.useState<TPagePreviewAt | null>(shown);
	if (shown != null && shown !== last) {
		setLast(shown);
	}
	const at = shown ?? last;
	if (at == null) {
		return null;
	}
	return (
		<PreviewCard
			key={`${at.link}:${String(at.line.left)}:${String(at.line.top)}`}
			preview={preview}
			pagePath={pagePath}
			shown={at}
			isOpen={shown != null}
			onClosed={() => setLast(null)}
		/>
	);
};

const PreviewCard: React.FC<
	TPagePreviewProps & { shown: TPagePreviewAt; isOpen: boolean; onClosed: () => void }
> = (props) => {
	const { preview, pagePath, shown, isOpen, onClosed } = props;
	const glimpse = useGlimpse(pagePath, shown.link);
	const { line, bounds } = shown;
	// The link's text, and the content area it stays inside sideways, the window's height for room above and below
	const anchor = React.useMemo(
		() => ({
			getBoundingClientRect: () =>
				DOMRect.fromRect({ x: line.left, y: line.top, width: 0, height: line.bottom - line.top })
		}),
		[line]
	);
	const boundary = React.useMemo(
		() => ({ x: bounds.left, y: 0, width: bounds.right - bounds.left, height: window.innerHeight }),
		[bounds]
	);
	if (glimpse == null) {
		return null;
	}
	return (
		<AnchoredCard
			open={isOpen}
			anchor={anchor}
			boundary={boundary}
			onClosed={onClosed}
			data-block-chrome=""
			{...{ [PAGE_PREVIEW_CARD]: '' }}
			onPointerEnter={() => preview.hold()}
			onPointerLeave={() => preview.release()}
			// The editor keeps its focus and selection
			onMouseDown={(event) => event.preventDefault()}
			onClick={(event) => preview.open(event)}
			onAuxClick={(event) => event.button === 1 && preview.open(event)}
			// As tall as what it shows: its head whole, then the glimpse cut at its last whole line, never in the middle of
			// one. A page with no lines to show, such as a database, is its head alone.
			className="flex w-(--w-card) flex-col gap-1 p-4"
		>
			<PreviewHead path={glimpse.path} />
			{glimpse.lines.length > 0 ? (
				<p className="text-subtle mt-1 line-clamp-6 text-xs leading-relaxed whitespace-pre-line">
					{glimpse.lines.join('\n')}
				</p>
			) : null}
		</AnchoredCard>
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

/**
 * The page's icon, the pages and folders it is in, see `pagePlace`, and its title, up to
 * two lines in the card, each part its own height so none is squeezed by what follows it
 */
export const PreviewHead: React.FC<{ path: string; isLarge?: boolean }> = (props) => {
	const { path, isLarge = false } = props;
	const workspace = useWorkspace();
	const title = useShownTitle(path, workspace.tree.pageTitle(path));
	const where = pagePlace(path, workspace.tree);
	return (
		<>
			<PageIcon
				path={path}
				size={isLarge ? 'title' : 'row'}
				className={cn('shrink-0', !isLarge && 'size-icon-xl')}
			/>
			{where !== '' ? <p className="text-subtle mt-1 shrink-0 truncate text-xs">{where}</p> : null}
			<p
				data-preview-title=""
				className={cn(
					'shrink-0 font-semibold',
					isLarge ? 'text-xl leading-tight' : 'line-clamp-2 text-sm'
				)}
			>
				{title}
			</p>
		</>
	);
};
