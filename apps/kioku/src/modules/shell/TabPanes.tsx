import { useCompute, useFeatureState } from 'feature-react/state';
import { createState } from 'feature-state';
import React from 'react';
import { WindowHeader } from '@/components';
import { PaneShownContext, useIsPaneShown } from '@/hooks';
import { cn } from '@/lib';
import { $markdownPlaces, DatabasePage, markdownPlace, PageView, setMarkdownMode } from '../page';
import { PageModeTabs } from '../source-control';
import { findNode, isModePlace, useWorkspace, type TabsCx, type TTab } from '../workspace';
import { FolderView } from './FolderView';
import { withinBound, withShown } from './kept-tabs';
import { NewTab } from './NewTab';
import { DATABASE_VIEWS, PAGE_VIEWS, PagePane } from './PagePane';
import type { ShellCx } from './ShellCx';
import { Breadcrumb, LockedBadge, PageActions } from './TopBar';

/**
 * The Pages tabs' panes in the tab's card. The tab shown and the few shown before it stay mounted, the others hidden,
 * so switching back to one shows it as it was left, scrolled and with its editor, without reading or drawing it
 * again; see `kept-tabs.ts` for how many. A hidden tab's page stays current, since its `PageCx` hears every write as
 * an open page does, while what it shows reads what changed only once it shows again, and it takes no keys or focus,
 * see `PaneShownContext`. `isShown` is false while the tab's card shows Versions, Settings or a review, which keeps
 * the Pages tabs mounted underneath.
 */
export const TabPanes: React.FC<{ shell: ShellCx; isShown: boolean }> = (props) => {
	const { shell, isShown } = props;
	const workspace = useWorkspace();
	const tabs = useFeatureState(workspace.tabs.$tabs);
	const pageTabs = React.useMemo(
		() => new Map(tabs.list.filter((tab) => !isModePlace(tab.path)).map((tab) => [tab.id, tab])),
		[tabs]
	);
	const shownId = isShown && pageTabs.has(tabs.currentId) ? tabs.currentId : null;
	const [kept, setKept] = React.useState<string[]>([]);
	const ids = React.useMemo(() => new Set(pageTabs.keys()), [pageTabs]);
	const next = withShown(kept, shownId, ids);
	// Set while rendering, so a tab shown for the first time mounts in the same render
	if (next.length !== kept.length || next.some((id, i) => id !== kept[i])) {
		setKept(next);
	}
	const panesRef = React.useRef(new Map<string, HTMLElement>());
	const register = React.useCallback((id: string, element: HTMLElement | null) => {
		if (element == null) {
			panesRef.current.delete(id);
		} else {
			panesRef.current.set(id, element);
		}
	}, []);

	// Once the switch shows, the hidden tabs past the bound unmount
	React.useEffect(() => {
		const timer = window.setTimeout(() => {
			setKept((current) =>
				withinBound(
					current,
					shownId != null && current[0] === shownId,
					(id) => panesRef.current.get(id)?.getElementsByTagName('*').length ?? 0
				)
			);
		}, BOUND_DELAY_MS);
		return () => window.clearTimeout(timer);
	}, [shownId]);

	// In an order no switch or move of tabs changes, their ids': moving a pane's element would lose where it is
	// scrolled and lay it out anew
	return [...next].sort().flatMap((id) => {
		const tab = pageTabs.get(id);
		return tab == null
			? []
			: [<TabPane key={id} shell={shell} tab={tab} isShown={id === shownId} register={register} />];
	});
};

// A hidden pane keeps its layout and isn't drawn, see `useHiddenPlace`
const HIDDEN_PANE = 'invisible';

// How long after a switch the tabs past the bound unmount, so the switch never waits for it
const BOUND_DELAY_MS = 1000;

/**
 * One Pages tab's pane, shown or hidden. While hidden it keeps how far it was scrolled and what had the keys, which it
 * gets back when it shows again. Showing or hiding it renders its frame and what reads `PaneShownContext`, not its
 * page.
 */
const TabPane = React.memo<{
	shell: ShellCx;
	tab: TTab;
	isShown: boolean;
	register: (id: string, element: HTMLElement | null) => void;
}>((props) => {
	const { shell, tab, isShown, register } = props;
	const scrollRef = React.useRef<HTMLDivElement>(null);
	const elementRef = useHiddenPlace(isShown);
	const [shown] = React.useState(() => createState(isShown));
	React.useLayoutEffect(() => shown.set(isShown), [shown, isShown]);
	return (
		<div
			ref={(node) => {
				elementRef.current = node;
				register(tab.id, node);
			}}
			// Out of reach and out of the accessibility tree while hidden: no pointer, keys or focus, and nothing a screen
			// reader or a search of the page by role meets. `display: none` would also lose its layout, see `useHiddenPlace`.
			inert={!isShown}
			aria-hidden={isShown ? undefined : true}
			className={cn('absolute inset-0 flex min-h-0 min-w-0 flex-col', !isShown && HIDDEN_PANE)}
		>
			<PaneShownContext value={shown}>
				<TabPaneBody shell={shell} tabId={tab.id} path={tab.path} scrollRef={scrollRef} />
			</PaneShownContext>
		</div>
	);
});

/** What a Pages tab shows: its page, database, folder or New tab, with its header and page panel */
const TabPaneBody = React.memo<{
	shell: ShellCx;
	tabId: string;
	path: string | null;
	scrollRef: React.RefObject<HTMLDivElement | null>;
}>((props) => {
	const { shell, tabId, path: openPath, scrollRef } = props;
	const workspace = useWorkspace();
	const treeKind = useCompute(
		workspace.tree.$tree,
		(tree) => (openPath == null ? null : (findNode(tree, openPath)?.kind ?? null)),
		[openPath]
	);
	// A database inside a row's folder of subpages isn't in the sidebar's tree, which shows rows in their table, but
	// opens as a database all the same, such as one made by `/database` in a row
	const isNestedDatabase = useCompute(
		workspace.tree.$files,
		() =>
			openPath != null && treeKind == null && workspace.tree.entry(openPath)?.kind === 'database',
		[openPath, treeKind]
	);
	const openKind = isNestedDatabase ? 'database' : treeKind;
	const isDatabase = openKind === 'database';
	const isPage = openKind === 'page' || workspace.tree.isPage(openPath);
	const isFolder = openKind === 'folder';
	const shownPath = isPage || isDatabase || isFolder ? openPath : null;
	const hasPanel = shownPath != null && !isFolder;
	// The side peek covers the header's right end, so its actions there are out of reach, the keys' too, until it closes
	const isUnderPeek = useCompute(workspace.$peek, (peek) => peek?.mode === 'side_peek');
	const place =
		openPath != null && isPage && !isDatabase
			? markdownPlace(tabId, workspace.paths.pageKey(openPath))
			: null;
	const isMarkdownShown = useCompute(
		$markdownPlaces,
		(places) => place != null && places.has(place),
		[place]
	);
	return (
		<>
			<PagePane
				shell={shell}
				pane="tab"
				scrollRef={scrollRef}
				header={
					<WindowHeader
						className="pr-1.5 pl-4"
						trailing={
							shownPath != null && !isFolder ? (
								<div inert={isUnderPeek} className="flex items-center gap-1.5">
									{/* Page or Markdown leads the bar while a page shows its file, as a review's does */}
									{isMarkdownShown && place != null ? (
										<PageModeTabs
											mode="markdown"
											onModeChange={(mode) => setMarkdownMode(place, mode === 'markdown')}
											place="page"
										/>
									) : null}
									<PageActions path={shownPath} shell={shell} />
								</div>
							) : null
						}
					>
						{shownPath != null ? (
							<>
								<Breadcrumb path={shownPath} />
								<LockedBadge path={shownPath} />
							</>
						) : null}
					</WindowHeader>
				}
				panel={
					hasPanel && shownPath != null
						? { path: shownPath, views: isDatabase ? DATABASE_VIEWS : PAGE_VIEWS }
						: null
				}
				isPage={isPage && !isDatabase && !isFolder}
			>
				{(panel) =>
					isDatabase && openPath != null ? (
						<DatabasePage key={openPath} folder={openPath} panel={panel} />
					) : isFolder && openPath != null ? (
						<FolderView key={openPath} folder={openPath} />
					) : isPage && openPath != null ? (
						<PageView
							// Kept as the page's title renames it, so typing goes on in the same editor
							key={workspace.paths.pageKey(openPath)}
							path={openPath}
							markdownPlace={markdownPlace(tabId, workspace.paths.pageKey(openPath))}
							panel={panel}
						/>
					) : (
						<NewTab shell={shell} />
					)
				}
			</PagePane>
			{/* After the pane, so its effects find the pane's scroll area */}
			<ReturnScroll
				scrollRef={scrollRef}
				// By who the page is, which a rename keeps, so renaming it never scrolls it
				shown={shownPath == null ? null : workspace.paths.pageKey(shownPath)}
			/>
		</>
	);
});

/** `useReturnScroll` for the pane around, a part of its own, so showing or hiding the pane renders only it */
const ReturnScroll: React.FC<{
	scrollRef: React.RefObject<HTMLElement | null>;
	shown: string | null;
}> = (props) => {
	const workspace = useWorkspace();
	const isShown = useIsPaneShown();
	useReturnScroll(props.scrollRef, workspace.tabs, props.shown, isShown);
	return null;
};

/**
 * Keeps a hidden pane as it was laid out, so it shows again without being laid out anew: at the size it had, which
 * the tab's card changing size, such as for the side peek or the sidebar, then doesn't lay it out again while it is
 * hidden; with where it was scrolled; and with what had the keys in it, which it gets back as it shows again. Answers
 * the ref for the pane's element.
 */
function useHiddenPlace(isShown: boolean): React.RefObject<HTMLElement | null> {
	const elementRef = React.useRef<HTMLElement | null>(null);
	const placeRef = React.useRef<{ width: number; height: number; focus: HTMLElement | null }>({
		width: 0,
		height: 0,
		focus: null
	});

	React.useEffect(() => {
		const pane = elementRef.current;
		if (!isShown || pane == null) {
			return;
		}
		const keepFocus = (e: FocusEvent): void =>
			void (placeRef.current.focus = e.target instanceof HTMLElement ? e.target : null);
		const observer = new ResizeObserver(([entry]) => {
			if (entry != null) {
				placeRef.current.width = entry.contentRect.width;
				placeRef.current.height = entry.contentRect.height;
			}
		});
		observer.observe(pane);
		pane.addEventListener('focusin', keepFocus);
		return () => {
			observer.disconnect();
			pane.removeEventListener('focusin', keepFocus);
		};
	}, [isShown]);

	React.useLayoutEffect(() => {
		const pane = elementRef.current;
		if (pane == null) {
			return;
		}
		if (!isShown) {
			pane.style.width = `${String(placeRef.current.width)}px`;
			pane.style.height = `${String(placeRef.current.height)}px`;
			return;
		}
		pane.style.removeProperty('width');
		pane.style.removeProperty('height');
		const { focus } = placeRef.current;
		// Only what still had the keys when the tab was left, not a field the switch itself moved them out of
		if (focus?.isConnected === true && pane.contains(focus) && document.activeElement !== focus) {
			focus.focus({ preventScroll: true });
		}
	}, [isShown]);
	return elementRef;
}

/**
 * Keeps how far each page of the tab is scrolled, and scrolls a page Back or Forward returned to where it was left,
 * as Notion does; a page opened another way starts at its top. The page reads its file and draws its blocks after it
 * shows, so the offset is set again each frame as the page grows, until it holds or the person scrolls. `shown` is
 * the page shown, by its key; a tab shown again keeps its own place, see `useHiddenPlace`.
 */
function useReturnScroll(
	ref: React.RefObject<HTMLElement | null>,
	tabs: TabsCx,
	shown: string | null,
	isShown: boolean
): void {
	React.useEffect(() => {
		const element = ref.current;
		if (element == null || !isShown) {
			return;
		}
		const keep = (): void => tabs.keepScroll(element.scrollTop);
		element.addEventListener('scroll', keep, { passive: true });
		return () => element.removeEventListener('scroll', keep);
	}, [ref, tabs, isShown]);

	React.useLayoutEffect(() => {
		const element = ref.current;
		if (element == null || shown == null) {
			return;
		}
		const top = tabs.takeReturnScroll();
		if (top == null) {
			element.scrollTop = 0;
			return;
		}
		const until = performance.now() + RETURN_SCROLL_MS;
		let frame = 0;
		const listening = new AbortController();
		const stop = (): void => {
			window.cancelAnimationFrame(frame);
			listening.abort();
		};
		// Each frame until the page is tall enough to hold the offset
		const apply = (): void => {
			element.scrollTop = top;
			if (Math.abs(element.scrollTop - top) < 1 || performance.now() > until) {
				stop();
			} else {
				frame = window.requestAnimationFrame(apply);
			}
		};
		for (const type of PERSON_SCROLLS) {
			element.addEventListener(type, stop, { passive: true, signal: listening.signal });
		}
		apply();
		return stop;
		// Only as the shown page changes, not as the tab shows again, which keeps its own place
	}, [ref, tabs, shown]);
}

// How long a page returned to may take to grow to where it was scrolled
const RETURN_SCROLL_MS = 3000;
// What the person does to scroll, which ends putting the page back where it was
const PERSON_SCROLLS = ['wheel', 'touchmove', 'keydown', 'pointerdown'] as const;
