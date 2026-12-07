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
	PLACE_ICONS,
	ToolbarMenuButton,
	ToolbarSeparator,
	WindowHeader
} from '@/components';
import { deviceRecord, isFiniteNumber } from '@/environment';
import { cn } from '@/lib';
import { DatabasePage, PageView } from '../page';
import {
	OPEN_MODES,
	openMode,
	useWorkspace,
	type TOpenPagesIn,
	type TPeekTarget
} from '../workspace';
import { DATABASE_VIEWS, PAGE_VIEWS, PagePane } from './PagePane';
import type { ShellCx } from './ShellCx';
import { sidePeekWidth, useSideWidth } from './side-placement';
import { isTyping, SideSurface, SideSurfaceBar, type TSideResize } from './SideSurface';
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
	// The page panel inside it, which widens it by its own width while it shows; and the tab's, beside the tab's page,
	// which shares what a narrow window leaves with the peek's, see `sidePeekWidth`
	const panel = useFeatureState(shell.$pagePanel);
	const panelWidth = target != null && shell.showsPanel('peek') ? panel.width : 0;
	const tabPanelWidth = shell.showsPanel('tab') ? panel.width : 0;
	const fit = React.useCallback(
		(cardWidth: number) =>
			sidePeekWidth(cardWidth, { page: width, panel: panelWidth, tabPanel: tabPanelWidth }),
		[width, panelWidth, tabPanelWidth]
	);
	const shownWidth = useSideWidth(card, fit);
	useSidebarForPeek(shell, target != null ? width + panelWidth : null, tabPanelWidth);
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
 * the sidebar gives way while the peek needs its room, see `ShellCx.fitSidebar`
 */
function useSidebarForPeek(shell: ShellCx, peekWidth: number | null, tabPanelWidth: number): void {
	React.useEffect(() => {
		shell.setPeekRoom(peekWidth == null ? null : { width: peekWidth, tabPanel: tabPanelWidth });
	}, [shell, peekWidth, tabPanelWidth]);
	// Gone with the peek, such as for Settings, the sidebar comes back
	React.useEffect(() => () => shell.setPeekRoom(null), [shell]);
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
 * wide. It floats over the window, the tab's page and its panel dimmed under it, and has a page panel of its own. It fades and scales in as ⌘K does, and leaves the same way faster, showing its last page until it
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
							'bg-base-200 text-base-content border-separator shadow-overlay pointer-events-auto flex h-full w-full max-w-250 flex-col overflow-hidden rounded-(--radius-panel) border-[0.5px] outline-none',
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

	// Open as full page stays one click in every peek, a ⌥-click's too, which has no mode to switch. The switch beside
	// it picks the view's way to open rows, so it reads as Notion's ⌄ choice, its mode's icon with ⌄, behind a hairline,
	// rather than as a second button of the same window glyph.
	const controls = (
		<>
			<IconButton label="Open as full page" size="large" onClick={openFull}>
				<PLACE_ICONS.full_page />
			</IconButton>
			{isRow ? <ToolbarSeparator /> : null}
			{isRow ? (
				<Menu>
					<MenuTrigger
						// As tall as the bar's buttons, its ⌄ lighter than the mode it switches
						render={
							<ToolbarMenuButton
								aria-label="Switch peek mode"
								className="h-(--h-control-large) gap-0.5 px-1 [&>svg:last-child]:opacity-60"
							/>
						}
					>
						<ModeIcon className="text-muted size-(--icon-bar)" />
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
					<ToolbarSeparator />
					<IconButton
						label="Previous page"
						size="large"
						disabled={previous == null}
						onClick={() => go(previous)}
					>
						<ChevronUpIcon />
					</IconButton>
					<IconButton
						label="Next page"
						size="large"
						disabled={next == null}
						onClick={() => go(next)}
					>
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
						<WindowHeader isDragRegion={false} className="px-2">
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
