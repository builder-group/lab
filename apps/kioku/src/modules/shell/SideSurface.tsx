import React from 'react';
import { ChevronsRightIcon, IconButton, ResizeRail, WindowHeader } from '@/components';
import { cn, isTypingTarget } from '@/lib';

/**
 * A side surface, the page panel or the side peek: its frame, a rail on its left edge that resizes it, and its keys. It
 * always docks, as Notion's do, in one frame: part of the card it opens from behind a separator line, the panel in its
 * page's pane and the peek in the tab's card, both temporary and both about what the card shows. Separate cards are
 * for panes of their own, equal and independent. It stays open until it is closed, with the × of its
 * `SideSurfaceBar`, Escape while the keys are in it (the side peek's anywhere nothing else takes it), or its own
 * shortcut, never by a click elsewhere, so the person can
 * go on editing the page beside it. Closing it gives the keys back to where they were before they came into it. Its width eases open from
 * nothing and shut, its content fading in from the right, so the page beside it makes room as it comes; under Reduce
 * Motion it only fades. The panel and the peek give only their content, their bar's controls and where it sits.
 */
export const SideSurface: React.FC<TSideSurfaceProps> = (props) => {
	const {
		label,
		isShown,
		width,
		resize,
		onClose,
		closeShortcut,
		isEscapeFromOutside = false,
		onHidden,
		className,
		children
	} = props;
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
	// the innermost surface around the keys, so the panel in a peek closes before the peek. With
	// `isEscapeFromOutside`, also an Escape that nothing else takes outside every side surface, such as one pressed
	// before the keys came in or after a click left them on the window
	React.useEffect(() => {
		if (!isShown) {
			return;
		}
		const onKeyDown = (e: KeyboardEvent): void => {
			if (e.key !== 'Escape' || e.defaultPrevented) {
				return;
			}
			if (
				isSurfaceEscape(ref.current, e.target) ||
				(isEscapeFromOutside && isOutsideEscape(e.target))
			) {
				e.preventDefault();
				close();
			}
		};
		window.addEventListener('keydown', onKeyDown);
		return () => window.removeEventListener('keydown', onKeyDown);
	}, [isShown, isEscapeFromOutside, close]);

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
					'bg-base-200 border-separator relative flex shrink-0 flex-col overflow-hidden border-l',
					isResizing ? 'transition-none' : 'ease-out-quint transition-[width]',
					isShown ? 'duration-base' : 'duration-fast border-0',
					// Under Reduce Motion it only fades, by the overlays' fade, its width set while it can't be seen: at once
					// as it opens, and once it has faded as it closes
					!isResizing &&
						(isShown
							? 'motion-reduce:[transition:opacity_var(--duration-overlay-in)_var(--ease-out)]'
							: 'motion-reduce:opacity-0 motion-reduce:[transition:opacity_var(--duration-overlay-out)_var(--ease-out),width_0s_var(--duration-overlay-out)]'),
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
						// Under Reduce Motion the surface's own fade carries it
						'density-panel ease-out-quint @container flex min-h-0 flex-1 shrink-0 flex-col transition-[opacity,translate] motion-reduce:translate-x-0 motion-reduce:opacity-100 motion-reduce:transition-none',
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
	/**
	 * Closes on an Escape outside every side surface too, where nothing else takes it, as the side peek does, so the
	 * first Escape after it opens closes it wherever the keys are
	 */
	isEscapeFromOutside?: boolean;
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
 * the header's does: Close on its left on a round plate, as Notion's panels and peek have it, then the surface's own
 * controls. Its buttons are the top bars' 28, as in the pane's header beside it.
 */
export const SideSurfaceBar: React.FC<{ children?: React.ReactNode }> = (props) => {
	const { children } = props;
	const surface = React.use(SideSurfaceContext);
	if (surface == null) {
		throw new Error('SideSurfaceBar is only inside a SideSurface');
	}
	return (
		<WindowHeader
			className="min-w-0 gap-1.5 px-2"
			leading={
				<IconButton
					shape="round"
					label={surface.closeLabel}
					shortcut={surface.closeShortcut}
					onClick={surface.close}
				>
					<ChevronsRightIcon />
				</IconButton>
			}
		>
			<div className="flex min-w-0 flex-1 items-center gap-0.5">{children}</div>
		</WindowHeader>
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
	return target.closest('[data-side-surface]') === surface && !isTypingTarget(target);
}

/**
 * Whether an Escape outside every side surface is free for one to take: not typed into text, nor in a menu, a dialog
 * or a list, which close or clear with it themselves
 */
function isOutsideEscape(target: EventTarget | null): boolean {
	if (!(target instanceof Element)) {
		return true;
	}
	return (
		target.closest('[data-side-surface]') == null &&
		!isTypingTarget(target) &&
		target.closest('[role="menu"], [role="dialog"], [role="alertdialog"], [role="listbox"]') == null
	);
}
