import { useFeatureState } from 'feature-react/state';
import React from 'react';
import {
	Button,
	IconButton,
	InfoIcon,
	ResizeRail,
	TableOfContentsIcon,
	Tooltip,
	XIcon
} from '@/components';
import { cn } from '@/lib';
import type { TPagePanelView } from '../page';
import { PAGE_PANEL_WIDTH, type ShellCx, type TPanelTarget } from './ShellCx';

/**
 * A page panel's frame on the right of its page: inside the page's card, or the peek's, behind a hairline, its width
 * easing open and shut, with a rail on its left edge that resizes it. The header switches between Info and Contents
 * and closes it; the page renders the view into the body, `onSlot`. The page keeps at least `pageMin` pixels: in a
 * card too narrow for both, the panel opens over the page's right edge instead, as a popover that Escape or a click
 * outside closes.
 */
export const PagePanelFrame: React.FC<TPagePanelFrameProps> = (props) => {
	const { shell, target, isShown, onSlot, pageMin = PAGE_MIN } = props;
	const { width } = useFeatureState(shell.$pagePanel);
	const { view } = useFeatureState(target === 'peek' ? shell.$peekPanel : shell.$pagePanel);
	const [isResizing, setIsResizing] = React.useState(false);
	const [cardWidth, setCardWidth] = React.useState<number | null>(null);
	const ref = React.useRef<HTMLElement>(null);
	const isOverlay = cardWidth != null && cardWidth < pageMin + width;

	// The card's width, followed as the window, the sidebar or the peek changes it
	React.useLayoutEffect(() => {
		const card = ref.current?.parentElement;
		if (card == null) {
			return;
		}
		const observer = new ResizeObserver(() => setCardWidth(card.clientWidth));
		observer.observe(card);
		setCardWidth(card.clientWidth);
		return () => observer.disconnect();
	}, []);

	// The overlay closes on Escape and on a click outside it, as a popover does
	React.useEffect(() => {
		if (!isShown || !isOverlay) {
			return;
		}
		const onKeyDown = (e: KeyboardEvent): void => {
			if (e.key === 'Escape' && !e.defaultPrevented) {
				shell.hidePagePanel(target);
			}
		};
		const onPointerDown = (e: PointerEvent): void => {
			const clicked = e.target as Node | null;
			// Popups the panel opened, such as a date picker, render outside it
			const isInPopup = clicked instanceof Element && clicked.closest(POPUPS) != null;
			if (clicked != null && ref.current?.contains(clicked) !== true && !isInPopup) {
				shell.hidePagePanel(target);
			}
		};
		window.addEventListener('keydown', onKeyDown);
		window.addEventListener('pointerdown', onPointerDown, true);
		return () => {
			window.removeEventListener('keydown', onKeyDown);
			window.removeEventListener('pointerdown', onPointerDown, true);
		};
	}, [shell, target, isShown, isOverlay]);

	return (
		<aside
			ref={ref}
			aria-label="Page panel"
			data-page-panel={target}
			data-overlay={isOverlay ? '' : undefined}
			aria-hidden={!isShown}
			inert={!isShown}
			style={{ width: isShown ? width : 0 }}
			className={cn(
				'bg-base-200 flex shrink-0 flex-col overflow-hidden',
				isOverlay
					? 'border-base-content/13 shadow-overlay absolute top-2 right-2 bottom-2 z-30 rounded-(--radius-card) border-[0.5px]'
					: 'border-base-content/9 relative border-l-[0.5px]',
				!isShown && 'border-0',
				isResizing ? 'transition-none' : 'ease-out-quint duration-base transition-[width]',
				!isShown && 'duration-fast'
			)}
		>
			{isOverlay ? null : (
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
					{VIEWS.map((v) => (
						<Tooltip key={v.view} content={v.hint} shortcut={v.view === view ? '⇧⌘I' : undefined}>
							<Button
								variant="ghost"
								size="sm"
								data-selected={v.view === view ? '' : undefined}
								aria-pressed={v.view === view}
								onClick={() => shell.showPagePanel(v.view, target)}
								className="text-muted gap-1.5 text-sm"
							>
								<v.icon />
								{v.label}
							</Button>
						</Tooltip>
					))}
					<IconButton label="Close" onClick={() => shell.hidePagePanel(target)} className="ml-auto">
						<XIcon />
					</IconButton>
				</header>
				<div ref={onSlot} data-page-panel-body className="min-h-0 flex-1 overflow-y-auto px-2" />
			</div>
		</aside>
	);
};

interface TPagePanelFrameProps {
	shell: ShellCx;
	/** The tab's page's panel, or the peeked page's inside the peek */
	target: TPanelTarget;
	isShown: boolean;
	onSlot: (element: HTMLElement | null) => void;
	/** The page's smallest width beside the panel, less in the peek */
	pageMin?: number;
}

const VIEWS: { view: TPagePanelView; label: string; hint: string; icon: React.FC }[] = [
	{ view: 'info', label: 'Info', hint: 'Properties, links and history', icon: InfoIcon },
	{ view: 'contents', label: 'Contents', hint: "The page's headings", icon: TableOfContentsIcon }
];

/** The tab's page column's smallest width beside the panel, the same as beside the side peek */
const PAGE_MIN = 420;

// Popups render in portals outside the panel; a click in one isn't a click outside it
// and the top bar's toggle, which closes it on its own
const POPUPS =
	'[role="dialog"], [role="menu"], [role="listbox"], [data-side], [data-page-panel-toggle]';
