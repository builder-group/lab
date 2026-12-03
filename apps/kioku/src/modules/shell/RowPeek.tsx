import { Dialog as DialogPrimitive } from '@base-ui/react/dialog';
import { useFeatureState } from 'feature-react/state';
import React from 'react';
import {
	Card,
	ChevronDownIcon,
	ChevronsRightIcon,
	ChevronUpIcon,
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
import { deviceRecord, isFiniteNumber } from '@/environment';
import { cn } from '@/lib';
import { PageView } from '../page';
import {
	OPEN_MODES,
	openMode,
	useWorkspace,
	type TOpenPagesIn,
	type TPeekTarget
} from '../workspace';
import { isPanelEscape, PAGE_VIEWS, PagePane } from './PagePane';
import type { ShellCx } from './ShellCx';
import { pageColumnWidth, sidePlacement, useSideFit, type TSideFit } from './side-placement';
import { PageActions } from './TopBar';

/**
 * The workspace's peek, Notion's side and center peek: the page in `WorkspaceCx.$peek`, editable, beside the
 * current tab's or over it, with Notion's bar: close, open as a full page, the way the view opens its rows, and the
 * rows before and after, then the page's own actions on the right, as the tab's top bar has them. While it shows, the
 * page panel shows in it, for its page. Escape closes it and ↑ and ↓ move between rows while the keys aren't in its
 * text.
 *
 * It moves as the shell's other surfaces do: the center peek fades and scales in as ⌘K does, and the side peek's width
 * eases open from nothing as the page panel's does, so the page makes room as it comes in. Each leaves the same way
 * faster, showing its last page until it is gone; without motion, under `prefers-reduced-motion`, it goes at once.
 */
export const RowPeek: React.FC<{ shell: ShellCx }> = (props) => {
	const { shell } = props;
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
	const popupRef = React.useRef<HTMLDivElement>(null);
	if (shown == null) {
		return null;
	}
	if (shown.mode === 'center_peek') {
		return (
			<DialogPrimitive.Root
				open={!isLeaving}
				onOpenChange={(isOpen, details) => {
					// The page panel takes an Escape typed in it, or over the page while it floats, before the peek
					const popup = popupRef.current;
					if (
						!isOpen &&
						details.reason === 'escape-key' &&
						popup != null &&
						isPanelEscape(popup, details.event.target)
					) {
						details.cancel();
						return;
					}
					if (!isOpen) {
						setTarget(null);
					}
				}}
				onOpenChangeComplete={(isOpen) => !isOpen && left()}
			>
				<DialogPrimitive.Portal>
					<DialogPrimitive.Backdrop className={BACKDROP_MOTION} />
					{/* Notion's size: 72px from the window's top and bottom, at most 1000px wide */}
					<DialogPrimitive.Viewport className="pointer-events-none fixed inset-0 z-(--z-dialog) flex items-center justify-center px-12 py-18">
						<DialogPrimitive.Popup
							ref={popupRef}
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
 * background between them. Dragging the gap sets its width, kept per device. It docks or floats by the side surfaces'
 * one rule, `sidePlacement`, against the tab's page behind it: docked, the page narrows beside it; floating, it
 * covers the page's right side against the window's edge, the page keeping its width under it. The page panel inside
 * it follows the same rule against the peek's own page.
 */
const SidePeek: React.FC<{
	shell: ShellCx;
	target: TPeekTarget;
	setTarget: (target: TPeekTarget | null) => void;
	/** Closed, easing shut before it goes, `onLeft` */
	isLeaving: boolean;
	onLeft: () => void;
}> = (props) => {
	const { shell, target, setTarget, isLeaving, onLeft } = props;
	const [width, setWidth] = React.useState(() =>
		Math.min(PEEK_WIDTH_RANGE.max, Math.max(PEEK_WIDTH_RANGE.min, PEEK_WIDTH.read()))
	);
	const [isResizing, setIsResizing] = React.useState(false);
	// The room the tab's page and the peek share, the window's main area
	const roomRef = React.useRef<HTMLElement | null>(null);
	const asideRef = React.useCallback((element: HTMLElement | null) => {
		roomRef.current = element?.parentElement ?? null;
	}, []);
	const fit = useSideFit(roomRef, width, peekFit);
	const isFloating = fit.placement === 'floating';
	// Gone after its motion, also where the width's transition doesn't run to its end
	React.useEffect(() => {
		if (!isLeaving) {
			return;
		}
		const timer = window.setTimeout(onLeft, LEAVE_MS);
		return () => window.clearTimeout(timer);
	}, [isLeaving, onLeft]);

	return (
		<aside
			ref={asideRef}
			aria-label="Side peek"
			// Leaving, it is out of reach and out of the accessibility tree, so the page it opened as is the only one
			inert={isLeaving}
			aria-hidden={isLeaving || undefined}
			style={{ width: isLeaving ? 0 : fit.width }}
			onTransitionEnd={(e) => {
				if (isLeaving && e.target === e.currentTarget && e.propertyName === 'width') {
					onLeft();
				}
			}}
			data-placement={fit.placement}
			// Its width eases open from nothing, as the page panel's does, so the page makes room as it comes in
			className={cn(
				'flex shrink-0 starting:w-0!',
				isFloating ? 'absolute top-0 right-2 bottom-2 z-[5]' : 'relative ml-2',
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
				size={fit.width}
				min={PEEK_WIDTH_RANGE.min}
				max={PEEK_WIDTH_RANGE.max}
				onResize={(next) => {
					setIsResizing(true);
					setWidth(next);
				}}
				onResizeEnd={(next) => {
					setIsResizing(false);
					setWidth(next);
					PEEK_WIDTH.write(next);
				}}
				// The whole gap between the panels is the handle
				className="-left-2 w-2"
			/>
			{/* The card keeps its width while the peek's eases, so its page doesn't reflow; the clip leaves room for its
			    shadow */}
			<div className="-my-2 -mr-2 flex min-w-0 flex-1 overflow-hidden py-2 pr-2">
				<Card
					variant="panel"
					style={{ width: fit.width }}
					className={cn(
						'@container shrink-0 transition-[opacity,translate] motion-reduce:transition-none',
						isFloating && 'shadow-overlay',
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

/**
 * The side peek's place in a room `roomWidth` wide, where its gap from the tab's page counts with its width. It shows
 * at its own width, but floating it leaves `PAGE_BESIDE_FLOATING` of the page in view.
 */
function peekFit(roomWidth: number, peekWidth: number): TSideFit {
	const width = Math.max(0, Math.min(peekWidth, roomWidth - PAGE_BESIDE_FLOATING));
	return { placement: sidePlacement(roomWidth, pageColumnWidth(), width + PEEK_GAP), width };
}

// A little longer than `duration-fast`, the side peek's motion out
const LEAVE_MS = 250;
// The widths it can be dragged to, kept on the device
const PEEK_WIDTH_RANGE = { min: 360, max: 1200 } as const;
// Its gap from the tab's page, `ml-2`
const PEEK_GAP = 8;
// What of the page shows left of a floating peek, at the least
const PAGE_BESIDE_FLOATING = 48;

const PEEK_WIDTH = deviceRecord({
	name: 'peek-width',
	version: 1,
	is: (value): value is number => isFiniteNumber(value) && value > 0,
	fallback: 560
});

const PeekBody: React.FC<{
	shell: ShellCx;
	target: TPeekTarget;
	setTarget: (target: TPeekTarget | null) => void;
}> = (props) => {
	const { shell, target, setTarget } = props;
	const workspace = useWorkspace();
	const boxRef = React.useRef<HTMLDivElement>(null);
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
		// Keys in a popup, which React passes up from its portal, and keys typed into text are theirs, and the page panel
		// takes the Escapes it closes on before the peek
		const isPanels =
			event.key === 'Escape' &&
			boxRef.current != null &&
			isPanelEscape(boxRef.current, event.target);
		if (event.defaultPrevented || !inside || isTyping(event.target) || isPanels) {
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
			<PagePane
				shell={shell}
				header={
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
							<PageActions path={target.path} shell={shell} isPeek />
						</div>
					</div>
				}
				panel={{ path: target.path, views: PAGE_VIEWS, isShown: true }}
			>
				{(panel) => (
					<PageView
						key={workspace.paths.pageKey(target.path)}
						path={target.path}
						isPeek
						panel={panel}
					/>
				)}
			</PagePane>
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
