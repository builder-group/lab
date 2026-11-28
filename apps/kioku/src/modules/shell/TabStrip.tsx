import { useCompute, useFeatureState } from 'feature-react/state';
import { ArrowLeft, ArrowRight, GitCompareArrows, PanelLeft, Plus, X } from 'lucide-react';
import React from 'react';
import { flushSync } from 'react-dom';
import {
	ContextMenu,
	ContextMenuContent,
	ContextMenuTrigger,
	IconButton,
	Kbd,
	MenuItem,
	MenuSeparator,
	MenuShortcut,
	toasts,
	Tooltip
} from '@/components';
import { hasTrafficLights } from '@/environment';
import { cn } from '@/lib';
import {
	findNode,
	PageIcon,
	pageTitle,
	parseReviewPlace,
	reviewTitle,
	useWorkspace,
	type TabsCx,
	type TTab
} from '../workspace';
import type { ShellCx } from './ShellCx';

/**
 * Capy's 40px tab band at the top of the window, on the window background: the sidebar toggle and back and forward
 * in a column as wide as the sidebar, then the tabs. Like Notion's, the current tab is part of the panel below it,
 * and tabs share the width from 180px down to 100px, then scroll. Empty space in the band drags the window.
 */
export const TabStrip: React.FC<{ shell: ShellCx }> = (props) => {
	const { shell } = props;
	const { tabs } = useWorkspace();
	const { list, currentId } = useFeatureState(tabs.$tabs);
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
		<div data-tauri-drag-region className="bg-chrome flex h-10 w-full shrink-0 items-center">
			<TabControls shell={shell} tabs={tabs} />
			{/*
			 * Reaches 1px into the panel, where the current tab covers the panel's top edge. The padding left clears
			 * the panel's rounded corner.
			 */}
			<div
				ref={listRef}
				data-tauri-drag-region
				role="tablist"
				aria-label="Tabs"
				className="scrollbar-hide relative z-10 -mb-px flex h-[calc(100%+1px)] min-w-0 shrink items-end gap-0.5 overflow-x-auto pr-1 pl-3"
			>
				{list.map((tab, index) => (
					<StripTab
						key={tab.id}
						tab={tab}
						tabs={tabs}
						isCurrent={tab.id === currentId}
						isLast={index === list.length - 1}
						hasOthers={list.length > 1}
						// ⌘1 to ⌘8 by place, ⌘9 the last, like Capy
						digit={isCommandHeld ? jumpDigit(index, list.length) : null}
						onPointerDown={(e) => startDrag(e, tab.id)}
					/>
				))}
			</div>
			<IconButton
				label="New tab"
				shortcut="⌘T"
				className="mx-1 shrink-0"
				onClick={() => shell.run('new_tab')}
			>
				<Plus />
			</IconButton>
			<div data-tauri-drag-region className="h-full min-w-2 flex-1" />
		</div>
	);
};

/** The sidebar toggle and back and forward, lined up with the sidebar after the traffic lights */
const TabControls: React.FC<{ shell: ShellCx; tabs: TabsCx }> = (props) => {
	const { shell, tabs } = props;
	const isSidebarOpen = useFeatureState(shell.$isSidebarOpen);
	const sidebarWidth = useFeatureState(shell.$sidebarWidth);
	const isResizing = useFeatureState(shell.$isSidebarResizing);
	const canGoBack = useCompute(tabs.$current, (tab) => tab.back.length > 0);
	const canGoForward = useCompute(tabs.$current, (tab) => tab.forward.length > 0);

	return (
		<div
			data-tauri-drag-region
			style={{ width: isSidebarOpen ? sidebarWidth : undefined }}
			className={cn(
				'ease-out-quint flex h-full shrink-0 items-center overflow-hidden transition-[width,padding]',
				isSidebarOpen
					? cn('duration-base pr-2', hasTrafficLights ? 'pl-19' : 'pl-4')
					: cn('duration-fast pr-3', hasTrafficLights ? 'w-45.5 pl-19' : 'w-26 pl-2'),
				isResizing && 'transition-none'
			)}
		>
			<span
				className={cn(
					'flex items-center',
					isSidebarOpen ? 'ml-auto' : hasTrafficLights && 'ml-2.5'
				)}
			>
				<IconButton
					label={isSidebarOpen ? 'Hide sidebar' : 'Show sidebar'}
					shortcut="⌘\"
					onClick={() => shell.toggleSidebar()}
				>
					<PanelLeft />
				</IconButton>
				<IconButton label="Back" shortcut="⌘[" disabled={!canGoBack} onClick={() => tabs.back()}>
					<ArrowLeft />
				</IconButton>
				<IconButton
					label="Forward"
					shortcut="⌘]"
					disabled={!canGoForward}
					onClick={() => tabs.forward()}
				>
					<ArrowRight />
				</IconButton>
			</span>
		</div>
	);
};

const StripTab: React.FC<TStripTabProps> = (props) => {
	const { tab, tabs, isCurrent, isLast, hasOthers, digit, onPointerDown } = props;
	const workspace = useWorkspace();
	const kind = useCompute(
		workspace.$tree,
		(tree) => (tab.path == null ? 'page' : (findNode(tree, tab.path)?.kind ?? 'page')),
		[tab.path]
	);
	const review = parseReviewPlace(tab.path);
	const title =
		tab.path == null ? 'New tab' : review != null ? reviewTitle(review) : pageTitle(tab.path);

	const copyPath = (): void => {
		if (tab.path == null || review != null) {
			return;
		}
		navigator.clipboard.writeText(tab.path).then(
			() => toasts.add({ title: 'Copied the page path', type: 'success' }),
			() => toasts.add({ title: "The path couldn't be copied", type: 'error' })
		);
	};

	return (
		<ContextMenu>
			<ContextMenuTrigger
				render={
					<div
						role="tab"
						aria-selected={isCurrent}
						aria-label={title}
						tabIndex={0}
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
								tabs.select(tab.id);
							}
						}}
						className={cn(
							'group/tab relative flex h-8 w-45 min-w-25 shrink cursor-pointer items-center rounded-t-(--radius-card) bg-(--tab-surface) text-sm font-medium transition-[color,background-color] duration-100 select-none',
							'focus-visible:outline-ring-inset outline-none data-dragging:z-10',
							isCurrent
								? // The panel's surface, edge and shadow, cut off at the bottom where the tab joins the panel
									'text-foreground shadow-card border-[0.5px] border-b-0 border-(--card-hairline) pb-px [--tab-surface:var(--panel)] [clip-path:inset(-2px_-2px_0_-2px)]'
								: 'text-tab-inactive-foreground hover:text-tab-hover-foreground mb-px [--tab-surface:transparent] hover:[--tab-surface:color-mix(in_oklch,var(--fg)_6%,var(--bg))]'
						)}
					/>
				}
			>
				<span className="flex h-full min-w-0 flex-1 items-center gap-1.5 px-2.5">
					{review != null ? (
						<GitCompareArrows className="size-(--icon-sm) shrink-0 text-current" />
					) : tab.path != null ? (
						<PageIcon
							path={tab.path}
							kind={kind}
							className="size-(--icon-sm) text-[13px] text-current"
						/>
					) : null}
					<span className="mask-fade-r min-w-0 flex-1 overflow-hidden whitespace-nowrap">
						{title}
					</span>
					{digit != null ? (
						<Kbd variant="chip" aria-hidden className="shrink-0">
							{digit}
						</Kbd>
					) : null}
				</span>
				{digit == null ? (
					<span className="mask-fade-l pointer-events-none absolute inset-y-0 right-1 flex items-center bg-(--tab-surface) pl-4 opacity-0 transition-[opacity,background-color] duration-100 group-hover/tab:pointer-events-auto group-hover/tab:opacity-100 focus-within:pointer-events-auto focus-within:opacity-100">
						<Tooltip content="Close tab" shortcut={isCurrent ? '⌘W' : undefined}>
							<button
								type="button"
								aria-label="Close tab"
								onPointerDown={(e) => e.stopPropagation()}
								onClick={() => tabs.close(tab.id)}
								className="text-muted-foreground-2 hover:text-foreground focus-visible:outline-ring-inset flex size-5 cursor-pointer items-center justify-center rounded outline-none"
							>
								<X className="size-3.5" />
							</button>
						</Tooltip>
					</span>
				) : null}
			</ContextMenuTrigger>
			<ContextMenuContent className="w-52">
				<MenuItem onClick={() => tabs.close(tab.id)}>
					Close
					{isCurrent ? <MenuShortcut>⌘W</MenuShortcut> : null}
				</MenuItem>
				<MenuItem disabled={!hasOthers} onClick={() => tabs.closeOthers(tab.id)}>
					Close others
				</MenuItem>
				<MenuItem disabled={isLast} onClick={() => tabs.closeToRight(tab.id)}>
					Close to the right
				</MenuItem>
				<MenuSeparator />
				<MenuItem onClick={() => tabs.duplicate(tab.id)}>Duplicate</MenuItem>
				<MenuItem disabled={tab.path == null || review != null} onClick={copyPath}>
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
	isLast: boolean;
	hasOthers: boolean;
	/** The ⌘ digit that jumps to the tab, shown while ⌘ is held */
	digit: number | null;
	onPointerDown: (e: React.PointerEvent<HTMLElement>) => void;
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
 * Selects a tab on press and reorders it by dragging, once it has moved 4px like Capy's. The tab follows the
 * pointer, and takes a neighbour's place once its middle passes the neighbour's.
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
