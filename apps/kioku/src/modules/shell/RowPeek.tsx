import { Dialog as DialogPrimitive } from '@base-ui/react/dialog';
import { useFeatureState } from 'feature-react/state';
import React from 'react';
import {
	ChevronDownIcon,
	ChevronUpIcon,
	IconButton,
	Maximize2Icon,
	Menu,
	MenuContent,
	MenuGroup,
	MenuLabel,
	MenuRadioGroup,
	MenuRadioItem,
	MenuTrigger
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
import { PAGE_VIEWS, PagePane } from './PagePane';
import type { ShellCx } from './ShellCx';
import {
	FLOATING_INSET,
	pageColumnWidth,
	sideForm,
	sidePlacement,
	useSideFit,
	type TSideFit
} from './side-placement';
import { isTyping, SideSurface, SideSurfaceBar, type TSideResize } from './SideSurface';
import { PageActions } from './TopBar';

/**
 * The workspace's peek, Notion's side and center peek: the page in `WorkspaceCx.$peek`, editable, beside the current
 * tab's or over it, with Notion's bar: open as a full page, the way the view opens its rows, and the rows before and
 * after, then the page's own actions on the right, as the tab's top bar has them. ↑ and ↓ move between rows while the
 * keys aren't in its text. `room` is what the side peek shares with the tab's card.
 */
export const RowPeek: React.FC<{
	shell: ShellCx;
	room: HTMLElement | null;
}> = (props) => {
	const { shell, room } = props;
	const workspace = useWorkspace();
	const target = useFeatureState(workspace.$peek);
	const setTarget = React.useCallback(
		(next: TPeekTarget | null) => workspace.peek(next),
		[workspace]
	);
	return (
		<>
			<SidePeek
				shell={shell}
				room={room}
				target={target?.mode === 'side_peek' ? target : null}
				setTarget={setTarget}
			/>
			<CenterPeek
				shell={shell}
				target={target?.mode === 'center_peek' ? target : null}
				setTarget={setTarget}
			/>
		</>
	);
};

interface TPeekProps {
	shell: ShellCx;
	/** The page it shows, `null` while it is closed */
	target: TPeekTarget | null;
	setTarget: (target: TPeekTarget | null) => void;
}

/**
 * The side peek, a side surface placed by the side surfaces' one rule, `sidePlacement`, against the tab's page: docked,
 * it is a pane of its own beside the tab's card, a temporary split view whose page narrows beside it; floating, it is the
 * floating surfaces' card over the tab's page below its header, the page keeping its width under it, and covering the
 * tab's page panel. Either way it is a page pane with a page panel of its own, by the same rule inside it. Its width is
 * kept per device. Closing it eases it shut, showing its last page until it is gone.
 */
const SidePeek: React.FC<TPeekProps & { room: HTMLElement | null }> = (props) => {
	const { shell, room, target, setTarget } = props;
	// The page shown, which stays while the peek eases shut
	const [shown, setShown] = React.useState(target);
	if (target != null && target !== shown) {
		setShown(target);
	}
	const onHidden = React.useCallback(() => setShown(null), []);
	const [width, setWidth] = React.useState(() =>
		Math.min(PEEK_WIDTH_RANGE.max, Math.max(PEEK_WIDTH_RANGE.min, PEEK_WIDTH.read()))
	);
	const fit = useSideFit(room, width, peekFit);
	// The shell's, for the rule that a floating peek covers the tab's page panel, see `isPanelShown`
	React.useLayoutEffect(() => shell.$peekPlacement.set(fit.placement), [shell, fit.placement]);
	const resize = React.useMemo<TSideResize>(
		() => ({
			label: 'Resize side peek',
			min: PEEK_WIDTH_RANGE.min,
			max: PEEK_WIDTH_RANGE.max,
			onResize: setWidth,
			onResizeEnd: (next) => {
				setWidth(next);
				PEEK_WIDTH.write(next);
			}
		}),
		[]
	);

	return (
		<SideSurface
			label="Side peek"
			form={sideForm('peek', fit.placement)}
			isShown={target != null}
			width={fit.width}
			resize={resize}
			onClose={() => setTarget(null)}
			closeShortcut="Esc"
			onHidden={onHidden}
		>
			{shown != null ? (
				<PeekBody shell={shell} target={shown} setTarget={setTarget} isSide />
			) : null}
		</SideSurface>
	);
};

/**
 * The side peek's place in a room `roomWidth` wide, where its gap from the tab's card counts with its width. It shows
 * at its own width, but floating it leaves `PAGE_BESIDE_FLOATING` of the page in view.
 */
function peekFit(roomWidth: number, peekWidth: number): TSideFit {
	const width = Math.max(0, Math.min(peekWidth, roomWidth - FLOATING_INSET - PAGE_BESIDE_FLOATING));
	return { placement: sidePlacement(roomWidth, pageColumnWidth(), width + PEEK_GAP), width };
}

// The widths it can be dragged to, kept on the device
const PEEK_WIDTH_RANGE = { min: 360, max: 1200 } as const;
// Its gap from the tab's card where it docks, the card form's `ml-2`
const PEEK_GAP = 8;
// What of the page shows left of a floating peek, at the least
const PAGE_BESIDE_FLOATING = 48;

const PEEK_WIDTH = deviceRecord({
	name: 'peek-width',
	version: 1,
	is: (value): value is number => isFiniteNumber(value) && value > 0,
	fallback: 560
});

/**
 * The center peek, a dialog over the window, Notion's size: 72px from the window's top and bottom and at most 1000px
 * wide. It floats over the window, so it covers the tab's page panel as a floating side peek does, and has a page
 * panel of its own. It fades and scales in as ⌘K does, and leaves the same way faster, showing its last page until it
 * is gone; without motion, under `prefers-reduced-motion`, it goes at once.
 */
const CenterPeek: React.FC<TPeekProps> = (props) => {
	const { shell, target, setTarget } = props;
	// The page shown, which stays while the peek leaves
	const [shown, setShown] = React.useState(target);
	if (target != null && target !== shown) {
		setShown(target);
	}
	const isLeaving = target == null && shown != null;
	if (isLeaving && prefersReducedMotion()) {
		setShown(null);
	}
	if (shown == null) {
		return null;
	}
	return (
		<DialogPrimitive.Root
			open={!isLeaving}
			onOpenChange={(isOpen) => !isOpen && setTarget(null)}
			onOpenChangeComplete={(isOpen) => !isOpen && setShown(null)}
		>
			<DialogPrimitive.Portal>
				<DialogPrimitive.Backdrop className={BACKDROP_MOTION} />
				<DialogPrimitive.Viewport className="pointer-events-none fixed inset-0 z-(--z-dialog) flex items-center justify-center px-12 py-18">
					<DialogPrimitive.Popup
						aria-label="Center peek"
						aria-hidden={isLeaving || undefined}
						className={cn(
							'bg-base-200 text-base-content border-base-content/13 shadow-overlay pointer-events-auto flex h-full w-full max-w-250 flex-col overflow-hidden rounded-(--radius-panel) border-[0.5px] outline-none',
							POPUP_MOTION
						)}
					>
						<PeekBody shell={shell} target={shown} setTarget={setTarget} isSide={false} />
					</DialogPrimitive.Popup>
				</DialogPrimitive.Viewport>
			</DialogPrimitive.Portal>
		</DialogPrimitive.Root>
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
 * What a peek shows: a page pane with the peek's bar on top and the page under it, with the page panel as in any page
 * pane. The side peek's bar is its side surface's, with Close on its left; the center peek closes as a dialog.
 */
const PeekBody: React.FC<TPeekProps & { target: TPeekTarget; isSide: boolean }> = (props) => {
	const { shell, target, setTarget, isSide } = props;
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

	// Keys in a popup, which React passes up from its portal, and keys typed into text are theirs
	const onKeyDown = (event: React.KeyboardEvent): void => {
		const inside = event.target instanceof Node && boxRef.current?.contains(event.target) === true;
		if (event.defaultPrevented || !inside || isTyping(event.target)) {
			return;
		}
		if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
			event.preventDefault();
			go(event.key === 'ArrowUp' ? previous : next);
		}
	};

	const controls = (
		<>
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
		</>
	);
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
				pane="peek"
				header={
					isSide ? (
						<SideSurfaceBar>{controls}</SideSurfaceBar>
					) : (
						<div className="flex h-11 shrink-0 items-center gap-0.5 px-2">{controls}</div>
					)
				}
				panel={{ path: target.path, views: PAGE_VIEWS }}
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
