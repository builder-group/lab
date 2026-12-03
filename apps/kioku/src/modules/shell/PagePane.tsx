import { useFeatureState } from 'feature-react/state';
import React from 'react';
import {
	Button,
	FloatingBarHost,
	IconButton,
	InfoIcon,
	ResizeRail,
	TableOfContentsIcon,
	Tooltip,
	XIcon
} from '@/components';
import { cn } from '@/lib';
import type { TPagePanelSlot, TPagePanelView } from '../page';
import { panelFit, type TPanelFit, type TPanelPlacement } from './panel-placement';
import { PAGE_PANEL_WIDTH, type ShellCx } from './ShellCx';

/**
 * A pane that shows a page, a database or anything else a tab or the peek holds: its header across the top, then
 * the page, scrolling, with the page panel on its right while `panel` shows. The tab's card and the peek are each one,
 * so the panel looks and behaves the same in both. Below the header, never over it, the pane measures its width: the
 * panel docks beside the page while the page keeps its smallest width, `panelFit`, and floats over the page's
 * right edge otherwise. The page renders the panel's body into the slot `children` gets.
 */
export const PagePane: React.FC<TPagePaneProps> = (props) => {
	const { shell, header, panel, scrollRef, children } = props;
	const state = useFeatureState(shell.$pagePanel);
	const historyFocus = useFeatureState(shell.$historyFocus);
	const [slot, setSlot] = React.useState<HTMLElement | null>(null);
	// Where the panel fits, set only when that changes, so resizing never renders the page anew
	const [fit, setFit] = React.useState<TPanelFit>({ placement: 'docked', width: state.width });
	const paneRef = React.useRef<HTMLDivElement>(null);
	const roomRef = React.useRef<HTMLDivElement>(null);
	const pageRef = React.useRef<HTMLDivElement>(null);
	const isShown = panel != null && panel.isShown && state.isOpen;
	const { placement, width } = fit;
	// A database has Info alone
	const view = panel?.views.includes(state.view) === true ? state.view : 'info';

	// From the width the page and the panel share, followed as the window, the sidebar or the peek changes it
	React.useLayoutEffect(() => {
		const room = roomRef.current;
		if (room == null) {
			return;
		}
		const measure = (): void => {
			const next = panelFit(room.clientWidth, state.width);
			setFit((current) =>
				current.placement === next.placement && current.width === next.width ? current : next
			);
		};
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(room);
		return () => observer.disconnect();
	}, [state.width]);

	// A floating panel covers the page's edge, so a click in the page puts it away, as a popover's outside click does
	React.useEffect(() => {
		const page = pageRef.current;
		if (!isShown || placement !== 'floating' || page == null) {
			return;
		}
		const onPointerDown = (): void => shell.hidePagePanel();
		page.addEventListener('pointerdown', onPointerDown, true);
		return () => page.removeEventListener('pointerdown', onPointerDown, true);
	}, [shell, isShown, placement]);

	const slotValue: TPagePanelSlot | null =
		isShown && slot != null
			? {
					element: slot,
					view,
					historyFocus: historyFocus.path === panel.path ? historyFocus.count : 0
				}
			: null;
	return (
		<div ref={paneRef} className="flex min-h-0 min-w-0 flex-1 flex-col">
			<PanelShownContext value={isShown}>{header}</PanelShownContext>
			<div ref={roomRef} className="relative flex min-h-0 flex-1">
				{/* Floating bars, such as a version's or selected rows', show at the page's foot */}
				<FloatingBarHost className="flex min-w-0 flex-1 flex-col">
					<div
						ref={(element) => {
							pageRef.current = element;
							if (scrollRef != null) {
								scrollRef.current = element;
							}
						}}
						data-page-scroll
						// A size container, so a database's table can run to the pane's right padding
						className="@container relative min-h-0 flex-1 overflow-y-auto"
					>
						{children(slotValue)}
					</div>
				</FloatingBarHost>
				{panel != null ? (
					<PanelFrame
						shell={shell}
						pane={paneRef}
						views={panel.views}
						view={view}
						isShown={isShown}
						placement={placement}
						width={width}
						onSlot={setSlot}
					/>
				) : null}
			</div>
		</div>
	);
};

interface TPagePaneProps {
	shell: ShellCx;
	/** The 44px bar on top: the tab's breadcrumb and actions, or the peek's */
	header: React.ReactNode;
	/** The page or database the pane's panel is for, `null` where it has none, such as a folder or a new tab */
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

// Whether the page panel shows in the pane whose header this is
const PanelShownContext = React.createContext(false);

/**
 * Whether the page panel shows in the pane around a header's control, so the tab's Page info shows as pressed only
 * while the panel is there, not while it shows in the peek
 */
export function usePanelShownHere(): boolean {
	return React.use(PanelShownContext);
}

export const PAGE_VIEWS: readonly TPagePanelView[] = ['info', 'contents'];
export const DATABASE_VIEWS: readonly TPagePanelView[] = ['info'];

/**
 * Whether an Escape is the panel's to take in `pane`: typed in the panel, or anywhere in the pane while a floating
 * panel covers its page. The panel takes it before the pane, such as before the peek closes.
 */
export function isPanelEscape(pane: Element, target: EventTarget | null): boolean {
	const element = target instanceof Element ? target : null;
	if (element?.closest(SHOWN_PANEL) != null && pane.contains(element)) {
		return true;
	}
	const isInPane = element == null || element === document.body || pane.contains(element);
	return isInPane && pane.querySelector(`${SHOWN_PANEL}[data-placement="floating"]`) != null;
}

const SHOWN_PANEL = '[data-page-panel]:not([inert])';

/**
 * The panel itself on the page's right, behind a hairline where it docks and as a floating card where it doesn't,
 * its width easing open and shut, with a rail on its left edge that resizes it while it docks. The header switches
 * between its views and closes it. Escape in it closes it and gives the keys back to where they were before.
 */
const PanelFrame: React.FC<TPanelFrameProps> = (props) => {
	const { shell, pane, views, view, isShown, placement, width, onSlot } = props;
	const [isResizing, setIsResizing] = React.useState(false);
	const ref = React.useRef<HTMLElement>(null);
	// Where the keys were before they came into the panel, to give them back when Escape closes it
	const returnFocusRef = React.useRef<HTMLElement | null>(null);
	const isFloating = placement === 'floating';

	// After the page's own handlers, so a field, a menu or the editor takes its Escape first
	React.useEffect(() => {
		if (!isShown) {
			return;
		}
		const onKeyDown = (e: KeyboardEvent): void => {
			const root = pane.current;
			if (
				e.key !== 'Escape' ||
				e.defaultPrevented ||
				root == null ||
				!isPanelEscape(root, e.target)
			) {
				return;
			}
			const back = returnFocusRef.current;
			const hasKeys = ref.current?.contains(document.activeElement) === true;
			shell.hidePagePanel();
			if (hasKeys && back?.isConnected === true) {
				back.focus({ preventScroll: true });
			}
		};
		window.addEventListener('keydown', onKeyDown);
		return () => window.removeEventListener('keydown', onKeyDown);
	}, [shell, pane, isShown]);

	// Natively, since the page renders the body through a portal, whose React events skip the frame
	React.useEffect(() => {
		const aside = ref.current;
		if (aside == null) {
			return;
		}
		const onFocusIn = (e: FocusEvent): void => {
			const from = e.relatedTarget;
			if (from instanceof HTMLElement && !aside.contains(from)) {
				returnFocusRef.current = from;
			}
		};
		aside.addEventListener('focusin', onFocusIn);
		return () => aside.removeEventListener('focusin', onFocusIn);
	}, []);

	return (
		<aside
			ref={ref}
			aria-label="Page panel"
			data-page-panel
			data-placement={placement}
			aria-hidden={!isShown}
			inert={!isShown}
			style={{ width: isShown ? width : 0 }}
			className={cn(
				'bg-base-200 flex shrink-0 flex-col overflow-hidden',
				// Below the pane's header, so it never covers the header's controls, `FLOATING_INSET` from its edges
				isFloating
					? 'border-base-content/13 shadow-overlay absolute top-2 right-2 bottom-2 z-30 rounded-(--radius-card) border-[0.5px]'
					: 'border-base-content/9 relative border-l-[0.5px]',
				!isShown && 'border-0',
				isResizing ? 'transition-none' : 'ease-out-quint duration-base transition-[width]',
				!isShown && 'duration-fast'
			)}
		>
			{isFloating ? null : (
				<ResizeRail
					edge="left"
					label="Resize page panel"
					size={width}
					min={PAGE_PANEL_WIDTH.min}
					max={PAGE_PANEL_WIDTH.max}
					onResize={(next) => {
						setIsResizing(true);
						shell.resizePagePanel(next);
					}}
					onResizeEnd={(next) => {
						setIsResizing(false);
						shell.resizePagePanel(next);
						shell.savePagePanelWidth();
					}}
					// The line sits on the panel's edge
					className="left-0 w-2 after:left-0 after:translate-x-0"
				/>
			)}
			<div
				style={{ width }}
				className={cn(
					'ease-out-quint flex h-full shrink-0 flex-col transition-[opacity,translate]',
					isShown
						? 'duration-base translate-x-0 opacity-100 delay-[40ms]'
						: 'translate-x-4 opacity-0 duration-[120ms]'
				)}
			>
				<header className="flex h-11 shrink-0 items-center gap-0.5 pr-1.5 pl-3">
					{/* Icon and word, as segmented tabs: two icons alone didn't say what they held */}
					{VIEWS.filter((v) => views.includes(v.view)).map((v) => (
						<Tooltip key={v.view} content={v.hint} shortcut={v.view === view ? '⇧⌘I' : undefined}>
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
					<IconButton label="Close" onClick={() => shell.hidePagePanel()} className="ml-auto">
						<XIcon />
					</IconButton>
				</header>
				<div ref={onSlot} data-page-panel-body className="min-h-0 flex-1 overflow-y-auto px-2" />
			</div>
		</aside>
	);
};

interface TPanelFrameProps {
	shell: ShellCx;
	/** The pane the panel is in, whose Escapes it takes while it floats */
	pane: React.RefObject<HTMLDivElement | null>;
	views: readonly TPagePanelView[];
	view: TPagePanelView;
	isShown: boolean;
	placement: TPanelPlacement;
	/** Its width, the one kept on the device but where it floats in a pane narrower than that */
	width: number;
	onSlot: (element: HTMLElement | null) => void;
}

const VIEWS: { view: TPagePanelView; label: string; hint: string; icon: React.FC }[] = [
	{ view: 'info', label: 'Info', hint: 'Properties, links and history', icon: InfoIcon },
	{ view: 'contents', label: 'Contents', hint: "The page's headings", icon: TableOfContentsIcon }
];
