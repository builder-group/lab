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
	IconButton,
	Menu,
	MenuContent,
	MenuGroup,
	MenuLabel,
	MenuRadioGroup,
	MenuRadioItem,
	MenuTrigger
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
	return (
		<aside
			aria-label="Side peek"
			className="border-border-2 bg-panel flex w-[50%] max-w-[860px] min-w-[420px] shrink-0 flex-col border-l-[0.5px]"
		>
			<PeekBody target={target} setTarget={setTarget} />
		</aside>
	);
};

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
				<IconButton label="Previous page" disabled={previous == null} onClick={() => go(previous)}>
					<ChevronUp />
				</IconButton>
				<IconButton label="Next page" disabled={next == null} onClick={() => go(next)}>
					<ChevronDown />
				</IconButton>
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
