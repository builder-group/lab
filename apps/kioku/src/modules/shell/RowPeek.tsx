import { Dialog as DialogPrimitive } from '@base-ui/react/dialog';
import { useCompute, useFeatureState } from 'feature-react/state';
import React from 'react';
import {
	ChevronDownIcon,
	ChevronUpIcon,
	IconButton,
	Menu,
	MenuContent,
	MenuGroup,
	MenuLabel,
	MenuRadioGroup,
	MenuRadioItem,
	MenuTrigger,
	ToolbarCapsule,
	WindowHeader
} from '@/components';
import { deviceRecord, isFiniteNumber } from '@/environment';
import { cn, isTypingTarget } from '@/lib';
import { PLACE_ICONS } from '@/ui';
import { DatabasePage, PageView } from '../page';
import {
	OPEN_MODES,
	openMode,
	opensPage,
	useWorkspace,
	type TOpenPagesIn,
	type TOpenTarget,
	type TPeekTarget
} from '../workspace';
import { DATABASE_VIEWS, PAGE_VIEWS, PagePane } from './PagePane';
import type { ShellCx } from './ShellCx';
import { centerPeekBox, sidePeekWidth, useSideWidth } from './side-placement';
import { SideSurface, SideSurfaceBar, type TSideResize } from './SideSurface';
import { PageActions } from './TopBar';

/**
 * The workspace's peek, Notion's side and center peek: the page in `WorkspaceCx.$peek`, editable, beside the current
 * tab's or over it, with Notion's bar: open as a full page, the way the view opens its rows, and the rows before and
 * after, then the page's own actions on the right, as the tab's top bar has them. ↑ and ↓ move between rows while the
 * keys aren't in its text. `card` is the tab's card, which holds the side peek beside the tab's pane.
 */
export const RowPeek: React.FC<{
	shell: ShellCx;
	card: HTMLElement | null;
}> = (props) => {
	const { shell, card } = props;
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
				card={card}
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
 * The side peek, a side surface that always docks, as Notion's does: part of the tab's card behind a separator line,
 * below the window's tabs, since it is opened from the tab's page and its ↑ ↓ walk the view it came from. It keeps
 * its width in a narrow window, where the sidebar gives way to it first and then the tab's page narrows, down to
 * `PAGE_BESIDE_PEEK`. It is a page pane with a page panel of its own, docked inside it, and it widens by the panel
 * while that shows, so its page keeps its width, as Notion's peek does. Its width is kept per device. Closing it eases
 * it shut, showing its last page until it is gone.
 */
const SidePeek: React.FC<TPeekProps & { card: HTMLElement | null }> = (props) => {
	const { shell, card, target, setTarget } = props;
	// The page shown, which stays while the peek eases shut
	const [shown, setShown] = React.useState(target);
	if (target != null && target !== shown) {
		setShown(target);
	}
	const onHidden = React.useCallback(() => setShown(null), []);
	const [width, setWidth] = React.useState(() =>
		Math.min(PEEK_WIDTH_RANGE.max, Math.max(PEEK_WIDTH_RANGE.min, PEEK_WIDTH.read()))
	);
	// The page panel inside it, which widens it by its own width while it shows, see `sidePeekWidth`; the tab's gives
	// it its place, see `PagePanelCx.isShown`
	const panel = useFeatureState(shell.pagePanel.$state);
	const panelWidth = target != null && shell.pagePanel.isShown('peek') ? panel.width : 0;
	const fit = React.useCallback(
		(cardWidth: number) => sidePeekWidth(cardWidth, { page: width, panel: panelWidth }),
		[width, panelWidth]
	);
	const shownWidth = useSideWidth(card, fit);
	useSidebarForPeek(shell, target != null ? width + panelWidth : null);
	// Its edge sizes the peek's page, the panel keeping its own width beside it
	const resize = React.useMemo<TSideResize>(
		() => ({
			label: 'Resize side peek',
			min: PEEK_WIDTH_RANGE.min + panelWidth,
			max: PEEK_WIDTH_RANGE.max + panelWidth,
			onResize: (next) => setWidth(next - panelWidth),
			onResizeEnd: (next) => {
				setWidth(next - panelWidth);
				PEEK_WIDTH.write(next - panelWidth);
			}
		}),
		[panelWidth]
	);

	return (
		<SideSurface
			label="Side peek"
			isShown={target != null}
			width={shownWidth}
			resize={resize}
			onClose={() => setTarget(null)}
			closeShortcut="Esc"
			isEscapeFromOutside
			onHidden={onHidden}
		>
			{shown != null ? (
				<PeekBody shell={shell} target={shown} setTarget={setTarget} isSide />
			) : null}
		</SideSurface>
	);
};

/**
 * Tells the shell what the side peek, `peekWidth` wide with its panel or `null` while closed, takes of the window, so
 * the sidebar gives way while the peek needs its room, see `SidebarFrameCx.fit`
 */
function useSidebarForPeek(shell: ShellCx, peekWidth: number | null): void {
	React.useEffect(() => {
		shell.window.sidebar.setPeekRoom(peekWidth);
	}, [shell, peekWidth]);
	// Gone with the peek, such as for Settings, the sidebar comes back
	React.useEffect(() => () => shell.window.sidebar.setPeekRoom(null), [shell]);
}

// The widths it can be dragged to, kept on the device
const PEEK_WIDTH_RANGE = { min: 360, max: 1200 } as const;

const PEEK_WIDTH = deviceRecord({
	name: 'peek-width',
	version: 1,
	is: (value): value is number => isFiniteNumber(value) && value > 0,
	fallback: 560
});

/**
 * The center peek, a dialog over the window, Notion's size: 72px from the window's top and bottom and at most 1000px
 * wide, placed clear of the sidebar or well over it, see `centerPeekBox`. It floats over the window, dimmed under it as
 * under any dialog, and has a page panel of its own. It moves by the overlays'
 * one rule, as ⌘K does, on every open and close: its root stays mounted, so Base UI marks its first frame as the start
 * of the transition, and it shows its last page until it is gone. Under Reduce Motion it only fades.
 */
const CenterPeek: React.FC<TPeekProps> = (props) => {
	const { shell, target, setTarget } = props;
	// The page shown, which stays while the peek leaves
	const [shown, setShown] = React.useState(target);
	if (target != null && target !== shown) {
		setShown(target);
	}
	const isSidebarOpen = useFeatureState(shell.window.sidebar.$isOpen);
	const sidebarWidth = useFeatureState(shell.window.sidebar.$width);
	const box = centerPeekBox(useWindowWidth(), isSidebarOpen ? sidebarWidth : 0);
	return (
		<DialogPrimitive.Root
			open={target != null}
			onOpenChange={(isOpen) => !isOpen && setTarget(null)}
			onOpenChangeComplete={(isOpen) => !isOpen && setShown(null)}
		>
			<DialogPrimitive.Portal>
				<DialogPrimitive.Backdrop className={BACKDROP_MOTION} />
				<DialogPrimitive.Viewport
					className="pointer-events-none fixed inset-0 z-(--z-dialog) flex items-center py-18"
					style={{ paddingLeft: box.left }}
				>
					<DialogPrimitive.Popup
						data-slot="center-peek"
						aria-label="Center peek"
						aria-hidden={target == null || undefined}
						className={cn(
							'bg-base-200 text-base-content border-separator shadow-overlay pointer-events-auto flex h-full flex-col overflow-hidden rounded-(--radius-panel) border-[0.5px] outline-none',
							POPUP_MOTION
						)}
						style={{ width: box.width }}
					>
						{shown != null ? (
							<PeekBody shell={shell} target={shown} setTarget={setTarget} isSide={false} />
						) : null}
					</DialogPrimitive.Popup>
				</DialogPrimitive.Viewport>
			</DialogPrimitive.Portal>
		</DialogPrimitive.Root>
	);
};

/** The window's width, followed as it resizes */
function useWindowWidth(): number {
	return React.useSyncExternalStore(
		(onChange) => {
			window.addEventListener('resize', onChange);
			return () => window.removeEventListener('resize', onChange);
		},
		() => window.innerWidth
	);
}

// A dialog's motion, the overlays' one rule: the backdrop and the peek fade, out faster than in
const BACKDROP_MOTION = 'overlay-motion fixed inset-0 z-(--z-dialog) bg-black/40';
const POPUP_MOTION = 'overlay-motion';

/**
 * What a peek shows: a page pane with the peek's bar on top and the page under it, with the page panel as in any page
 * pane. The side peek's bar is its side surface's, with Close on its left; the center peek closes as a dialog.
 */
const PeekBody: React.FC<TPeekProps & { target: TPeekTarget; isSide: boolean }> = (props) => {
	const { shell, target, setTarget, isSide } = props;
	const workspace = useWorkspace();
	const boxRef = React.useRef<HTMLDivElement>(null);
	const isDatabase = useCompute(
		workspace.tree.$files,
		() => workspace.tree.entry(target.path)?.kind === 'database',
		[target.path]
	);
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
	const openFull = (openIn: TOpenTarget): void => {
		workspace.tabs.open(target.path, openIn);
		// Where the tab shows the page already; elsewhere it left the peek with the page before, for Back to bring back
		if (openIn === 'current-tab') {
			setTarget(null);
		}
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
		if (event.defaultPrevented || !inside || isTypingTarget(event.target)) {
			return;
		}
		if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
			event.preventDefault();
			go(event.key === 'ArrowUp' ? previous : next);
		}
	};

	// Open as full page stays one click in every peek, a ⌥-click's too, which has no mode to switch. The switch beside
	// it on the same plate picks the view's way to open rows, an icon button showing that way's icon, as Notion's peek
	// has it, with no ⌄ that would read as a third arrow. Previous and next are a pair of their own, set apart from it,
	// so the peek's bar reads as Notion's: how the page shows, then where to go.
	const controls = (
		<>
			<ToolbarCapsule aria-label="Peek">
				<IconButton label="Open as full page" {...opensPage(openFull)}>
					<PLACE_ICONS.full_page />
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
											openFull('current-tab');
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
			</ToolbarCapsule>
			{isRow ? (
				<ToolbarCapsule aria-label="Pages in the view" className="ml-1.5">
					<IconButton
						label="Previous page"
						isDisabled={previous == null}
						onClick={() => go(previous)}
					>
						<ChevronUpIcon />
					</IconButton>
					<IconButton label="Next page" isDisabled={next == null} onClick={() => go(next)}>
						<ChevronDownIcon />
					</IconButton>
				</ToolbarCapsule>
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
						<WindowHeader isDragRegion={false}>
							<div className="flex min-w-0 flex-1 items-center gap-0.5">{controls}</div>
						</WindowHeader>
					)
				}
				panel={{ path: target.path, views: isDatabase ? DATABASE_VIEWS : PAGE_VIEWS }}
			>
				{(panel) =>
					// A database opened in the peek from a view block's menu shows as on its own page, as Notion's does
					isDatabase ? (
						<DatabasePage key={target.path} folder={target.path} panel={panel} />
					) : (
						<PageView
							key={workspace.paths.pageKey(target.path)}
							path={target.path}
							isPeek
							panel={panel}
						/>
					)
				}
			</PagePane>
		</div>
	);
};
