import React from 'react';
import { Tab, Tooltip } from '@/components';

/** How a page's text shows: as the page reads, or as its file's Markdown */
export type TPageMode = 'page' | 'markdown';

/**
 * Page or Markdown, the one control for how a page's text shows, wherever it can switch: a page tab in Markdown mode,
 * and a review of a page in Changes and History. It switches what is shown, so it is a row of `Tab`s on the line a
 * database's view tabs sit on, the first thing in the content's column, above what it switches, as a code host's
 * Preview and Code. With `shortcut`, the tab that isn't current names it in its tooltip, so the key is learned.
 * ← and → move between the two, as in every tab row.
 */
export const PageModeTabs: React.FC<TPageModeTabsProps> = (props) => {
	const { mode, onModeChange, shortcut } = props;
	const tabsRef = React.useRef(new Map<TPageMode, HTMLButtonElement>());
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
		<div
			role="tablist"
			aria-label="Show as"
			data-page-mode-tabs=""
			className="border-separator flex h-10 shrink-0 items-center gap-0.5 border-b-[0.5px]"
			onKeyDown={onKeyDown}
		>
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
				return shortcut != null && !isCurrent ? (
					<Tooltip key={item.mode} content={item.hint} shortcut={shortcut}>
						{tab}
					</Tooltip>
				) : (
					tab
				);
			})}
		</div>
	);
};

interface TPageModeTabsProps {
	mode: TPageMode;
	onModeChange: (mode: TPageMode) => void;
	/** The key that switches it, where one does, such as a page tab's ⇧⌘\ */
	shortcut?: string;
}

const MODES = [
	{ mode: 'page', label: 'Page', hint: 'Edit as page' },
	{ mode: 'markdown', label: 'Markdown', hint: 'Edit as Markdown' }
] as const satisfies readonly { mode: TPageMode; label: string; hint: string }[];
