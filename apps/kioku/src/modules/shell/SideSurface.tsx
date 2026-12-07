import React from 'react';
import { ChevronsRightIcon, IconButton, ResizeRail } from '@/components';
import { cn } from '@/lib';

/**
 * A side surface, the page panel or the side peek: its frame, a rail on its left edge that resizes it, and its keys. It
 * always docks, as Notion's do, in one frame: part of the card it opens from behind a separator line, the panel in its
 * page's pane and the peek in the tab's card, both temporary and both about what the card shows. Separate cards are
 * for panes of their own, equal and independent. It stays open until it is closed, with the × of its
 * `SideSurfaceBar`, Escape while the keys are in it, or its own shortcut, never by a click elsewhere, so the person can
 * go on editing the page beside it. Closing it gives the keys back to where they were before they came into it. Its width eases open from
 * nothing and shut, its content fading in from the right, so the page beside it makes room as it comes. The panel and
 * the peek give only their content, their bar's controls and where it sits.
 */
export const SideSurface: React.FC<TSideSurfaceProps> = (props) => {
	const { label, isShown, width, resize, onClose, closeShortcut, onHidden, className, children } =
		props;
	const ref = React.useRef<HTMLElement>(null);
	const [isResizing, setIsResizing] = React.useState(false);
	// Where the keys were before they came into the surface, to give them back when it closes
	const returnFocusRef = React.useRef<HTMLElement | null>(null);

	const close = React.useCallback((): void => {
		const back = returnFocusRef.current;
		const hasKeys = ref.current?.contains(document.activeElement) === true;
		onClose();
		if (hasKeys && back?.isConnected === true) {
			back.focus({ preventScroll: true });
		}
	}, [onClose]);

	// On the window, after the page's own handlers, so a field, a menu or the editor takes its Escape first; and only in
	// the innermost surface around the keys, so the panel in a peek closes before the peek
	React.useEffect(() => {
		if (!isShown) {
			return;
		}
		const onKeyDown = (e: KeyboardEvent): void => {
			if (e.key === 'Escape' && !e.defaultPrevented && isSurfaceEscape(ref.current, e.target)) {
				e.preventDefault();
				close();
			}
		};
		window.addEventListener('keydown', onKeyDown);
		return () => window.removeEventListener('keydown', onKeyDown);
	}, [isShown, close]);

	// Natively, since the panel's body is rendered through a portal, whose React events skip the frame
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

	// Gone after its motion, also where the width's transition doesn't run, such as under reduced motion
	React.useEffect(() => {
		if (isShown || onHidden == null) {
			return;
		}
		const timer = window.setTimeout(onHidden, HIDE_MS);
		return () => window.clearTimeout(timer);
	}, [isShown, onHidden]);

	const context = React.useMemo<TSideSurfaceContext>(
		() => ({
			closeLabel: `Close ${label.toLowerCase()}`,
			closeShortcut,
			close
		}),
		[label, closeShortcut, close]
	);
	return (
		<SideSurfaceContext value={context}>
			<aside
				ref={ref}
				aria-label={label}
				data-side-surface
				// Closed, it is out of reach and out of the accessibility tree
				aria-hidden={!isShown || undefined}
				inert={!isShown}
				style={{ width: isShown ? width : 0 }}
				onTransitionEnd={(e) => {
					if (!isShown && e.target === e.currentTarget && e.propertyName === 'width') {
						onHidden?.();
					}
				}}
				className={cn(
					'bg-base-200 border-base-content/8 relative flex shrink-0 flex-col overflow-hidden border-l',
					isResizing
						? 'transition-none'
						: 'ease-out-quint transition-[width] motion-reduce:transition-none',
					isShown ? 'duration-base' : 'duration-fast border-0',
					className
				)}
			>
				<ResizeRail
					edge="left"
					label={resize.label}
					size={width}
					min={resize.min}
					max={resize.max}
					onResize={(next) => {
						setIsResizing(true);
						resize.onResize(next);
					}}
					onResizeEnd={(next) => {
						setIsResizing(false);
						resize.onResizeEnd(next);
					}}
					// The line sits on the surface's edge
					className="left-0 w-2 after:left-0 after:translate-x-0"
				/>
				{/* Its content keeps its width while the surface's eases, so it doesn't reflow */}
				<div
					style={{ width }}
					className={cn(
						'ease-out-quint @container flex min-h-0 flex-1 shrink-0 flex-col transition-[opacity,translate] motion-reduce:transition-none',
						isShown
							? 'duration-base translate-x-0 opacity-100 delay-[40ms]'
							: 'translate-x-4 opacity-0 duration-[120ms]'
					)}
				>
					{children}
				</div>
			</aside>
		</SideSurfaceContext>
	);
};

interface TSideSurfaceProps {
	/** Names it, such as "Page panel", and its Close */
	label: string;
	/** Closed, its width eases to nothing and it stays out of reach until it opens again */
	isShown: boolean;
	/** Its width where it sits: the one kept on the device, but narrower where its pane has no room for that */
	width: number;
	resize: TSideResize;
	onClose: () => void;
	/** The shortcut that closes it besides Escape, shown on its Close */
	closeShortcut?: string;
	/** Once it has eased shut, so what it showed can go */
	onHidden?: () => void;
	/** Where it sits in its pane, such as the panel's column */
	className?: string;
	children: React.ReactNode;
}

export interface TSideResize {
	label: string;
	min: number;
	max: number;
	/** While the edge is dragged */
	onResize: (width: number) => void;
	/** Once it is let go, to keep the width */
	onResizeEnd: (width: number) => void;
}

// A little longer than `duration-fast`, a surface's motion out
const HIDE_MS = 250;

/**
 * The top row of a side surface, 44px as a pane's header and in line with it, its empty space dragging the window as
 * the header's does: Close on its left, as Notion's panels and peek have it, then the surface's
 * own controls. `hasLargeIcons` gives its icon buttons Notion's peek bar size, 24px with 20px icons, for a bar of
 * icons alone; a panel's bar beside its labeled tabs keeps the usual size.
 */
export const SideSurfaceBar: React.FC<{ hasLargeIcons?: boolean; children?: React.ReactNode }> = (
	props
) => {
	const { hasLargeIcons = false, children } = props;
	const surface = React.use(SideSurfaceContext);
	if (surface == null) {
		throw new Error('SideSurfaceBar is only inside a SideSurface');
	}
	return (
		<header
			data-tauri-drag-region
			className={cn(
				'flex h-11 min-w-0 shrink-0 items-center gap-0.5 px-2',
				hasLargeIcons &&
					'[&_[data-slot=icon-button]]:size-6 [&_[data-slot=icon-button]_svg]:size-(--icon-lg)!'
			)}
		>
			<IconButton
				label={surface.closeLabel}
				shortcut={surface.closeShortcut}
				onClick={surface.close}
			>
				<ChevronsRightIcon />
			</IconButton>
			{children}
		</header>
	);
};

interface TSideSurfaceContext {
	closeLabel: string;
	closeShortcut: string | undefined;
	close: () => void;
}

const SideSurfaceContext = React.createContext<TSideSurfaceContext | null>(null);

/**
 * Whether an Escape is the surface's: typed in it, in the innermost surface around the keys, and not into text, whose
 * Escape leaves the field as on a page
 */
function isSurfaceEscape(surface: Element | null, target: EventTarget | null): boolean {
	if (!(target instanceof Element) || surface == null) {
		return false;
	}
	return target.closest('[data-side-surface]') === surface && !isTyping(target);
}

/** Keys typed into text, which a surface and the peek's arrows leave alone */
export function isTyping(target: EventTarget | null): boolean {
	return (
		target instanceof HTMLElement &&
		(target.isContentEditable ||
			target.closest('input, textarea, select, [contenteditable="true"]') != null)
	);
}
