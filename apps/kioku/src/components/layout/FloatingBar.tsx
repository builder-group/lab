import React from 'react';
import { createPortal } from 'react-dom';
import { XIcon } from '../display/icons';
import { IconButton } from '../input/Button';
import { cn, useWhileShown } from '../lib';
import { useLibrary } from '../provider/LibraryProvider';

/**
 * Where floating bars show: bottom-center of a page's card, or of the peek's. It shows one bar at a time, the one with
 * the highest `priority`, the latest on a tie, and keeps the caret's line above it: the page's scroll gets room under
 * its end while a bar shows, and a caret moving under the bar scrolls up into view.
 */
export const FloatingBarHost: React.FC<TFloatingBarHostProps> = (props) => {
	const { className, children } = props;
	const [bars, setBars] = React.useState<TBarEntry[]>([]);
	const [slot, setSlot] = React.useState<HTMLDivElement | null>(null);
	const hostRef = React.useRef<HTMLDivElement>(null);
	const shown = React.useMemo(
		() =>
			bars.reduce<TBarEntry | null>(
				(top, bar) => (top == null || bar.priority >= top.priority ? bar : top),
				null
			)?.id ?? null,
		[bars]
	);
	const context = React.useMemo<TFloatingBarContext>(
		() => ({
			slot,
			shown,
			register: (id, priority) =>
				setBars((list) => [...list.filter((bar) => bar.id !== id), { id, priority }]),
			unregister: (id) => setBars((list) => list.filter((bar) => bar.id !== id))
		}),
		[slot, shown]
	);
	useCaretAboveBar(hostRef, slot, shown != null);
	return (
		<FloatingBarContext value={context}>
			<div
				ref={hostRef}
				data-floating-bar={shown != null ? '' : undefined}
				className={cn('relative', className)}
			>
				{children}
				<div
					ref={setSlot}
					className="pointer-events-none absolute inset-x-0 bottom-4 z-30 flex justify-center px-4"
				/>
			</div>
		</FloatingBarContext>
	);
};

interface TFloatingBarHostProps {
	className?: string;
	children: React.ReactNode;
}

/**
 * Kioku's bar for a temporary mode or a selection, floating at the bottom center of the page: what is going on on
 * the left, then its actions, and × when it can be left, which Escape does too. A bar that waits for a decision, such
 * as a page changed on both devices, has no ×. Only the host's highest `priority` shows, see `BAR_PRIORITY`; without
 * a host it renders nothing.
 */
export const FloatingBar: React.FC<TFloatingBarProps> = (props) => {
	const { label, priority, onClose, closeLabel: closeLabelProp, className, children } = props;
	const { labels } = useLibrary();
	const closeLabel = closeLabelProp ?? labels.close;
	const host = React.use(FloatingBarContext);
	const id = React.useId();
	const register = host?.register;
	const unregister = host?.unregister;
	const isShown = host?.shown === id;

	React.useLayoutEffect(() => {
		register?.(id, priority);
		return () => unregister?.(id);
	}, [register, unregister, id, priority]);

	// Escape leaves the shown bar, once a menu or field open over it has had the key. Not the Escape that brought it,
	// such as the one that turns a table's range into selected rows, which reaches the window after React showed it. A
	// bar in a tab kept hidden leaves Escape to the tab shown.
	useWhileShown(() => {
		if (!isShown || onClose == null) {
			return undefined;
		}
		const shownAt = performance.now();
		const onKeyDown = (e: KeyboardEvent): void => {
			if (e.key === 'Escape' && !e.defaultPrevented && e.timeStamp >= shownAt) {
				onClose();
			}
		};
		window.addEventListener('keydown', onKeyDown);
		return () => window.removeEventListener('keydown', onKeyDown);
	}, [isShown, onClose]);

	if (!isShown || host.slot == null) {
		return null;
	}
	return createPortal(
		<div
			role="toolbar"
			aria-label={label}
			className={cn(
				'bg-overlay text-base-content shadow-overlay border-separator animate-bar-in pointer-events-auto flex h-10 max-w-full min-w-0 items-center gap-0.5 rounded-(--radius-card) border-[0.5px] p-1 text-sm',
				className
			)}
		>
			{children}
			{onClose != null ? (
				<IconButton
					label={closeLabel}
					shortcut="Esc"
					size="regular"
					onClick={onClose}
					className="ml-0.5"
				>
					<XIcon />
				</IconButton>
			) : null}
		</div>,
		host.slot
	);
};

interface TFloatingBarProps {
	/** Names the bar for assistive tech, such as "Version" or "Selected pages" */
	label: string;
	priority: number;
	/** Leaves the mode or clears the selection, from × and Escape; none for a bar that waits for a decision */
	onClose?: () => void;
	/** The ×'s name, such as "Clear selection" */
	closeLabel?: string;
	className?: string;
	children: React.ReactNode;
}

/** What the bar is about, on its left: a mark and a short line, which gives way before the actions do */
export const FloatingBarLead: React.FC<{ children: React.ReactNode; title?: string }> = (props) => {
	const { children, title } = props;
	return (
		<span title={title} className="flex min-w-0 items-center gap-1.5 pr-1.5 pl-2">
			{children}
		</span>
	);
};

/**
 * Which bar shows when several want to: the mode the person entered over what it hides, then what they selected,
 * then what waits for them, the most pressing first
 */
export const BAR_PRIORITY = {
	/** An old version shown in place of the page, which hides everything else on it */
	version: 40,
	/** Selected rows in a database */
	selection: 30,
	/** The open page changed on this Mac and on another device */
	conflict: 20
} as const;

interface TBarEntry {
	id: string;
	priority: number;
}

interface TFloatingBarContext {
	slot: HTMLElement | null;
	shown: string | null;
	register: (id: string, priority: number) => void;
	unregister: (id: string) => void;
}

const FloatingBarContext = React.createContext<TFloatingBarContext | null>(null);

// The space kept between the caret's line and the bar
const CARET_GAP = 8;

/** Scrolls the page so the caret's line stays above the bar while one shows */
function useCaretAboveBar(
	hostRef: React.RefObject<HTMLElement | null>,
	slot: HTMLElement | null,
	isShown: boolean
): void {
	React.useEffect(() => {
		const host = hostRef.current;
		if (!isShown || host == null || slot == null) {
			return;
		}
		const keepAbove = (): void => {
			const bar = slot.firstElementChild;
			const selection = document.getSelection();
			if (bar == null || selection == null || selection.rangeCount === 0) {
				return;
			}
			const range = selection.getRangeAt(0);
			if (!host.contains(range.endContainer)) {
				return;
			}
			const caret = caretRect(range);
			const top = bar.getBoundingClientRect().top - CARET_GAP;
			if (caret == null || caret.bottom <= top) {
				return;
			}
			const scroller = (
				range.endContainer instanceof Element
					? range.endContainer
					: range.endContainer.parentElement
			)?.closest('[data-page-scroll]');
			scroller?.scrollBy({ top: caret.bottom - top });
		};
		document.addEventListener('selectionchange', keepAbove);
		keepAbove();
		return () => document.removeEventListener('selectionchange', keepAbove);
	}, [hostRef, slot, isShown]);
}

/** The caret's line, or for a collapsed caret in an empty line, the line's element */
function caretRect(range: Range): DOMRect | null {
	const rects = range.getClientRects();
	const last = rects[rects.length - 1];
	if (last != null) {
		return last;
	}
	const node = range.endContainer;
	const element = node instanceof Element ? node : node.parentElement;
	return element?.getBoundingClientRect() ?? null;
}
