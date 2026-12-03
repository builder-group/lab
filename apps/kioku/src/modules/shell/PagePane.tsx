import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { Button, FloatingBarHost, InfoIcon, TableOfContentsIcon, Tooltip } from '@/components';
import type { TPagePanelSlot, TPagePanelView } from '../page';
import { useWorkspace } from '../workspace';
import { PAGE_PANEL_WIDTH, type ShellCx } from './ShellCx';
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
 * page, scrolling, with its own page panel on its right while it shows, see `ShellCx.showsPanel`. The tab's card and a
 * peek are each one, so the panel looks and behaves the same in both. The panel is a side surface, docked as part of the
 * pane behind a separator, the pane's full height beside the header and the page, which narrows beside it, as Notion's
 * does. The page renders the panel's body into the slot `children` gets. Beside a side peek, the tab's page keeps its
 * column and scrolls sideways once its card is narrower, as Notion's does, rather than wrapping its text to a strip.
 */
export const PagePane: React.FC<TPagePaneProps> = (props) => {
	const { shell, pane, header, panel, scrollRef, children } = props;
	const workspace = useWorkspace();
	const state = useFeatureState(shell.$pagePanel);
	// What `showsPanel` reads besides the panel's state: whether a peek is open
	const peek = useFeatureState(workspace.$peek);
	const historyFocus = useFeatureState(shell.$historyFocus);
	const [slot, setSlot] = React.useState<HTMLElement | null>(null);
	const [frame, setFrame] = React.useState<HTMLDivElement | null>(null);
	// Beside the panel, a tab's page keeps its header's actions in view, and a peek's its bar's controls
	const reserve = pane === 'peek' ? PEEK_BESIDE_PANEL : PAGE_BESIDE_SURFACE;
	const fit = React.useCallback(
		(paneWidth: number) => sideWidth(paneWidth, state.width, reserve),
		[state.width, reserve]
	);
	const width = useSideWidth(frame, fit);
	const isShown = panel != null && shell.showsPanel(pane);
	// A database has Info alone
	const view = panel?.views.includes(state.view) === true ? state.view : 'info';
	const resize = React.useMemo(() => panelResize(shell), [shell]);
	const paneState = React.useMemo<TPanePanelState>(
		() => ({ pane, isOffered: panel != null, isShown }),
		[pane, panel, isShown]
	);

	const slotValue: TPagePanelSlot | null =
		isShown && slot != null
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
			data-beside-peek={pane === 'tab' && peek?.mode === 'side_peek' ? '' : undefined}
			className="group/pane relative grid min-h-0 min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] grid-rows-[auto_minmax(0,1fr)]"
		>
			<div className="col-start-1 row-start-1 min-w-0">
				<PanePanelContext value={paneState}>{header}</PanePanelContext>
			</div>
			{/* Floating bars, such as a version's or selected rows', show at the page's foot */}
			<FloatingBarHost className="col-start-1 row-start-2 flex min-h-0 min-w-0 flex-col">
				<div
					ref={scrollRef}
					data-page-scroll
					// A size container, so a database's table can run to the pane's right padding
					className="@container relative min-h-0 flex-1 overflow-y-auto"
				>
					{children(slotValue)}
				</div>
			</FloatingBarHost>
			{panel != null ? (
				<SideSurface
					label="Page panel"
					kind="panel"
					isShown={isShown}
					width={width}
					resize={resize}
					onClose={() => shell.hidePagePanel(pane)}
					closeShortcut="⇧⌘I"
					// Its own column, the pane's full height
					className="col-start-2 row-span-2 row-start-1"
				>
					<SideSurfaceBar>
						{/* Icon and word, as segmented tabs: two icons alone didn't say what they held */}
						{VIEWS.filter((v) => panel.views.includes(v.view)).map((v) => (
							<Tooltip key={v.view} content={v.hint}>
								<Button
									variant="ghost"
									size="sm"
									data-selected={v.view === view ? '' : undefined}
									aria-pressed={v.view === view}
									onClick={() => shell.showPagePanel(v.view, pane)}
									className="text-muted gap-1.5 text-sm"
								>
									<v.icon />
									{v.label}
								</Button>
							</Tooltip>
						))}
					</SideSurfaceBar>
					<div ref={setSlot} data-page-panel-body className="min-h-0 flex-1 overflow-y-auto px-2" />
				</SideSurface>
			) : null}
		</div>
	);
};

/** The panel's edge resizes the one width kept on the device, which every pane's panel shares */
function panelResize(shell: ShellCx): TSideResize {
	return {
		label: 'Resize page panel',
		min: PAGE_PANEL_WIDTH.min,
		max: PAGE_PANEL_WIDTH.max,
		onResize: (next) => shell.resizePagePanel(next),
		onResizeEnd: (next) => {
			shell.resizePagePanel(next);
			shell.savePagePanelWidth();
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
