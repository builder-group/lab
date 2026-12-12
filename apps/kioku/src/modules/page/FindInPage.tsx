import React from 'react';
import {
	ChevronDownIcon,
	ChevronUpIcon,
	IconButton,
	PopupSurface,
	SearchField,
	XIcon
} from '@/components';
import { useWhileShown } from '@/hooks';
import { focusInPlace, isComposingKey } from '@/lib';
import { findRanges } from './find-ranges';

/**
 * Find in page, Notion's ⌘F in the Mac's parts: a search field on the floating surface over the page's top right, as
 * Notion places it rather than Safari's bar across the page, so the page never moves as it opens. It marks every match
 * in the page's text and steps through them, Enter to the next and ⇧Enter to the one before. Matches are marked with
 * CSS highlights, so the editor and its document are never touched, and found again as the page changes. Text in a
 * closed toggle isn't found. Escape closes it and gives the caret back to where it was.
 */
export const FindInPage: React.FC<TFindInPageProps> = (props) => {
	const { root, onClose } = props;
	const [query, setQuery] = React.useState('');
	const [ranges, setRanges] = React.useState<Range[]>([]);
	const [current, setCurrent] = React.useState(0);
	const queryRef = React.useRef(query);
	const inputRef = React.useRef<HTMLInputElement>(null);
	// Where the caret was when the bar opened, given back as it closes
	const [returnTo] = React.useState(() => document.activeElement as HTMLElement | null);

	// Finds again as the page's text changes, such as typing elsewhere, a toggle opening or an agent's write
	React.useEffect(() => {
		let timer = 0;
		const observer = new MutationObserver(() => {
			window.clearTimeout(timer);
			timer = window.setTimeout(() => setRanges(findRanges(root, queryRef.current)), 150);
		});
		observer.observe(root, {
			subtree: true,
			childList: true,
			characterData: true,
			attributeFilter: ['data-open', 'hidden']
		});
		return () => {
			observer.disconnect();
			window.clearTimeout(timer);
		};
	}, [root]);

	// ⌘F while the bar is open, such as from the page's text, goes back to its field with what was typed selected; not
	// in a tab kept hidden
	useWhileShown(() => {
		const onKeyDown = (e: KeyboardEvent): void => {
			if (e.metaKey && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'f') {
				e.preventDefault();
				inputRef.current?.focus();
				inputRef.current?.select();
			}
		};
		window.addEventListener('keydown', onKeyDown, true);
		return () => window.removeEventListener('keydown', onKeyDown, true);
	}, []);

	const index = ranges.length > 0 ? Math.min(current, ranges.length - 1) : 0;

	// Marks every match, the current one apart
	React.useEffect(() => {
		const highlights = highlightRegistry();
		if (highlights == null) {
			return;
		}
		const shown = ranges[index];
		highlights.set(ALL, new Highlight(...ranges.filter((r) => r !== shown)));
		highlights.set(CURRENT, new Highlight(...(shown != null ? [shown] : [])));
		return () => {
			highlights.delete(ALL);
			highlights.delete(CURRENT);
		};
	}, [ranges, index]);

	const step = (by: number): void => {
		if (!ranges.length) {
			return;
		}
		const next = (index + by + ranges.length) % ranges.length;
		setCurrent(next);
		scrollToRange(ranges[next]);
	};

	const close = (): void => {
		onClose();
		if (returnTo != null) {
			focusInPlace(returnTo);
		}
	};

	return (
		<PopupSurface
			role="search"
			aria-label="Find in page"
			className="flex w-(--w-menu-xl) items-center gap-0.5 p-(--menu-inset)"
		>
			<SearchField
				ref={inputRef}
				autoFocus
				value={query}
				placeholder="Find in page"
				aria-label="Find in page"
				onChange={(e) => {
					const next = e.target.value;
					const found = findRanges(root, next);
					queryRef.current = next;
					setQuery(next);
					setRanges(found);
					setCurrent(0);
					// The first match comes into view as it is found
					scrollToRange(found[0]);
				}}
				onKeyDown={(e) => {
					if (isComposingKey(e)) {
						return;
					}
					if (e.key === 'Enter') {
						e.preventDefault();
						step(e.shiftKey ? -1 : 1);
					} else if (e.key === 'Escape') {
						e.preventDefault();
						e.stopPropagation();
						close();
					}
				}}
				className="min-w-0 flex-1"
			/>
			<span
				aria-live="polite"
				className="text-subtle shrink-0 px-1.5 text-xs whitespace-nowrap tabular-nums empty:hidden"
			>
				{query === '' ? '' : ranges.length > 0 ? `${index + 1}/${ranges.length}` : 'No results'}
			</span>
			<IconButton
				label="Previous match"
				shortcut="⇧↵"
				isDisabled={!ranges.length}
				onClick={() => step(-1)}
			>
				<ChevronUpIcon />
			</IconButton>
			<IconButton
				label="Next match"
				shortcut="↵"
				isDisabled={!ranges.length}
				onClick={() => step(1)}
			>
				<ChevronDownIcon />
			</IconButton>
			<IconButton label="Close" shortcut="Esc" onClick={close}>
				<XIcon />
			</IconButton>
		</PopupSurface>
	);
};

interface TFindInPageProps {
	/** The page's content, whose text is searched */
	root: HTMLElement;
	onClose: () => void;
}

// The names `::highlight()` in styles.css paints
const ALL = 'kioku-find';
const CURRENT = 'kioku-find-current';

/** The window's highlights, `null` in a browser without the CSS Custom Highlight API */
function highlightRegistry(): HighlightRegistry | null {
	return typeof CSS !== 'undefined' && 'highlights' in CSS ? CSS.highlights : null;
}

/** Scrolls the page so the match shows, centered, unless it is in view already */
function scrollToRange(range: Range | undefined): void {
	const element =
		range?.startContainer instanceof Element
			? range.startContainer
			: (range?.startContainer.parentElement ?? null);
	if (range == null || element == null) {
		return;
	}
	const rect = range.getBoundingClientRect();
	const isInView = rect.top >= 80 && rect.bottom <= window.innerHeight - 40;
	if (!isInView) {
		element.scrollIntoView({ block: 'center', inline: 'nearest' });
	}
}
