import { Dialog as DialogPrimitive } from '@base-ui/react/dialog';
import { useFeatureState } from 'feature-react/state';
import React from 'react';
import {
	Card,
	ChevronDownIcon,
	ChevronsRightIcon,
	ChevronUpIcon,
	FloatingBarHost,
	IconButton,
	Maximize2Icon,
	Menu,
	MenuContent,
	MenuGroup,
	MenuLabel,
	MenuRadioGroup,
	MenuRadioItem,
	MenuTrigger,
	ResizeRail
} from '@/components';
import { cn } from '@/lib';
import { PageView } from '../page';
import {
	OPEN_MODES,
	openMode,
	useWorkspace,
	type TOpenPagesIn,
	type TPeekTarget
} from '../workspace';
import { PagePanelFrame } from './PagePanelFrame';
import type { ShellCx } from './ShellCx';
import { PageActions } from './TopBar';

/**
 * The workspace's peek, Notion's side and center peek: the page in `WorkspaceCx.$peek`, editable, beside the
 * current tab's or over it, with Notion's bar: close, open as a full page, the way the view opens its rows, and the
 * rows before and after, then the page's own actions on the right, as the tab's top bar has them. Its page info opens
 * inside the peek. Escape closes it and ↑ and ↓ move between rows while the keys aren't in its text.
 *
 * It moves as the shell's other surfaces do: the center peek fades and scales in as ⌘K does, and the side peek's width
 * eases open from nothing as the page panel's does, so the page makes room as it comes in. Each leaves the same way
 * faster, showing its last page until it is gone; without motion, under `prefers-reduced-motion`, it goes at once.
 */
export const RowPeek: React.FC<{ shell: ShellCx; reserved?: number }> = (props) => {
	const { shell, reserved = 0 } = props;
	const workspace = useWorkspace();
	const target = useFeatureState(workspace.$peek);
	const setTarget = React.useCallback(
		(next: TPeekTarget | null) => workspace.peek(next),
		[workspace]
	);
	// The page shown, which stays while the peek leaves
	const [shown, setShown] = React.useState(target);
	if (target != null && target !== shown) {
		setShown(target);
	}
	const isLeaving = target == null && shown != null;
	if (isLeaving && prefersReducedMotion()) {
		setShown(null);
	}
	const left = React.useCallback(() => setShown(null), []);
	if (shown == null) {
		return null;
	}
	if (shown.mode === 'center_peek') {
		return (
			<DialogPrimitive.Root
				open={!isLeaving}
				onOpenChange={(isOpen) => !isOpen && setTarget(null)}
				onOpenChangeComplete={(isOpen) => !isOpen && left()}
			>
				<DialogPrimitive.Portal>
					<DialogPrimitive.Backdrop className={BACKDROP_MOTION} />
					{/* Notion's size: 72px from the window's top and bottom, at most 1000px wide */}
					<DialogPrimitive.Viewport className="pointer-events-none fixed inset-0 z-(--z-dialog) flex items-center justify-center px-12 py-18">
						<DialogPrimitive.Popup
							aria-label="Center peek"
							aria-hidden={isLeaving || undefined}
							className={cn(
								'bg-base-200 text-base-content border-base-content/13 shadow-overlay pointer-events-auto flex h-full w-full max-w-250 flex-col overflow-hidden rounded-(--radius-panel) border-[0.5px] outline-none',
								POPUP_MOTION
							)}
						>
							<PeekBody shell={shell} target={shown} setTarget={setTarget} />
						</DialogPrimitive.Popup>
					</DialogPrimitive.Viewport>
				</DialogPrimitive.Portal>
			</DialogPrimitive.Root>
		);
	}
	return (
		<SidePeek
			shell={shell}
			target={shown}
			setTarget={setTarget}
			reserved={reserved}
			isLeaving={isLeaving}
			onLeft={left}
		/>
	);
};

// ⌘K's motion, `Dialog`'s: the backdrop fades, the peek fades and scales from 96%, out faster than in
const BACKDROP_MOTION =
	'fixed inset-0 z-(--z-dialog) bg-black/40 duration-base data-ending-style:duration-fast transition-opacity ease-out data-ending-style:opacity-0 data-starting-style:opacity-0 motion-reduce:transition-none';
const POPUP_MOTION =
	'duration-base ease-out-quint data-ending-style:duration-fast transition-[opacity,scale] data-ending-style:scale-96 data-ending-style:opacity-0 data-starting-style:scale-96 data-starting-style:opacity-0 motion-reduce:transition-none';

function prefersReducedMotion(): boolean {
	return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * The side peek as a panel of its own beside the page's, like it in rounding and shadow, with the window's
 * background between them. Dragging the gap sets its width, kept per device; the page and the peek each keep a
 * smallest width, the page's winning in a narrow window, where the peek narrows and then opens over the page. With its page info open it widens by the panel's width where
 * the window has room.
 */
const SidePeek: React.FC<{
	shell: ShellCx;
	target: TPeekTarget;
	setTarget: (target: TPeekTarget | null) => void;
	/** Width the page's card keeps beside its page, the page panel's while it shows */
	reserved: number;
	/** Closed, easing shut before it goes, `onLeft` */
	isLeaving: boolean;
	onLeft: () => void;
}> = (props) => {
	const { shell, target, setTarget, reserved, isLeaving, onLeft } = props;
	const [width, setWidth] = React.useState(readPeekWidth);
	const [isResizing, setIsResizing] = React.useState(false);
	// Gone after its motion, also where the width's transition doesn't run to its end
	React.useEffect(() => {
		if (!isLeaving) {
			return;
		}
		const timer = window.setTimeout(onLeft, LEAVE_MS);
		return () => window.clearTimeout(timer);
	}, [isLeaving, onLeft]);
	const isPanelOpen = useFeatureState(shell.$peekPanel).isOpen;
	const panelWidth = useFeatureState(shell.$pagePanel).width;
	// The panel's width on top of the peek's own while it is open, so the peeked page keeps its room
	const extra = isPanelOpen ? panelWidth : 0;
	const [space, setSpace] = React.useState<number | null>(null);
	const ref = React.useRef<HTMLElement>(null);

	// The room beside the page's smallest width, followed as the window or sidebar changes
	React.useLayoutEffect(() => {
		const main = ref.current?.parentElement;
		if (main == null) {
			return;
		}
		const measure = (): void => {
			const style = getComputedStyle(main);
			const padding = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
			setSpace(main.clientWidth - padding - PEEK_GAP - PAGE_MIN);
		};
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(main);
		return () => observer.disconnect();
	}, []);

	// The page keeps its smallest width: the peek narrows to give it room, and where even its narrowest doesn't fit
	// beside the page, it opens over the page's right edge, as the page panel does, the page keeping its width under it
	const room = (space ?? PEEK_MAX) - reserved;
	const isOver = space != null && room < PEEK_NARROWEST;
	const max = isOver
		? Math.max(PEEK_MIN, (space ?? 0) + PEEK_GAP + PAGE_MIN - OVER_MARGIN)
		: Math.max(PEEK_NARROWEST, room);
	const min = Math.min(PEEK_MIN, max);
	const shown = Math.round(Math.min(max, Math.max(min, width + extra)));
	return (
		<aside
			ref={ref}
			aria-label="Side peek"
			// Leaving, it is out of reach and out of the accessibility tree, so the page it opened as is the only one
			inert={isLeaving}
			aria-hidden={isLeaving || undefined}
			style={{ width: isLeaving ? 0 : shown }}
			onTransitionEnd={(e) => {
				if (isLeaving && e.target === e.currentTarget && e.propertyName === 'width') {
					onLeft();
				}
			}}
			// Its width eases open from nothing, as the page panel's does, so the page makes room as it comes in
			data-over={isOver ? '' : undefined}
			className={cn(
				'flex shrink-0 starting:w-0!',
				isOver ? 'absolute top-0 right-2 bottom-2 z-[5]' : 'relative ml-2',
				isResizing
					? 'transition-none'
					: cn(
							'ease-out-quint transition-[width] motion-reduce:transition-none',
							isLeaving ? 'duration-fast' : 'duration-base'
						)
			)}
		>
			<ResizeRail
				edge="left"
				label="Resize side peek"
				size={shown}
				min={Math.min(PEEK_MIN + extra, max)}
				max={max}
				onResize={(next) => {
					setIsResizing(true);
					setWidth(next - extra);
				}}
				onResizeEnd={(next) => {
					setIsResizing(false);
					setWidth(next - extra);
					savePeekWidth(next - extra);
				}}
				// The whole gap between the panels is the handle
				className="-left-2 w-2"
			/>
			{/* The card keeps its width while the peek's eases, so its page doesn't reflow; the clip leaves room for its
			    shadow */}
			<div className="-my-2 -mr-2 flex min-w-0 flex-1 overflow-hidden py-2 pr-2">
				<Card
					variant="panel"
					style={{ width: shown }}
					className={cn(
						'@container shrink-0 transition-[opacity,translate] motion-reduce:transition-none',
						isOver && 'shadow-overlay',
						isLeaving
							? 'translate-x-4 opacity-0 duration-[120ms]'
							: 'ease-out-quint duration-base delay-[40ms] starting:translate-x-4 starting:opacity-0'
					)}
				>
					<PeekBody shell={shell} target={target} setTarget={setTarget} />
				</Card>
			</div>
		</aside>
	);
};

// A little longer than `duration-fast`, the side peek's motion out
const LEAVE_MS = 250;
const PEEK_MIN = 360;
const PEEK_MAX = 860;
const PAGE_MIN = 420;
const PEEK_GAP = 8;
// The narrowest the peek gets to leave the page its smallest width, before it opens over the page instead
const PEEK_NARROWEST = 280;
// What of the page shows left of a peek over it, at the least
const OVER_MARGIN = 48;

/**
 * Whether a window whose main area is `width` wide, without its padding, holds the page at its smallest, the page panel
 * `panelWidth` wide beside it and the side peek at its smallest
 */
export function hasRoomBesidePeek(width: number, panelWidth: number): boolean {
	return width - PEEK_GAP - PAGE_MIN - panelWidth >= PEEK_MIN;
}
const PEEK_WIDTH_KEY = 'kioku:peek-width';

function readPeekWidth(): number {
	try {
		const stored = Number(localStorage.getItem(PEEK_WIDTH_KEY));
		return Number.isFinite(stored) && stored > 0 ? stored : 560;
	} catch {
		return 560;
	}
}

function savePeekWidth(width: number): void {
	try {
		localStorage.setItem(PEEK_WIDTH_KEY, String(Math.round(width)));
	} catch {
		// Storage can be full or blocked; the width then lasts until the window closes
	}
}

const PeekBody: React.FC<{
	shell: ShellCx;
	target: TPeekTarget;
	setTarget: (target: TPeekTarget | null) => void;
}> = (props) => {
	const { shell, target, setTarget } = props;
	const workspace = useWorkspace();
	const boxRef = React.useRef<HTMLDivElement>(null);
	const panel = useFeatureState(shell.$peekPanel);
	const historyFocus = useFeatureState(shell.$historyFocus);
	const [panelSlot, setPanelSlot] = React.useState<HTMLElement | null>(null);
	const at = target.rows.indexOf(target.path);
	// A row of a view, rather than a page peeked on its own with ⌥-click
	const isRow = target.rows.length > 1 || target.setMode != null;
	const previous = at > 0 ? target.rows[at - 1] : undefined;
	const next = at >= 0 ? target.rows[at + 1] : undefined;
	const ModeIcon = openMode(target.mode).icon;
	const go = (path: string | undefined): void => {
		if (path != null) {
			setTarget({ ...target, path });
		}
	};
	const openFull = (): void => {
		setTarget(null);
		workspace.tabs.open(target.path);
	};

	// The peek takes the keys when it opens or shows another page, so ↑, ↓ and Escape act on it rather than on the view
	// behind; not when its page is renamed, such as as its title is left for the text, which keeps the caret
	const shownPage = workspace.paths.pageKey(target.path);
	React.useEffect(() => {
		boxRef.current?.focus({ preventScroll: true });
	}, [shownPage]);

	const onKeyDown = (event: React.KeyboardEvent): void => {
		const inside = event.target instanceof Node && boxRef.current?.contains(event.target) === true;
		// Keys in a popup, which React passes up from its portal, and keys typed into text are theirs, and Escape closes
		// the page info over the page's edge before the peek
		const isOverOverlay =
			event.key === 'Escape' &&
			boxRef.current?.querySelector('[data-page-panel="peek"][data-overlay]:not([inert])') != null;
		if (event.defaultPrevented || !inside || isTyping(event.target) || isOverOverlay) {
			return;
		}
		if (event.key === 'Escape') {
			event.preventDefault();
			setTarget(null);
		} else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
			event.preventDefault();
			go(event.key === 'ArrowUp' ? previous : next);
		}
	};

	return (
		<div
			ref={boxRef}
			tabIndex={-1}
			data-peek
			onKeyDown={onKeyDown}
			className="flex min-h-0 flex-1 flex-col outline-none"
		>
			<div className="flex h-11 shrink-0 items-center gap-0.5 px-2">
				{target.mode === 'side_peek' ? (
					<IconButton label="Close" shortcut="Esc" onClick={() => setTarget(null)}>
						<ChevronsRightIcon />
					</IconButton>
				) : null}
				<IconButton label="Open as full page" onClick={openFull}>
					<Maximize2Icon />
				</IconButton>
				{isRow ? (
					<Menu>
						<MenuTrigger render={<IconButton label="Switch peek mode" />}>
							<ModeIcon />
						</MenuTrigger>
						<MenuContent>
							<MenuGroup>
								<MenuLabel>Open pages in</MenuLabel>
								<MenuRadioGroup
									value={target.mode}
									onValueChange={(mode: TOpenPagesIn) => {
										target.setMode?.(mode);
										if (mode === 'full_page') {
											openFull();
										} else {
											setTarget({ ...target, mode });
										}
									}}
								>
									{OPEN_MODES.map((m) => (
										<MenuRadioItem key={m.mode} value={m.mode} closeOnClick>
											<m.icon />
											{m.label}
										</MenuRadioItem>
									))}
								</MenuRadioGroup>
							</MenuGroup>
						</MenuContent>
					</Menu>
				) : null}
				{isRow ? (
					<>
						<IconButton
							label="Previous page"
							disabled={previous == null}
							onClick={() => go(previous)}
						>
							<ChevronUpIcon />
						</IconButton>
						<IconButton label="Next page" disabled={next == null} onClick={() => go(next)}>
							<ChevronDownIcon />
						</IconButton>
					</>
				) : null}
				{/* The peeked page's own actions, as Notion's peek has them on the right of its bar */}
				<div className="ml-auto flex min-w-0 items-center">
					<PageActions
						path={target.path}
						shell={shell}
						target="peek"
						hasPanel
						isPanelShown={panel.isOpen}
					/>
				</div>
			</div>
			<div className="relative flex min-h-0 flex-1">
				<FloatingBarHost className="flex min-w-0 flex-1 flex-col">
					<div data-page-scroll className="@container relative min-h-0 flex-1 overflow-y-auto">
						<PageView
							key={workspace.paths.pageKey(target.path)}
							path={target.path}
							isPeek
							panel={
								panel.isOpen && panelSlot != null
									? {
											element: panelSlot,
											view: panel.view,
											historyFocus: historyFocus.target === 'peek' ? historyFocus.count : 0
										}
									: null
							}
						/>
					</div>
				</FloatingBarHost>
				<PagePanelFrame
					shell={shell}
					target="peek"
					isShown={panel.isOpen}
					onSlot={setPanelSlot}
					pageMin={PEEK_MIN}
				/>
			</div>
		</div>
	);
};

/** Keys typed into text, which the peek leaves alone */
function isTyping(target: EventTarget): boolean {
	return (
		target instanceof HTMLElement &&
		(target.isContentEditable ||
			target.closest('input, textarea, select, [contenteditable="true"]') != null)
	);
}
