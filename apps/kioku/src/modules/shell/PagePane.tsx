import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { Button, FloatingBarHost, InfoIcon, TableOfContentsIcon, Tooltip } from '@/components';
import type { TPagePanelSlot, TPagePanelView } from '../page';
import { PAGE_PANEL_WIDTH, type ShellCx } from './ShellCx';
import {
	FLOATING_INSET,
	pageColumnWidth,
	sideForm,
	sidePlacement,
	useSideFit,
	type TSideFit
} from './side-placement';
import { SideSurface, SideSurfaceBar, type TSideResize } from './SideSurface';

/**
 * A pane that shows a page, a database or anything else a tab or a peek holds: its header across the top, then the
 * page, scrolling, with the page panel on its right while `panel` shows. The tab's card and a peek are each one, so the
 * panel looks and behaves the same in both. The panel is a side surface, placed by the side surfaces' one rule,
 * `sidePlacement`, against the pane's own page: docked, it is part of the pane behind a separator, the pane's full
 * height beside the header and the page; floating, it is a card over the page's right edge below the header, never
 * over the header's controls. The page renders the panel's body into the slot `children` gets.
 */
export const PagePane: React.FC<TPagePaneProps> = (props) => {
	const { shell, header, panel, scrollRef, children } = props;
	const state = useFeatureState(shell.$pagePanel);
	const historyFocus = useFeatureState(shell.$historyFocus);
	const [slot, setSlot] = React.useState<HTMLElement | null>(null);
	const [pane, setPane] = React.useState<HTMLDivElement | null>(null);
	const { placement, width } = useSideFit(pane, state.width, panelFit);
	const isShown = panel != null && panel.isShown && state.isOpen;
	// A database has Info alone
	const view = panel?.views.includes(state.view) === true ? state.view : 'info';
	const form = sideForm('panel', placement);
	const resize = React.useMemo(() => panelResize(shell), [shell]);
	const paneState = React.useMemo<TPanePanelState>(
		() => ({ isOffered: panel != null, isShown }),
		[panel, isShown]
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
		// A grid, so the one panel moves between its places without mounting anew: the header and the page in the
		// first column, and the panel in the second where it docks, or over the page where it floats
		<div
			ref={setPane}
			className="relative grid min-h-0 min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] grid-rows-[auto_minmax(0,1fr)]"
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
					form={form}
					isShown={isShown}
					width={width}
					resize={resize}
					onClose={() => shell.hidePagePanel()}
					closeShortcut="⇧⌘I"
					// Docked, its own column the pane's full height; floating, over the pane by its frame
					className={form === 'inset' ? 'col-start-2 row-span-2 row-start-1' : undefined}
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
									onClick={() => shell.showPagePanel(v.view)}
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

/** The panel's place in a pane `paneWidth` wide, at its own width where it docks, inside the pane where it floats */
function panelFit(paneWidth: number, panelWidth: number): TSideFit {
	const placement = sidePlacement(paneWidth, pageColumnWidth(), panelWidth);
	return {
		placement,
		width:
			placement === 'docked'
				? panelWidth
				: Math.max(0, Math.min(panelWidth, paneWidth - 2 * FLOATING_INSET))
	};
}

/** The panel's edge resizes the one width kept on the device, wherever it shows */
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
	/** The 44px bar on top: the tab's breadcrumb and actions, or the peek's */
	header: React.ReactNode;
	/**
	 * The page or database the pane's panel is for, `null` where the pane offers none: a folder, a new tab, or a peek
	 * that floats, see `offersPanel`
	 */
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
	/** Whether the pane is in front and shows the panel while it is open, the peek's page over the tab's */
	isShown: boolean;
}

interface TPanePanelState {
	/** Whether the pane offers the panel, so its header has Page info */
	isOffered: boolean;
	/** Whether the panel shows in the pane, so only that pane's Page info shows as pressed */
	isShown: boolean;
}

const PanePanelContext = React.createContext<TPanePanelState>({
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
