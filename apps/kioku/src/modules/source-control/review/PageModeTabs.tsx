import React from 'react';
import { Tab, TabTrack, Tooltip } from '@/components';

/** How a page's text shows: as the page reads, or as its file's Markdown */
export type TPageMode = 'page' | 'markdown';

/**
 * Page or Markdown in a review of a page in Changes and History: comparing a change two ways is a review tool, so the
 * review's bar keeps the switch, where a page tab has none and leaves Markdown mode to its ⋯ and ⇧⌘\. It switches
 * what is shown, so it is a row of `Tab`s on a track, in the bar before its other controls, where a change of the
 * content's width below can't move it. ⇧⌘\ switches it, `toggleShownReviewMode`, and the tab that isn't current names
 * the key in its tooltip, so the key is learned. ← and → move between the two, as in every tab row.
 */
export const PageModeTabs: React.FC<TPageModeTabsProps> = (props) => {
	const { mode, onModeChange } = props;
	const tabsRef = React.useRef(new Map<TPageMode, HTMLButtonElement>());
	// Reads the mode as it is when the key comes
	const flipMode = React.useEffectEvent(() => onModeChange(mode === 'page' ? 'markdown' : 'page'));
	React.useEffect(() => {
		const flip = (): void => flipMode();
		shownInReviews.add(flip);
		return () => {
			shownInReviews.delete(flip);
		};
	}, []);
	const onKeyDown = (e: React.KeyboardEvent): void => {
		if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') {
			return;
		}
		e.preventDefault();
		const next = MODES[e.key === 'ArrowRight' ? 1 : 0].mode;
		if (next !== mode) {
			onModeChange(next);
		}
		tabsRef.current.get(next)?.focus();
	};
	return (
		<TabTrack role="tablist" aria-label="Show as" data-page-mode-tabs="" onKeyDown={onKeyDown}>
			{MODES.map((item) => {
				const isCurrent = item.mode === mode;
				const tab = (
					<Tab
						key={item.mode}
						ref={(element: HTMLButtonElement | null) => {
							if (element == null) {
								tabsRef.current.delete(item.mode);
							} else {
								tabsRef.current.set(item.mode, element);
							}
						}}
						role="tab"
						isCurrent={isCurrent}
						aria-selected={isCurrent}
						tabIndex={isCurrent ? 0 : -1}
						onClick={() => !isCurrent && onModeChange(item.mode)}
					>
						{item.label}
					</Tab>
				);
				return isCurrent ? (
					tab
				) : (
					<Tooltip key={item.mode} content={item.hint} shortcut={PAGE_MODE_SHORTCUT}>
						{tab}
					</Tooltip>
				);
			})}
		</TabTrack>
	);
};

interface TPageModeTabsProps {
	mode: TPageMode;
	onModeChange: (mode: TPageMode) => void;
}

/** The key that switches Page and Markdown, the native menu's */
const PAGE_MODE_SHORTCUT = '⇧⌘\\';

/**
 * Switches the review shown between Page and Markdown, as ⇧⌘\ does there. Only the current tab's review is mounted,
 * so a review that shows the tabs is the one in front; one without them, such as a version's overview, has nothing
 * to switch.
 */
export function toggleShownReviewMode(): void {
	[...shownInReviews].at(-1)?.();
}

// The tabs a review shows, each as its switch, while they are mounted
const shownInReviews = new Set<() => void>();

const MODES = [
	{ mode: 'page', label: 'Page', hint: 'Show as page' },
	{ mode: 'markdown', label: 'Markdown', hint: 'Show as Markdown' }
] as const satisfies readonly { mode: TPageMode; label: string; hint: string }[];
