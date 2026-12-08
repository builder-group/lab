import React from 'react';
import { Tab, TabTrack, Tooltip } from '@/components';

/** How a page's text shows: as the page reads, or as its file's Markdown */
export type TPageMode = 'page' | 'markdown';

/**
 * Page or Markdown, the one control for how a page's text shows, wherever it can switch: a page tab in Markdown mode,
 * and a review of a page in Changes and History. It switches what is shown, so it is a row of `Tab`s on a track, in
 * the pane's bar before its other controls, where a change of the content's width below can't move it. ⇧⌘\ switches
 * it wherever it is, and the tab that isn't current names the key in its tooltip, so the key is learned: in a page tab
 * through the page's Markdown mode, which ⇧⌘\ flips with or without these tabs showing, and in a review through
 * `toggleShownReviewMode`. ← and → move between the two, as in every tab row.
 */
export const PageModeTabs: React.FC<TPageModeTabsProps> = (props) => {
	const { mode, onModeChange, place } = props;
	const tabsRef = React.useRef(new Map<TPageMode, HTMLButtonElement>());
	// Reads the mode as it is when the key comes
	const flipMode = React.useEffectEvent(() => onModeChange(mode === 'page' ? 'markdown' : 'page'));
	React.useEffect(() => {
		if (place !== 'review') {
			return undefined;
		}
		const flip = (): void => flipMode();
		shownInReviews.add(flip);
		return () => {
			shownInReviews.delete(flip);
		};
	}, [place]);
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
					<Tooltip key={item.mode} content={item.hint[place]} shortcut={PAGE_MODE_SHORTCUT}>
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
	/** Where it sits: a page tab, whose Markdown is edited, or a review, which only shows it */
	place: 'page' | 'review';
}

/** The key that switches Page and Markdown, the native menu's */
export const PAGE_MODE_SHORTCUT = '⇧⌘\\';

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
	{ mode: 'page', label: 'Page', hint: { page: 'Edit as page', review: 'Show as page' } },
	{
		mode: 'markdown',
		label: 'Markdown',
		hint: { page: 'Edit as Markdown', review: 'Show as Markdown' }
	}
] as const satisfies readonly {
	mode: TPageMode;
	label: string;
	hint: Record<TPageModeTabsProps['place'], string>;
}[];
