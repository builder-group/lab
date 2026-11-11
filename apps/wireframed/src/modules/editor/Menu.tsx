import React from 'react';
import { cn } from '@/lib';
import { commandLabel, isCommandEnabled, shownShortcut, type CommandContext } from './commands';
import { COMMANDS_BY_ID } from './commandList';
import type { MenuEntry } from './menus';
import { useViewSettings } from './viewSettings';

const rowClass =
	'hover:bg-muted focus:bg-muted flex w-full items-center gap-3 rounded px-2 py-1.5 text-left text-sm focus:outline-none disabled:pointer-events-none disabled:opacity-40';

function focusSibling(event: React.KeyboardEvent<HTMLDivElement>, direction: 1 | -1) {
	const items = [...event.currentTarget.querySelectorAll<HTMLElement>(':scope > [role^="menuitem"]:not([disabled]), :scope > div > [role^="menuitem"]:not([disabled])')];
	const index = items.indexOf(document.activeElement as HTMLElement);
	items[(index + direction + items.length) % items.length]?.focus();
}

function Check(props: { on: boolean }) {
	return (
		<span aria-hidden className="w-3 shrink-0 text-center text-xs">
			{props.on ? '✓' : ''}
		</span>
	);
}

/** Hides a separator with nothing but other separators or hidden commands around it. */
function visibleEntries(entries: MenuEntry[], context: CommandContext): MenuEntry[] {
	const shown = entries.filter((entry) => {
		if (entry.type === 'submenu') return !entry.visible || entry.visible(context);
		if (entry.type !== 'command') return true;
		const command = COMMANDS_BY_ID.get(entry.id);
		return !!command && (!command.visible || command.visible(context));
	});
	return shown.filter((entry, index) => {
		if (entry.type !== 'separator') return true;
		const previous = shown[index - 1];
		return index > 0 && index < shown.length - 1 && previous?.type !== 'separator';
	});
}

function MenuRow(props: { entry: MenuEntry; context: CommandContext; onClose: () => void; hasChecks: boolean }) {
	const { entry, context, onClose, hasChecks } = props;
	const [isSubmenuOpen, setIsSubmenuOpen] = React.useState(false);
	switch (entry.type) {
		case 'separator':
			return <div role="separator" className="bg-border my-1 h-px" />;
		case 'heading':
			return <p className="text-muted-foreground px-2 pt-1.5 pb-0.5 text-xs font-medium">{entry.label}</p>;
		case 'toggle': {
			const isOn = entry.get();
			return (
				<button type="button" role="menuitemcheckbox" aria-checked={isOn} title={entry.tip} className={rowClass} onClick={() => entry.set(!isOn)}>
					<Check on={isOn} />
					<span className="flex-1">{entry.label}</span>
				</button>
			);
		}
		case 'radio':
			return (
				<>
					{entry.options.map((option) => {
						const isOn = entry.get() === option.value;
						return (
							<button
								key={option.value}
								type="button"
								role="menuitemradio"
								aria-checked={isOn}
								title={option.tip}
								className={rowClass}
								onClick={() => entry.set(option.value)}
							>
								<Check on={isOn} />
								<span className="flex-1">{option.label}</span>
								{option.hint ? <span className="text-muted-foreground text-xs">{option.hint}</span> : null}
							</button>
						);
					})}
				</>
			);
		case 'action': {
			const isEnabled = entry.enabled ? entry.enabled(context) : true;
			return (
				<button
					type="button"
					role="menuitem"
					disabled={!isEnabled}
					className={rowClass}
					onClick={() => {
						onClose();
						entry.run(context);
					}}
				>
					{hasChecks ? <Check on={false} /> : null}
					<span className="flex-1">{entry.label}</span>
				</button>
			);
		}
		case 'submenu': {
			const badge = entry.badge?.();
			return (
				<div
					className="relative"
					onPointerEnter={() => setIsSubmenuOpen(true)}
					onPointerLeave={() => setIsSubmenuOpen(false)}
				>
					<button
						type="button"
						role="menuitem"
						aria-haspopup="menu"
						aria-expanded={isSubmenuOpen}
						title={entry.tip}
						className={rowClass}
						onClick={() => setIsSubmenuOpen(true)}
						onKeyDown={(event) => {
							if (event.key === 'ArrowRight') {
								event.stopPropagation();
								setIsSubmenuOpen(true);
							}
						}}
					>
						{hasChecks ? <Check on={false} /> : null}
						<span className="flex-1">{entry.label}</span>
						{badge ? <span className="text-muted-foreground text-xs">{badge}</span> : null}
						<span aria-hidden className="text-muted-foreground text-xs">
							›
						</span>
					</button>
					{isSubmenuOpen ? (
						<div className="absolute top-0 left-full z-10 pl-1">
							<MenuPanel entries={entry.itemsFor ? entry.itemsFor(context) : entry.items} context={context} onClose={onClose} onBack={() => setIsSubmenuOpen(false)} autoFocus={false} />
						</div>
					) : null}
				</div>
			);
		}
		case 'command': {
			const command = COMMANDS_BY_ID.get(entry.id);
			if (!command) return null;
			const isOn = command.checked?.(context);
			const shortcut = shownShortcut(command);
			return (
				<button
					type="button"
					role={command.checked ? 'menuitemcheckbox' : 'menuitem'}
					{...(command.checked ? { 'aria-checked': !!isOn } : {})}
					disabled={!isCommandEnabled(command, context)}
					className={cn(rowClass, command.danger && 'text-destructive')}
					onClick={() => {
						onClose();
						command.run(context);
					}}
				>
					{hasChecks ? <Check on={!!isOn} /> : null}
					<span className="flex-1 whitespace-nowrap">{commandLabel(command, context)}</span>
					{shortcut ? <kbd className="text-muted-foreground font-sans text-xs">{shortcut}</kbd> : null}
				</button>
			);
		}
		default:
			return null;
	}
}

export function MenuPanel(props: {
	entries: MenuEntry[];
	context: CommandContext;
	onClose: () => void;
	onBack?: () => void;
	autoFocus?: boolean;
}) {
	const { entries, context, onClose, onBack, autoFocus = true } = props;
	const panelRef = React.useRef<HTMLDivElement>(null);
	// Options change what the rows show, and they live in the view settings store.
	useViewSettings();
	const shown = visibleEntries(entries, context);
	const hasChecks = shown.some((entry) => {
		if (entry.type === 'toggle' || entry.type === 'radio') return true;
		return entry.type === 'command' && !!COMMANDS_BY_ID.get(entry.id)?.checked;
	});
	React.useEffect(() => {
		if (autoFocus) panelRef.current?.querySelector<HTMLElement>('[role^="menuitem"]:not([disabled])')?.focus();
	}, [autoFocus]);
	return (
		<div
			ref={panelRef}
			role="menu"
			className={cn(
				'border-border bg-card min-w-52 rounded-md border p-1 shadow-lg',
				// Scrolling would clip a submenu that opens beside the panel.
				!shown.some((entry) => entry.type === 'submenu') && 'max-h-[80vh] overflow-y-auto'
			)}
			onKeyDown={(event) => {
				if (event.key === 'ArrowDown') {
					event.preventDefault();
					event.stopPropagation();
					focusSibling(event, 1);
				} else if (event.key === 'ArrowUp') {
					event.preventDefault();
					event.stopPropagation();
					focusSibling(event, -1);
				} else if (event.key === 'ArrowLeft' && onBack) {
					event.stopPropagation();
					onBack();
				} else if (event.key === 'Escape') {
					event.stopPropagation();
					onClose();
				}
			}}
		>
			{shown.map((entry, index) => (
				<MenuRow key={index} entry={entry} context={context} onClose={onClose} hasChecks={hasChecks} />
			))}
		</div>
	);
}

/** Closes on a press anywhere outside the element. */
function useDismiss(ref: React.RefObject<HTMLElement | null>, isOpen: boolean, onDismiss: () => void) {
	React.useEffect(() => {
		if (!isOpen) return;
		const handle = (event: PointerEvent) => {
			if (event.target instanceof Node && !ref.current?.contains(event.target)) onDismiss();
		};
		window.addEventListener('pointerdown', handle, true);
		return () => window.removeEventListener('pointerdown', handle, true);
	}, [isOpen, onDismiss, ref]);
}

export function MenuBar(props: { menus: { label: string; items: MenuEntry[] }[]; context: CommandContext }) {
	const { menus, context } = props;
	const [openLabel, setOpenLabel] = React.useState<string | null>(null);
	const barRef = React.useRef<HTMLDivElement>(null);
	const switchedByHoverRef = React.useRef<string | null>(null);
	const close = React.useCallback(() => setOpenLabel(null), []);
	useDismiss(barRef, openLabel !== null, close);
	return (
		<div ref={barRef} role="menubar" aria-label="Editor menu" className="flex items-center">
			{menus.map((menu) => (
				<div key={menu.label} className="relative">
					<button
						type="button"
						role="menuitem"
						aria-haspopup="menu"
						aria-expanded={openLabel === menu.label}
						className={cn('hover:bg-secondary h-8 rounded-md px-2.5 text-sm', openLabel === menu.label && 'bg-secondary')}
						onClick={() => {
							if (switchedByHoverRef.current === menu.label) {
								switchedByHoverRef.current = null;
								return;
							}
							setOpenLabel((current) => (current === menu.label ? null : menu.label));
						}}
						onPointerEnter={() => {
							if (openLabel === null || openLabel === menu.label) return;
							switchedByHoverRef.current = menu.label;
							setOpenLabel(menu.label);
						}}
						onPointerLeave={() => {
							switchedByHoverRef.current = null;
						}}
					>
						{menu.label}
					</button>
					{openLabel === menu.label ? (
						<div className="absolute top-full left-0 z-40 pt-1">
							<MenuPanel entries={menu.items} context={context} onClose={close} />
						</div>
					) : null}
				</div>
			))}
		</div>
	);
}

export function ContextMenu(props: {
	x: number;
	y: number;
	entries: MenuEntry[];
	context: CommandContext;
	onClose: () => void;
}) {
	const { x, y, entries, context, onClose } = props;
	const ref = React.useRef<HTMLDivElement>(null);
	const [position, setPosition] = React.useState({ left: x, top: y });
	useDismiss(ref, true, onClose);
	React.useLayoutEffect(() => {
		const box = ref.current?.getBoundingClientRect();
		if (!box) return;
		setPosition({
			left: Math.min(x, window.innerWidth - box.width - 8),
			top: Math.min(y, window.innerHeight - box.height - 8)
		});
	}, [x, y]);
	return (
		<div ref={ref} className="fixed z-50" style={position} onContextMenu={(event) => event.preventDefault()}>
			<MenuPanel entries={entries} context={context} onClose={onClose} />
		</div>
	);
}
