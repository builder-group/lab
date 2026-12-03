import React from 'react';
import { ChevronsRightIcon, IconButton, ResizeRail } from '@/components';
import { cn } from '@/lib';
import type { TSideForm } from './side-placement';

/**
 * A side surface, the page panel or the side peek: its frame in the `form` it has where it sits, a rail on its left
 * edge that resizes it, and its keys. It stays open until it is closed, with the × of its `SideSurfaceBar`, Escape
 * while the keys are in it, or its own shortcut, never by a click elsewhere, so the person can go on editing the page
 * beside it. Closing it gives the keys back to where they were before they came into it. Its width eases open from
 * nothing and shut, its content fading in from the right, so the page beside it makes room as it comes. The panel and
 * the peek give only their content, their bar's controls and where it sits.
 */
export const SideSurface: React.FC<TSideSurfaceProps> = (props) => {
	const {
		label,
		form,
		isShown,
		width,
		resize,
		onClose,
		closeShortcut,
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
			isDocked: form !== 'floating',
			close
		}),
		[label, closeShortcut, form, close]
	);
	return (
		<SideSurfaceContext value={context}>
			<aside
				ref={ref}
				aria-label={label}
				data-side-surface
				data-placement={form === 'floating' ? 'floating' : 'docked'}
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
					'bg-base-200 flex shrink-0 flex-col overflow-hidden',
					FORMS[form],
					form === 'card' && (isShown ? 'ml-2' : 'ml-0'),
					isResizing
						? 'transition-none'
						: 'ease-out-quint transition-[width,margin] motion-reduce:transition-none',
					isShown ? 'duration-base' : 'duration-fast border-0 shadow-none',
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
	form: TSideForm;
	/** Closed, its width eases to nothing and it stays out of reach until it opens again */
	isShown: boolean;
	/** Its width where it sits, the one kept on the device but where it floats in a pane narrower than that */
	width: number;
	resize: TSideResize;
	onClose: () => void;
	/** The shortcut that closes it besides Escape, shown on its Close */
	closeShortcut?: string;
	/** Once it has eased shut, so what it showed can go */
	onHidden?: () => void;
	/** Where it sits in its pane, such as the panel's column where it docks */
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

/**
 * Each form's frame. Floating, the same card for both, inset from the pane's right and bottom and below its 44px
 * header, never over the header's controls. Docked, the panel is part of its page's pane behind a separator, and the
 * peek a card like the page's beside it, the window's background between them.
 */
const FORMS: Record<TSideForm, string> = {
	floating:
		'border-base-content/11 shadow-overlay absolute top-13 right-2 bottom-2 z-30 rounded-(--radius-overlay) border-[0.5px]',
	inset: 'border-base-content/8 relative border-l',
	card: 'shadow-card relative rounded-(--radius-panel) border-[0.5px] border-(--card-edge)'
};

// A little longer than `duration-fast`, a surface's motion out
const HIDE_MS = 250;

/**
 * The top row of a side surface, 44px as a pane's header and in line with it where the surface docks, its empty space
 * dragging the window as the header's does: Close on its left, as Notion's panels and peek have it, then the surface's
 * own controls
 */
export const SideSurfaceBar: React.FC<{ children?: React.ReactNode }> = (props) => {
	const { children } = props;
	const surface = React.use(SideSurfaceContext);
	if (surface == null) {
		throw new Error('SideSurfaceBar is only inside a SideSurface');
	}
	return (
		<header
			data-tauri-drag-region={surface.isDocked || undefined}
			className="flex h-11 min-w-0 shrink-0 items-center gap-0.5 px-2"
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
	isDocked: boolean;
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
