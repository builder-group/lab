import { Dialog as DialogPrimitive } from '@base-ui/react/dialog';
import {
	ChevronDown,
	ChevronsRight,
	ChevronUp,
	Maximize2,
	PanelRight,
	SquareSplitVertical
} from 'lucide-react';
import React from 'react';
import {
	Card,
	IconButton,
	Menu,
	MenuContent,
	MenuGroup,
	MenuLabel,
	MenuRadioGroup,
	MenuRadioItem,
	MenuTrigger,
	ResizeRail
} from '@/components';
import { cn } from '@/lib';
import type { TOpenPagesIn, TPeekTarget, TRowPeek } from '../database';
import { PageView } from '../page';
import { useWorkspace } from '../workspace';

/**
 * The window's row peek, Notion's side and center peek: the row a database view opened, editable, beside the view
 * or over it. The shell keeps one, and a page opening elsewhere closes it.
 */
export function useRowPeek(): TRowPeekState {
	const workspace = useWorkspace();
	const [target, setTarget] = React.useState<TPeekTarget | null>(null);
	React.useEffect(() => workspace.$openPath.listen(() => setTarget(null)), [workspace]);
	const peek = React.useMemo<TRowPeek>(
		() => ({ path: target?.path ?? null, open: setTarget }),
		[target?.path]
	);
	return { target, setTarget, peek };
}

interface TRowPeekState {
	target: TPeekTarget | null;
	setTarget: (target: TPeekTarget | null) => void;
	peek: TRowPeek;
}

/**
 * The peeked row with Notion's bar: close, open as a full page, the way the view opens its rows, and the rows
 * before and after. Escape closes it and ↑ and ↓ move between rows while the keys aren't in its text.
 */
export const RowPeek: React.FC<{ state: TRowPeekState }> = (props) => {
	const { target, setTarget } = props.state;
	if (target == null) {
		return null;
	}
	if (target.mode === 'center_peek') {
		return (
			<DialogPrimitive.Root open onOpenChange={(isOpen) => !isOpen && setTarget(null)}>
				<DialogPrimitive.Portal>
					<DialogPrimitive.Backdrop className="bg-overlay fixed inset-0 z-(--z-dialog)" />
					<DialogPrimitive.Viewport className="pointer-events-none fixed inset-0 z-(--z-dialog) flex items-center justify-center p-12">
						<DialogPrimitive.Popup
							aria-label="Center peek"
							className="bg-panel text-foreground border-border-2 shadow-overlay pointer-events-auto flex h-full max-h-[min(900px,100%)] w-full max-w-[960px] flex-col overflow-hidden rounded-(--radius-panel) border-[0.5px] outline-none"
						>
							<PeekBody target={target} setTarget={setTarget} />
						</DialogPrimitive.Popup>
					</DialogPrimitive.Viewport>
				</DialogPrimitive.Portal>
			</DialogPrimitive.Root>
		);
	}
	return <SidePeek target={target} setTarget={setTarget} />;
};

/**
 * The side peek as a panel of its own beside the page's, like it in rounding and shadow, with the window's
 * background between them. Dragging the gap sets its width, kept per device; the page and the peek each keep a
 * smallest width, the page's winning in a narrow window.
 */
const SidePeek: React.FC<{
	target: TPeekTarget;
	setTarget: (target: TPeekTarget | null) => void;
}> = (props) => {
	const { target, setTarget } = props;
	const [width, setWidth] = React.useState(readPeekWidth);
	const [space, setSpace] = React.useState<number | null>(null);
	const ref = React.useRef<HTMLElement>(null);

	// The room beside the page's smallest width, followed as the window or sidebar changes
	React.useLayoutEffect(() => {
		const main = ref.current?.parentElement;
		if (main == null) {
			return;
		}
		const measure = (): void => {
			const style = getComputedStyle(main);
			const padding = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
			setSpace(main.clientWidth - padding - PEEK_GAP - PAGE_MIN);
		};
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(main);
		return () => observer.disconnect();
	}, []);

	const max = Math.max(PEEK_MIN, space ?? PEEK_MAX);
	const shown = Math.round(Math.min(max, Math.max(PEEK_MIN, width)));
	return (
		<aside
			ref={ref}
			aria-label="Side peek"
			style={{ width: shown }}
			className="relative ml-2 flex shrink-0"
		>
			<ResizeRail
				edge="left"
				label="Resize side peek"
				size={shown}
				min={PEEK_MIN}
				max={max}
				onResize={setWidth}
				onResizeEnd={(next) => {
					setWidth(next);
					savePeekWidth(next);
				}}
				// The whole gap between the panels is the handle
				className="peer/rail -left-2 w-2"
			/>
			<span
				aria-hidden
				className="bg-border-3 peer-hover/rail:bg-muted-foreground-3 peer-active/rail:bg-muted-foreground-2 pointer-events-none absolute top-1/2 -left-[5px] h-8 w-[3px] -translate-y-1/2 rounded-full transition-colors duration-100"
			/>
			<Card variant="panel" className="@container min-w-0 flex-1">
				<PeekBody target={target} setTarget={setTarget} />
			</Card>
		</aside>
	);
};

const PEEK_MIN = 360;
const PEEK_MAX = 860;
const PAGE_MIN = 420;
const PEEK_GAP = 8;
const PEEK_WIDTH_KEY = 'kioku:peek-width';

function readPeekWidth(): number {
	try {
		const stored = Number(localStorage.getItem(PEEK_WIDTH_KEY));
		return Number.isFinite(stored) && stored > 0 ? stored : 560;
	} catch {
		return 560;
	}
}

function savePeekWidth(width: number): void {
	try {
		localStorage.setItem(PEEK_WIDTH_KEY, String(Math.round(width)));
	} catch {
		// Storage can be full or blocked; the width then lasts until the window closes
	}
}

const MODES: { mode: TOpenPagesIn; label: string; icon: React.FC<{ className?: string }> }[] = [
	{ mode: 'side_peek', label: 'Side peek', icon: PanelRight },
	{ mode: 'center_peek', label: 'Center peek', icon: SquareSplitVertical },
	{ mode: 'full_page', label: 'Full page', icon: Maximize2 }
];

const PeekBody: React.FC<{
	target: TPeekTarget;
	setTarget: (target: TPeekTarget | null) => void;
}> = (props) => {
	const { target, setTarget } = props;
	const workspace = useWorkspace();
	const boxRef = React.useRef<HTMLDivElement>(null);
	const at = target.rows.indexOf(target.path);
	// A row of a view, rather than a page peeked on its own with ⌥-click
	const isRow = target.rows.length > 1 || target.setMode != null;
	const previous = at > 0 ? target.rows[at - 1] : undefined;
	const next = at >= 0 ? target.rows[at + 1] : undefined;
	const go = (path: string | undefined): void => {
		if (path != null) {
			setTarget({ ...target, path });
		}
	};
	const openFull = (): void => {
		setTarget(null);
		workspace.open(target.path);
	};

	// The peek takes the keys when it opens, so ↑, ↓ and Escape act on it rather than on the view behind
	React.useEffect(() => {
		boxRef.current?.focus({ preventScroll: true });
	}, [target.path]);

	const onKeyDown = (event: React.KeyboardEvent): void => {
		const inside = event.target instanceof Node && boxRef.current?.contains(event.target) === true;
		// Keys in a popup, which React passes up from its portal, and keys typed into text are theirs
		if (event.defaultPrevented || !inside || isTyping(event.target)) {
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
			onKeyDown={onKeyDown}
			className="flex min-h-0 flex-1 flex-col outline-none"
		>
			<div className="flex h-11 shrink-0 items-center gap-0.5 px-2">
				{target.mode === 'side_peek' ? (
					<IconButton label="Close" shortcut="Esc" onClick={() => setTarget(null)}>
						<ChevronsRight />
					</IconButton>
				) : null}
				<IconButton label="Open as full page" onClick={openFull}>
					<Maximize2 />
				</IconButton>
				{isRow ? (
					<Menu>
						<MenuTrigger render={<IconButton label="Switch peek mode" />}>
							{target.mode === 'center_peek' ? <SquareSplitVertical /> : <PanelRight />}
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
									{MODES.map((m) => (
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
							<ChevronUp />
						</IconButton>
						<IconButton label="Next page" disabled={next == null} onClick={() => go(next)}>
							<ChevronDown />
						</IconButton>
					</>
				) : null}
			</div>
			<div className={cn('@container relative min-h-0 flex-1 overflow-y-auto')}>
				<PageView key={target.path} path={target.path} />
			</div>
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
