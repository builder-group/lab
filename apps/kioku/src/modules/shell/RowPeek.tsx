import { Dialog as DialogPrimitive } from '@base-ui/react/dialog';
import { useFeatureState } from 'feature-react/state';
import React from 'react';
import {
	Card,
	ChevronDownIcon,
	ChevronsRightIcon,
	ChevronUpIcon,
	IconButton,
	Maximize2Icon,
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
import { PageView } from '../page';
import {
	OPEN_MODES,
	openMode,
	useWorkspace,
	type TOpenPagesIn,
	type TPeekTarget
} from '../workspace';

/**
 * The workspace's peek, Notion's side and center peek: the page in `WorkspaceCx.$peek`, editable, beside the
 * current tab's or over it, with Notion's bar: close, open as a full page, the way the view opens its rows, and the
 * rows before and after. Escape closes it and ↑ and ↓ move between rows while the keys aren't in its text.
 */
export const RowPeek: React.FC<{ reserved?: number }> = (props) => {
	const { reserved = 0 } = props;
	const workspace = useWorkspace();
	const target = useFeatureState(workspace.$peek);
	const setTarget = React.useCallback(
		(next: TPeekTarget | null) => workspace.peek(next),
		[workspace]
	);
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
	return <SidePeek target={target} setTarget={setTarget} reserved={reserved} />;
};

/**
 * The side peek as a panel of its own beside the page's, like it in rounding and shadow, with the window's
 * background between them. Dragging the gap sets its width, kept per device; the page and the peek each keep a
 * smallest width, the page's winning in a narrow window.
 */
const SidePeek: React.FC<{
	target: TPeekTarget;
	setTarget: (target: TPeekTarget | null) => void;
	/** Width the page's card keeps beside its page, the page panel's while it shows */
	reserved: number;
}> = (props) => {
	const { target, setTarget, reserved } = props;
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

	const max = Math.max(PEEK_MIN, (space ?? PEEK_MAX) - reserved);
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

/**
 * Whether a window whose main area is `width` wide, without its padding, holds the page at its smallest, the page panel
 * `panelWidth` wide beside it and the side peek at its smallest
 */
export function hasRoomBesidePeek(width: number, panelWidth: number): boolean {
	return width - PEEK_GAP - PAGE_MIN - panelWidth >= PEEK_MIN;
}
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
	const ModeIcon = openMode(target.mode).icon;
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
						<ChevronsRightIcon />
					</IconButton>
				) : null}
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
			</div>
			<div className={cn('@container relative min-h-0 flex-1 overflow-y-auto')}>
				<PageView key={workspace.pageKey(target.path)} path={target.path} isPeek />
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
