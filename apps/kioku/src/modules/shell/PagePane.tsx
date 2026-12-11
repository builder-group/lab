import { useFeatureState } from 'feature-react/state';
import React from 'react';
import {
	FloatingBarHost,
	InfoIcon,
	Tab,
	TableOfContentsIcon,
	TabTrack,
	Tooltip
} from '@/components';
import { cn } from '@/lib';
import type { TPagePanelSlot, TPagePanelView } from '../page';
import { useWorkspace } from '../workspace';
import { PAGE_PANEL_WIDTH } from './PagePanelCx';
import type { ShellCx } from './ShellCx';
import {
	PAGE_BESIDE_SURFACE,
	PEEK_BESIDE_PANEL,
	sideWidth,
	useSideWidth,
	type TPanelPane
} from './side-placement';
import { SideSurface, SideSurfaceBar, type TSideResize } from './SideSurface';

/**
 * A pane that shows a page, a database or anything else a tab or a peek holds: its header across the top, then the
 * page, scrolling, with its own page panel on its right while it shows, see `PagePanelCx.isShown`. The tab's card and a
 * peek are each one, so the panel looks and behaves the same in both. The panel is a side surface, docked as part of the
 * pane behind a separator, the pane's full height beside the header and the page, which narrows beside it, as Notion's
 * does. The page renders the panel's body into the slot `children` gets. Beside a side peek, the tab's page lays out
 * by `BESIDE_PEEK_LAYOUT`, and its header runs on under the peek, which covers its right end with its own bar.
 */
export const PagePane: React.FC<TPagePaneProps> = (props) => {
	const { shell, pane, header, panel, isPage = false, scrollRef, children } = props;
	const workspace = useWorkspace();
	const state = useFeatureState(shell.pagePanel.$state);
	// What `isShown` reads besides the panel's state: whether a peek is open
	const peek = useFeatureState(workspace.$peek);
	const historyFocus = useFeatureState(shell.pagePanel.$historyFocus);
	const [slot, setSlot] = React.useState<HTMLElement | null>(null);
	const [frame, setFrame] = React.useState<HTMLDivElement | null>(null);
	const [scroller, setScroller] = React.useState<HTMLDivElement | null>(null);
	// Beside the panel, a tab's page keeps its header's actions in view, and a peek's its bar's controls
	const reserve = pane === 'peek' ? PEEK_BESIDE_PANEL : PAGE_BESIDE_SURFACE;
	const fit = React.useCallback(
		(paneWidth: number) => sideWidth(paneWidth, state.width, reserve),
		[state.width, reserve]
	);
	const width = useSideWidth(frame, fit);
	const isShown = panel != null && shell.pagePanel.isShown(pane);
	const isUnderPeek = pane === 'tab' && peek?.mode === 'side_peek';
	const isBesidePeek = isPage && isUnderPeek;
	// Under a side peek, the tab's header keeps the card's whole width and runs on under the peek, as Notion's top bar
	// does, so the peek's bar is the one toolbar at the top right rather than a second one beside the page's
	const card = isUnderPeek ? (frame?.closest<HTMLElement>('[data-slot="card"]') ?? null) : null;
	const cardWidth = useSideWidth(card, wholeWidth);
	// A database has Info alone
	const view = panel?.views.includes(state.view) === true ? state.view : 'info';
	const resize = React.useMemo(() => panelResize(shell), [shell]);
	const paneState = React.useMemo<TPanePanelState>(
		() => ({ pane, isOffered: panel != null, isShown }),
		[pane, panel, isShown]
	);

	useScrollBarsRedrawn(scroller, isBesidePeek);

	// The panel's body, Info or Contents, renders once its frame is moving and stays while it eases shut, so drawing
	// the body never holds the first frame of the motion, as `SideSurface`'s width starts with the key
	const isBodyShown = React.useDeferredValue(isShown);
	const slotValue: TPagePanelSlot | null =
		isBodyShown && panel != null && slot != null
			? {
					element: slot,
					view,
					historyFocus: historyFocus.path === panel.path ? historyFocus.count : 0
				}
			: null;
	return (
		// A grid: the header and the page in the first column, and the panel in the second
		<div
			ref={setFrame}
			className="relative grid min-h-0 min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] grid-rows-[auto_minmax(0,1fr)]"
		>
			<div
				style={isUnderPeek && Number.isFinite(cardWidth) ? { width: cardWidth } : undefined}
				className="col-start-1 row-start-1 min-w-0"
			>
				<PanePanelContext value={paneState}>{header}</PanePanelContext>
			</div>
			{/* Floating bars, such as a version's or selected rows', show at the page's foot */}
			<FloatingBarHost
				scrollerOf={pageScrollOf}
				className="col-start-1 row-start-2 flex min-h-0 min-w-0 flex-col"
			>
				<div
					ref={(element) => {
						setScroller(element);
						if (scrollRef != null) {
							scrollRef.current = element;
						}
					}}
					data-page-scroll
					className={cn(
						'relative min-h-0 flex-1 overflow-auto',
						// Where macOS always shows scroll bars, as with a mouse, the bar's room is kept, so a page that grows past the
						// window doesn't move its column; bars over the page take none
						isBesidePeek ? 'scrollbar-x' : '[scrollbar-gutter:stable]'
					)}
				>
					{/* The page's layout, a size container, so what the page sizes by its width, such as a full-width page's
					margins or a database's table running to the pane's right padding, follows the width it lays out at */}
					<div data-page-layout className={cn('@container', isBesidePeek && BESIDE_PEEK_LAYOUT)}>
						{children(slotValue)}
					</div>
				</div>
			</FloatingBarHost>
			{panel != null ? (
				<SideSurface
					label="Page panel"
					isShown={isShown}
					width={width}
					resize={resize}
					onClose={() => shell.pagePanel.hide(pane)}
					closeShortcut="⇧⌘I"
					// Its own column, the pane's full height
					className="col-start-2 row-span-2 row-start-1"
				>
					<SideSurfaceBar>
						{/* Icon and word on a track: two icons alone didn't say what they held */}
						<TabTrack>
							{VIEWS.filter((v) => panel.views.includes(v.view)).map((v) => (
								<Tooltip key={v.view} content={v.hint}>
									<Tab
										isCurrent={v.view === view}
										aria-pressed={v.view === view}
										onClick={() => shell.pagePanel.show(v.view, pane)}
									>
										<v.icon />
										{v.label}
									</Tab>
								</Tooltip>
							))}
						</TabTrack>
					</SideSurfaceBar>
					<div ref={setSlot} data-page-panel-body className="min-h-0 flex-1 overflow-y-auto px-2" />
				</SideSurface>
			) : null}
		</div>
	);
};

// A pane's whole inner width, for `useSideWidth` to follow
const wholeWidth = (width: number): number => width;

/**
 * Draws the scroll bars of `scroller` anew as `style` changes, so its new bars show. WebKit keeps the bars an element
 * was first drawn with: a tall page that only got `scrollbar-x` as a side peek opened kept its overlay bars, with no
 * room for the sideways bar, until something drew it anew. Hiding its overflow for a moment makes them anew and keeps
 * where it is scrolled. Styling the tab's bars from its first paint instead would reserve room for the bar down every
 * tall page's side and move its column.
 */
function useScrollBarsRedrawn(scroller: HTMLElement | null, style: unknown): void {
	React.useLayoutEffect(() => {
		if (scroller == null) {
			return;
		}
		scroller.style.setProperty('overflow', 'hidden');
		void scroller.offsetWidth;
		scroller.style.removeProperty('overflow');
	}, [scroller, style]);
}

/**
 * How the tab's page lays out beside a side peek, as Notion's does: it narrows with the room the peek leaves, down to a
 * normal page's width, `--w-page-column`, its column with its padding, and below that the page's one scroll area
 * scrolls sideways as well as down, as Notion's does, under a scroll bar that keeps its room and shows under the
 * pointer, as a wide board's does, so the part cut at the peek's edge can be reached, with the bar down its side at the
 * edge in view. A full-width page keeps that width too, where Notion keeps its whole width hidden behind the peek. Its
 * columns, tables and callouts then never squash. A database's own page narrows as it does elsewhere, since its views
 * scroll sideways themselves, one scroll for each thing; the page panel, a narrow window and the peeks' own pages
 * narrow as Notion's do.
 */
const BESIDE_PEEK_LAYOUT = 'min-w-(--w-page-column)';

/** The panel's edge resizes the one width kept on the device, which every pane's panel shares */
function panelResize(shell: ShellCx): TSideResize {
	return {
		label: 'Resize page panel',
		min: PAGE_PANEL_WIDTH.min,
		max: PAGE_PANEL_WIDTH.max,
		onResize: (next) => shell.pagePanel.resize(next),
		onResizeEnd: (next) => {
			shell.pagePanel.resize(next);
			shell.pagePanel.saveWidth();
		}
	};
}

interface TPagePaneProps {
	shell: ShellCx;
	/** Which pane it is, whose own page panel it shows */
	pane: TPanelPane;
	/** The 44px bar on top: the tab's breadcrumb and actions, or the peek's */
	header: React.ReactNode;
	/** The page or database the pane's panel is for, `null` where the pane shows neither, such as a folder or a new tab */
	panel: TPanePanel | null;
	/** Whether it shows a page, rather than a database's own page or anything else, see `BESIDE_PEEK_LAYOUT` */
	isPage?: boolean;
	/** The page's scroll area, for a tab to keep how far each page is scrolled */
	scrollRef?: React.RefObject<HTMLDivElement | null>;
	/** The page, given the panel's slot to render the panel's body into while it shows */
	children: (slot: TPagePanelSlot | null) => React.ReactNode;
}

export interface TPanePanel {
	path: string;
	/** Info and Contents for a page, Info for a database, which has no headings */
	views: readonly TPagePanelView[];
}

interface TPanePanelState {
	/** Which pane it is, whose panel its header's Page info opens and closes */
	pane: TPanelPane;
	/** Whether the pane offers the panel, so its header has Page info */
	isOffered: boolean;
	/** Whether the pane's panel shows, so its Page info shows as pressed */
	isShown: boolean;
}

const PanePanelContext = React.createContext<TPanePanelState>({
	pane: 'tab',
	isOffered: false,
	isShown: false
});

/** Whether the pane around a header's control offers the page panel, and whether the panel shows there */
export function usePanePanel(): TPanePanelState {
	return React.use(PanePanelContext);
}

export const PAGE_VIEWS: readonly TPagePanelView[] = ['info', 'contents'];
export const DATABASE_VIEWS: readonly TPagePanelView[] = ['info'];

const VIEWS: { view: TPagePanelView; label: string; hint: string; icon: React.FC }[] = [
	{ view: 'info', label: 'Info', hint: 'Properties, links and history', icon: InfoIcon },
	{ view: 'contents', label: 'Contents', hint: "The page's headings", icon: TableOfContentsIcon }
];

// The page's own scroll, which keeps the caret above a floating bar
function pageScrollOf(node: Element): Element | null {
	return node.closest('[data-page-scroll]');
}
