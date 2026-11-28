import { useCompute, useEventCallback, useFeatureState } from 'feature-react/state';
import { FileText, Plus } from 'lucide-react';
import React from 'react';
import { createPortal } from 'react-dom';
import { OVERLAY_LABEL, OVERLAY_ROW, OVERLAY_SURFACE } from '@/components/overlay';
import { cn } from '@/lib';
import { baseName, pageTitle, parentPath, useWorkspace } from '../workspace';
import type { LinkSearch } from './editor/link-search';

// Pages listed at once; typing narrows them down
const SHOWN = 8;

/** The page search typing `[[` opens: pages by title, Enter links the highlighted one */
export const LinkSearchPopup: React.FC<{ search: LinkSearch }> = (props) => {
	const { search } = props;
	const workspace = useWorkspace();
	const query = useFeatureState(search.$query);
	const pages = useCompute(
		workspace.$files,
		(files) => files.filter((f) => !f.isDir && f.path.endsWith('.md')).map((f) => f.path),
		[]
	);
	const needle = fold(query?.query.trim() ?? '');
	// The highlight goes back to the first page whenever the search changes
	const [highlightFor, setHighlightFor] = React.useState({ needle, index: 0 });
	const highlight = highlightFor.needle === needle ? highlightFor.index : 0;
	const setHighlight = (index: number): void => setHighlightFor({ needle, index });
	const matches = React.useMemo(
		() =>
			pages
				.filter(
					(path) => needle === '' || fold(`${baseName(path)} ${pageTitle(path)}`).includes(needle)
				)
				.sort(
					(a, b) =>
						Number(!fold(baseName(a)).startsWith(needle)) -
						Number(!fold(baseName(b)).startsWith(needle))
				)
				.slice(0, SHOWN),
		[pages, needle]
	);
	const hasExact = matches.some((path) => fold(baseName(path)) === needle);
	const options = [
		...matches.map((path) => ({ value: linkValue(path, pages), path })),
		...(needle !== '' && !hasExact ? [{ value: query?.query.trim() ?? '', path: null }] : [])
	];
	const active = Math.min(highlight, Math.max(0, options.length - 1));

	const onKey = useEventCallback((key: string): boolean => {
		if (key === 'ArrowDown' || key === 'ArrowUp') {
			const step = key === 'ArrowDown' ? 1 : -1;
			setHighlight((active + step + options.length) % Math.max(1, options.length));
			return true;
		}
		if (key === 'Enter' || key === 'Tab') {
			const option = options[active];
			if (option == null) {
				return false;
			}
			search.pick(option.value);
			return true;
		}
		return false;
	});

	React.useEffect(() => search.handleKeys(onKey), [search, onKey]);

	if (query == null) {
		return null;
	}
	return createPortal(
		<div
			role="listbox"
			aria-label="Link to page"
			style={{ left: query.left, top: query.top + 4 }}
			className={cn(OVERLAY_SURFACE, 'fixed z-[560] w-72 p-1')}
			onPointerDown={(e) => e.preventDefault()}
		>
			<div className={OVERLAY_LABEL}>Link to page</div>
			{options.map((option, index) => (
				<div
					key={option.path ?? `new:${option.value}`}
					role="option"
					aria-selected={index === active}
					aria-label={option.path == null ? `New page ${option.value}` : baseName(option.path)}
					data-highlighted={index === active ? '' : undefined}
					onPointerMove={() => setHighlight(index)}
					onClick={() => search.pick(option.value)}
					className={OVERLAY_ROW}
				>
					{option.path == null ? <Plus /> : <FileText />}
					<span className="min-w-0 flex-1 truncate">
						{option.path == null ? `New page “${option.value}”` : pageTitle(option.path)}
					</span>
					{option.path != null && parentPath(option.path) !== '' ? (
						<span className="text-muted-foreground-3 max-w-28 truncate text-xs">
							{parentPath(option.path)}
						</span>
					) : null}
				</div>
			))}
			{!options.length ? (
				<p className="text-muted-foreground-2 px-2 py-1.5 text-sm">Type a page name</p>
			) : null}
		</div>,
		document.body
	);
};

/** A link by title, with the folder only when another page has the same title */
function linkValue(path: string, pages: string[]): string {
	const title = baseName(path);
	const isShared = pages.some((other) => other !== path && fold(baseName(other)) === fold(title));
	return isShared ? path.replace(/\.md$/i, '') : title;
}

function fold(text: string): string {
	return text
		.normalize('NFD')
		.replace(/\p{Diacritic}/gu, '')
		.toLowerCase();
}
