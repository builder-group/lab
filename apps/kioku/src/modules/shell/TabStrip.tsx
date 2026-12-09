import { useCompute, useFeatureState } from 'feature-react/state';
import React from 'react';
import { flushSync } from 'react-dom';
import {
	ArrowLeftIcon,
	ArrowRightIcon,
	ArrowRightToLineIcon,
	CircleXIcon,
	ClipboardCopyIcon,
	ContextMenu,
	ContextMenuContent,
	ContextMenuTrigger,
	CopyIcon,
	copyText,
	GitCompareArrowsIcon,
	HistoryIcon,
	IconButton,
	Kbd,
	MenuItem,
	MenuSeparator,
	MenuShortcut,
	PanelLeftIcon,
	PlusIcon,
	SettingsIcon,
	TabTrack,
	ToolbarCapsule,
	WINDOW_TAB,
	XIcon
} from '@/components';
import { hasTrafficLights } from '@/environment';
import { cn } from '@/lib';
import {
	findNode,
	modeOf,
	PageIcon,
	pageName,
	parseReviewPlace,
	reviewTitle,
	useShownTitle,
	useWorkspace,
	type TabsCx,
	type TTab
} from '../workspace';
import { HomeButton } from './home/HomeWindow';
import type { ShellCx } from './ShellCx';

/**
 * The 40px tab band at the top of the window, on the window background: the sidebar toggle and back and forward on
 * one capsule in a column as wide as the sidebar, Home on a round plate, then the tabs, the library's `WINDOW_TAB`, and
 * New tab on a round plate, macOS 27's toolbar without glass at the tabs' height. Tabs share the width from 180px down
 * to 100px, then scroll, and grow in and shrink away as they open and close. Empty space in the band drags the window.
 */
export const TabStrip: React.FC<{ shell: ShellCx }> = (props) => {
	const { shell } = props;
	const { tabs } = useWorkspace();
	const { list, currentId } = useFeatureState(tabs.$tabs);
	const shown = useLeavingTabs(list);
	const isCommandHeld = useIsCommandHeld();
	const listRef = React.useRef<HTMLDivElement>(null);
	const startDrag = useTabReorder(tabs, listRef);

	// Keeps the current tab in view when there are more than fit
	React.useEffect(() => {
		listRef.current
			?.querySelector('[role="tab"][aria-selected="true"]')
			?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
	}, [currentId, list.length]);

	return (
		<div
			data-tauri-drag-region
			className="density-bar bg-base-300 flex h-(--h-tab-band) w-full shrink-0 items-center"
		>
			<TabControls shell={shell} tabs={tabs} />
			<HomeButton onClick={() => shell.showHome()} />
			{/* The tabs and New tab on one track, as Safari's tab bar without glass */}
			<TabTrack className="min-w-0 shrink">
				<div
					ref={listRef}
					data-tauri-drag-region
					role="tablist"
					aria-label="Tabs"
					className="scrollbar-hide flex h-full min-w-0 shrink items-stretch overflow-x-auto"
				>
					{shown.map(({ tab, isLeaving }) => {
						const index = list.indexOf(tab);
						return (
							<StripTab
								key={tab.id}
								tab={tab}
								tabs={tabs}
								isCurrent={tab.id === currentId}
								isLeaving={isLeaving}
								isLast={index === list.length - 1}
								hasOthers={list.length > 1}
								// ⌘1 to ⌘8 by place, ⌘9 the last, as browsers do
								digit={isCommandHeld && !isLeaving ? jumpDigit(index, list.length) : null}
								onSelect={() => tabs.select(tab.id)}
								onPointerDown={(e) => startDrag(e, tab.id)}
							/>
						);
					})}
				</div>
				<IconButton
					label="New tab"
					shortcut="⌘T"
					className="group-plate shrink-0 rounded-full"
					onClick={() => shell.run('new_tab')}
				>
					<PlusIcon />
				</IconButton>
			</TabTrack>
			<div data-tauri-drag-region className="h-full min-w-2 flex-1" />
		</div>
	);
};

/**
 * The tabs to draw: the open ones, and for a moment after closing each closed one in its old place, so it can
 * shrink away rather than vanish
 */
function useLeavingTabs(list: TTab[]): { tab: TTab; isLeaving: boolean }[] {
	const [leaving, setLeaving] = React.useState<{ tab: TTab; after: string | null }[]>([]);
	const [previous, setPrevious] = React.useState(list);
	if (previous !== list) {
		const ids = new Set(list.map((t) => t.id));
		const gone = previous
			.map((tab, i) => ({ tab, after: previous[i - 1]?.id ?? null }))
			.filter(({ tab }) => !ids.has(tab.id));
		setPrevious(list);
		if (gone.length > 0) {
			setLeaving((current) => [...current, ...gone]);
		}
	}
	React.useEffect(() => {
		if (!leaving.length) {
			return;
		}
		const timer = window.setTimeout(() => setLeaving([]), 160);
		return () => window.clearTimeout(timer);
	}, [leaving]);

	const shown = list.map((tab) => ({ tab, isLeaving: false }));
	for (const { tab, after } of leaving) {
		if (shown.some((s) => s.tab.id === tab.id)) {
			continue;
		}
		const at = after == null ? 0 : shown.findIndex((s) => s.tab.id === after) + 1;
		shown.splice(at > 0 || after == null ? at : shown.length, 0, { tab, isLeaving: true });
	}
	return shown;
}

/**
 * The sidebar toggle and back and forward, lined up with the sidebar after the traffic lights. On Home too, in the same
 * place, so the window keeps its way back where it always is: there Back and the sidebar toggle go back to the pages,
 * the toggle with the sidebar shown, and Forward has nothing to go to.
 */
export const TabControls: React.FC<{ shell: ShellCx; tabs: TabsCx; isHome?: boolean }> = (
	props
) => {
	const { shell, tabs, isHome = false } = props;
	const isSidebarOpen = useFeatureState(shell.$isSidebarOpen);
	const sidebarWidth = useFeatureState(shell.$sidebarWidth);
	const isResizing = useFeatureState(shell.$isSidebarResizing);
	const hasBack = useCompute(tabs.$current, (tab) => tab.back.length > 0);
	const hasForward = useCompute(tabs.$current, (tab) => tab.forward.length > 0);
	const canGoBack = isHome || hasBack;
	const canGoForward = !isHome && hasForward;

	return (
		<div
			data-tauri-drag-region
			style={{ width: isSidebarOpen ? sidebarWidth : undefined }}
			className={cn(
				'ease-out-quint flex h-full shrink-0 items-center overflow-hidden transition-[width,padding] motion-reduce:transition-none',
				isSidebarOpen
					? cn('duration-base pr-2', hasTrafficLights ? 'pl-19' : 'pl-4')
					: cn('duration-fast pr-3', hasTrafficLights ? 'w-45.5 pl-19' : 'w-26 pl-2'),
				isResizing && 'transition-none'
			)}
		>
			<ToolbarCapsule
				aria-label="Navigation"
				className={cn(isSidebarOpen ? 'ml-auto' : hasTrafficLights && 'ml-2.5')}
			>
				<IconButton
					label={isSidebarOpen && !isHome ? 'Hide sidebar' : 'Show sidebar'}
					shortcut="⌘\"
					onClick={() => shell.run('toggle_sidebar')}
				>
					<PanelLeftIcon />
				</IconButton>
				<IconButton
					label="Back"
					shortcut="⌘["
					disabled={!canGoBack}
					onClick={() => shell.run('back')}
				>
					<ArrowLeftIcon />
				</IconButton>
				<IconButton
					label="Forward"
					shortcut="⌘]"
					disabled={!canGoForward}
					onClick={() => shell.run('forward')}
				>
					<ArrowRightIcon />
				</IconButton>
			</ToolbarCapsule>
		</div>
	);
};

const StripTab: React.FC<TStripTabProps> = (props) => {
	const { tab, tabs, isCurrent, isLeaving, isLast, hasOthers, digit, onSelect, onPointerDown } =
		props;
	const workspace = useWorkspace();
	const kind = useCompute(
		workspace.tree.$tree,
		(tree) => (tab.path == null ? 'page' : (findNode(tree, tab.path)?.kind ?? 'page')),
		[tab.path]
	);
	const review = parseReviewPlace(tab.path);
	const mode = modeOf(tab.path);
	const shownName = useShownTitle(
		mode === 'pages' ? tab.path : null,
		tab.path == null ? '' : workspace.tree.pageTitle(tab.path)
	);
	const title =
		tab.path == null
			? 'New tab'
			: review != null
				? reviewTitle(review, (path) => workspace.tree.pageTitle(path))
				: mode === 'pages'
					? pageName(shownName)
					: MODE_TITLES[mode];

	const copyPath = (): void => {
		if (tab.path == null || mode !== 'pages') {
			return;
		}
		void copyText(tab.path, 'path');
	};

	const face = (
		<span className="flex h-full min-w-0 flex-1 items-center gap-1.5">
			{review != null ? (
				<GitCompareArrowsIcon className="size-(--icon-row) shrink-0 text-current" />
			) : mode === 'versions' ? (
				<HistoryIcon className="size-(--icon-row) shrink-0 text-current" />
			) : mode === 'settings' ? (
				<SettingsIcon className="size-(--icon-row) shrink-0 text-current" />
			) : tab.path != null ? (
				<PageIcon path={tab.path} kind={kind} className="text-current" />
			) : null}
			{/* A label too long for the tab fades out over its end, as Safari's do and the sidebar's rows */}
			{/* Under the pointer the fade ends before the tab's ×, which shows over its end */}
			<span className="label-fade flex-1 group-hover/tab:[--mask-fade-ramp:44px]">{title}</span>
			{digit != null ? (
				<Kbd variant="chip" aria-hidden className="shrink-0">
					{digit}
				</Kbd>
			) : null}
		</span>
	);

	// The library's window tab, which grows in from nothing when it opens and shrinks away when it closes
	const chip = cn(
		WINDOW_TAB,
		'group/tab flex h-full w-45 max-w-45 min-w-25 shrink items-center justify-start overflow-hidden data-dragging:z-10',
		'ease-out-quint transition-[color,background-color,border-color,box-shadow,max-width,min-width,opacity] [transition-duration:100ms,100ms,100ms,100ms,var(--duration-fast),var(--duration-fast),var(--duration-fast)] motion-reduce:[transition-duration:100ms,100ms,100ms,100ms,0s,0s,var(--duration-fast)] starting:max-w-0 starting:min-w-0 starting:opacity-0'
	);

	if (isLeaving) {
		return (
			<div
				aria-hidden
				data-selected={isCurrent ? '' : undefined}
				className={cn(chip, 'pointer-events-none max-w-0 min-w-0 opacity-0')}
			>
				{face}
			</div>
		);
	}

	return (
		<ContextMenu>
			<ContextMenuTrigger
				render={
					<div
						role="tab"
						aria-selected={isCurrent}
						data-selected={isCurrent ? '' : undefined}
						aria-label={title}
						// One stop in the Tab order, the current tab, as a tab list's: the arrows move between tabs
						tabIndex={isCurrent ? 0 : -1}
						onPointerDown={onPointerDown}
						// Leaves the focus where it was, such as in the page, and keeps a middle press from scrolling
						onMouseDown={(e) => e.preventDefault()}
						// Middle click closes
						onMouseUp={(e) => {
							if (e.button === 1) {
								tabs.close(tab.id);
							}
						}}
						onKeyDown={(e) => {
							if (e.key === 'Enter' || e.key === ' ') {
								e.preventDefault();
								onSelect();
							} else if (focusNeighbor(e.currentTarget, e.key)) {
								e.preventDefault();
							}
						}}
						className={chip}
					/>
				}
			>
				{face}
				{digit == null ? (
					<span className="pointer-events-none absolute inset-y-0 right-[calc(var(--group-inset)+2px)] flex items-center opacity-0 transition-opacity duration-100 group-hover/tab:pointer-events-auto group-hover/tab:opacity-100 focus-within:pointer-events-auto focus-within:opacity-100">
						<IconButton
							label="Close tab"
							shortcut={isCurrent ? '⌘W' : undefined}
							variant="bare"
							// size: a tab's ×, inside the tab
							size="small"
							// Not a stop of its own in the Tab order: ⌘W closes the tab the keys are on
							tabIndex={-1}
							onPointerDown={(e) => e.stopPropagation()}
							onClick={() => tabs.close(tab.id)}
							className="text-subtle focus-visible:outline-ring-inset"
						>
							<XIcon className="size-(--icon-sm)" />
						</IconButton>
					</span>
				) : null}
			</ContextMenuTrigger>
			<ContextMenuContent className="w-(--w-menu-sm)">
				<MenuItem onClick={() => tabs.close(tab.id)}>
					<XIcon />
					Close
					{isCurrent ? <MenuShortcut>⌘W</MenuShortcut> : null}
				</MenuItem>
				<MenuItem disabled={!hasOthers} onClick={() => tabs.closeOthers(tab.id)}>
					<CircleXIcon />
					Close others
				</MenuItem>
				<MenuItem disabled={isLast} onClick={() => tabs.closeToRight(tab.id)}>
					<ArrowRightToLineIcon />
					Close to the right
				</MenuItem>
				<MenuSeparator />
				{/* Versions and Settings have one tab each */}
				<MenuItem disabled={mode !== 'pages'} onClick={() => tabs.duplicate(tab.id)}>
					<CopyIcon />
					Duplicate
				</MenuItem>
				<MenuItem disabled={tab.path == null || mode !== 'pages'} onClick={copyPath}>
					<ClipboardCopyIcon />
					Copy page path
				</MenuItem>
			</ContextMenuContent>
		</ContextMenu>
	);
};

interface TStripTabProps {
	tab: TTab;
	tabs: TabsCx;
	isCurrent: boolean;
	/** Closed a moment ago and shrinking away */
	isLeaving: boolean;
	isLast: boolean;
	hasOthers: boolean;
	/** The ⌘ digit that jumps to the tab, shown while ⌘ is held */
	digit: number | null;
	/** Selects the tab, as Enter does on it */
	onSelect: () => void;
	onPointerDown: (e: React.PointerEvent<HTMLElement>) => void;
}

const MODE_TITLES = { versions: 'Versions', settings: 'Settings' } as const;

/**
 * Moves focus to the tab beside `tab` for ← and →, or to the first or last for Home and End, without selecting it, as
 * a tab list's keys do; Enter or Space selects it. Answers whether the key was one of them.
 */
function focusNeighbor(tab: HTMLElement, key: string): boolean {
	const all = Array.from(
		tab.closest('[role="tablist"]')?.querySelectorAll<HTMLElement>('[role="tab"]') ?? []
	);
	const at = all.indexOf(tab);
	const next =
		key === 'ArrowRight'
			? all[at + 1]
			: key === 'ArrowLeft'
				? all[at - 1]
				: key === 'Home'
					? all[0]
					: key === 'End'
						? all.at(-1)
						: undefined;
	if (next == null) {
		return key === 'ArrowRight' || key === 'ArrowLeft';
	}
	next.focus();
	next.scrollIntoView({ block: 'nearest', inline: 'nearest' });
	return true;
}

function jumpDigit(index: number, count: number): number | null {
	if (index === count - 1 && count >= 9) {
		return 9;
	}
	return index < 8 ? index + 1 : null;
}

/** Whether ⌘ alone is held, to show the tabs' jump digits */
function useIsCommandHeld(): boolean {
	const [isHeld, setIsHeld] = React.useState(false);
	React.useEffect(() => {
		const update = (e: KeyboardEvent): void =>
			setIsHeld(e.metaKey && !e.altKey && !e.ctrlKey && !e.shiftKey);
		const release = (): void => setIsHeld(false);
		window.addEventListener('keydown', update);
		window.addEventListener('keyup', update);
		window.addEventListener('blur', release);
		return () => {
			window.removeEventListener('keydown', update);
			window.removeEventListener('keyup', update);
			window.removeEventListener('blur', release);
		};
	}, []);
	return isHeld;
}

/**
 * Selects a tab on press and reorders it by dragging, once it has moved 4px. The tab follows the
 * pointer, and takes a neighbor's place once its middle passes the neighbor's.
 */
function useTabReorder(
	tabs: TabsCx,
	listRef: React.RefObject<HTMLElement | null>
): (e: React.PointerEvent<HTMLElement>, id: string) => void {
	return React.useCallback(
		(e, id) => {
			if (e.button !== 0) {
				return;
			}
			tabs.select(id);
			const tab = e.currentTarget;
			const pointerId = e.pointerId;
			let originX = e.clientX;
			let isDragging = false;

			const row = (): HTMLElement[] =>
				Array.from(listRef.current?.querySelectorAll<HTMLElement>('[role="tab"]') ?? []);
			const onMove = (event: PointerEvent): void => {
				if (!isDragging) {
					if (Math.abs(event.clientX - originX) < 4) {
						return;
					}
					isDragging = true;
					tab.setPointerCapture(pointerId);
					tab.dataset['dragging'] = '';
				}
				const before = row();
				const index = before.indexOf(tab);
				const next = before[index + 1];
				const previous = before[index - 1];
				const middle = tab.offsetLeft + event.clientX - originX + tab.offsetWidth / 2;
				const target =
					next != null && middle > next.offsetLeft + next.offsetWidth / 2
						? index + 1
						: previous != null && middle < previous.offsetLeft + previous.offsetWidth / 2
							? index - 1
							: index;
				if (target !== index) {
					const left = tab.offsetLeft;
					// Rendered at once, so the tab is measured in its new place right away
					// eslint-disable-next-line @eslint-react/dom-no-flush-sync
					flushSync(() => tabs.move(id, target));
					originX += tab.offsetLeft - left;
				}
				// Kept within the row of tabs
				const after = row();
				const first = after[0] ?? tab;
				const last = after.at(-1) ?? tab;
				const offset = Math.min(
					Math.max(event.clientX - originX, first.offsetLeft - tab.offsetLeft),
					last.offsetLeft + last.offsetWidth - tab.offsetLeft - tab.offsetWidth
				);
				tab.style.translate = `${offset}px 0`;
			};
			const onEnd = (): void => {
				window.removeEventListener('pointermove', onMove);
				window.removeEventListener('pointerup', onEnd);
				window.removeEventListener('pointercancel', onEnd);
				tab.style.translate = '';
				delete tab.dataset['dragging'];
			};
			window.addEventListener('pointermove', onMove);
			window.addEventListener('pointerup', onEnd);
			window.addEventListener('pointercancel', onEnd);
		},
		[tabs, listRef]
	);
}
