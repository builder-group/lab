import React from 'react';
import { createPortal } from 'react-dom';
import { isWebLink, openLink } from '@/environment/host';
import { cn } from '@/lib';
import type { TSourceView } from './analysis-fields';

// MARK: - Popover

/**
 * Floats beside what `anchorRef` holds, above everything, and flips to stay on screen. Escape and a press outside close it, and focus
 * goes back to what had it. Portalled, because panels clip.
 */
export const Popover: React.FC<TPopoverProps> = (props) => {
	const { anchorRef, onClose, children, align = 'start', side = 'below', width, className, label, testId } = props;
	const ref = React.useRef<HTMLDivElement>(null);
	const [position, setPosition] = React.useState<{ left: number; top: number } | null>(null);
	// Read before what's inside takes focus for itself, so closing goes back to what really had it
	const [previous] = React.useState(() => (document.activeElement instanceof HTMLElement ? document.activeElement : null));

	React.useLayoutEffect(() => {
		const element = ref.current;
		const anchor = anchorRef.current;
		if (element == null || anchor == null) {
			return;
		}
		const box = anchor.getBoundingClientRect();
		const own = element.getBoundingClientRect();
		const margin = 8;
		const gap = 4;
		const preferred = side === 'below' ? box.bottom + gap : box.top - own.height - gap;
		const flipped = side === 'below' ? box.top - own.height - gap : box.bottom + gap;
		const fits = preferred >= margin && preferred + own.height <= window.innerHeight - margin;
		const clampTop = (top: number): number => Math.max(margin, Math.min(top, window.innerHeight - own.height - margin));
		const clampLeft = (left: number): number => Math.max(margin, Math.min(left, window.innerWidth - own.width - margin));
		if (side === 'beside') {
			// Out of the column it was opened from, so what's below it stays in view and can still be used
			const column = anchor.closest('[data-popover-column]')?.getBoundingClientRect().left ?? box.left;
			setPosition({ left: clampLeft(column - own.width - gap), top: clampTop(box.top - 8) });
			return;
		}
		setPosition({ left: clampLeft(align === 'start' ? box.left : box.right - own.width), top: clampTop(fits ? preferred : flipped) });
	}, [anchorRef, side, align]);

	React.useEffect(() => {
		const panel = ref.current;
		const onPress = (event: PointerEvent): void => {
			const target = event.target as Node;
			if (panel?.contains(target) !== true && anchorRef.current?.contains(target) !== true) {
				onClose();
			}
		};
		const onKey = (event: KeyboardEvent): void => {
			if (event.key === 'Escape') {
				event.stopPropagation();
				event.preventDefault();
				onClose();
			}
		};
		window.addEventListener('pointerdown', onPress, true);
		window.addEventListener('keydown', onKey, true);
		return () => {
			window.removeEventListener('pointerdown', onPress, true);
			window.removeEventListener('keydown', onKey, true);
			// Still in the page means this is only a re-run of the effect, and whatever's inside keeps its focus
			if (panel?.isConnected !== true && previous?.isConnected === true && (document.activeElement == null || document.activeElement === document.body)) {
				previous.focus({ preventScroll: true });
			}
		};
		// Stays subscribed for the life of the popover, so a new `onClose` closure doesn't restore focus early
		// eslint-disable-next-line react-hooks/exhaustive-deps -- `onClose` only closes, so a stale closure does the same
	}, [anchorRef, previous]);

	return createPortal(
		<div
			aria-label={label}
			className={cn('bg-control border-line-strong shadow-popover text-body text-ink fixed z-50 rounded-lg border', className)}
			data-testid={testId}
			ref={ref}
			role="dialog"
			// Measured before it shows, and focusable throughout, so what's inside can take focus on mount
			style={{ left: position?.left ?? 0, top: position?.top ?? 0, width, opacity: position != null ? 1 : 0 }}
		>
			{children}
		</div>,
		document.body
	);
};

interface TPopoverProps {
	anchorRef: React.RefObject<HTMLElement | null>;
	onClose: () => void;
	children: React.ReactNode;
	align?: 'start' | 'end';
	side?: 'below' | 'above' | 'beside';
	width?: number;
	className?: string;
	label?: string;
	testId?: string;
}

// MARK: - Menu

/** A short list to pick one from: arrows, Enter, or the key shown on the right */
export const MenuList = <TId extends string>(props: TMenuListProps<TId>): React.ReactElement => {
	const { items, selected, onPick, label, leavesFocus = false } = props;
	const initial = Math.max(
		0,
		items.findIndex((item) => item.id === selected)
	);
	const [active, setActive] = React.useState(initial);
	const ref = React.useRef<HTMLDivElement>(null);
	// A search above it changes what's listed, so the place starts again from the top of what's left
	const listed = items.map((item) => item.id).join('|');
	const [seenListed, setSeenListed] = React.useState(listed);
	if (listed !== seenListed) {
		setSeenListed(listed);
		setActive(Math.max(0, items.findIndex((item) => item.id === selected)));
	}

	React.useEffect(() => {
		if (!leavesFocus) {
			ref.current?.focus({ preventScroll: true });
		}
	}, [leavesFocus]);

	const onKeyDown = (event: React.KeyboardEvent): void => {
		event.stopPropagation();
		if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			event.preventDefault();
			const delta = event.key === 'ArrowDown' ? 1 : -1;
			setActive((index) => (index + delta + items.length) % items.length);
			return;
		}
		if (event.key === 'Enter' || event.key === ' ' || event.key === 'Tab') {
			event.preventDefault();
			const item = items[active];
			if (item != null) {
				onPick(item.id);
			}
			return;
		}
		const byKey = items.find((item) => item.keyHint === event.key);
		if (byKey != null) {
			event.preventDefault();
			onPick(byKey.id);
		}
	};

	return (
		<div
			aria-activedescendant={`menu-${items[active]?.id ?? ''}`}
			aria-label={label}
			className="p-1 outline-none!"
			onKeyDown={onKeyDown}
			ref={ref}
			role="listbox"
			tabIndex={-1}
		>
			{items.map((item, index) => (
				<button
					aria-selected={item.id === selected}
					className={cn('text-body text-ink flex h-[26px] w-full items-center gap-2 rounded-sm px-2 text-left', index === active && 'bg-hover')}
					id={`menu-${item.id}`}
					key={item.id}
					onClick={() => {
						onPick(item.id);
					}}
					onPointerMove={() => {
						setActive(index);
					}}
					role="option"
					tabIndex={-1}
					type="button"
				>
					{item.glyph}
					<span className="min-w-0 flex-1 truncate">{item.label}</span>
					{item.note != null ? <span className="text-ui text-ink-3 shrink-0">{item.note}</span> : null}
					{item.keyHint != null ? <span className="mono-tabular text-micro text-ink-3">{item.keyHint}</span> : null}
				</button>
			))}
		</div>
	);
};

export interface TMenuItem<TId extends string> {
	id: TId;
	label: string;
	glyph?: React.ReactNode;
	keyHint?: string;
	/** A word on what's special about this one */
	note?: string | undefined;
}

interface TMenuListProps<TId extends string> {
	items: TMenuItem<TId>[];
	selected: TId | null;
	onPick: (id: TId) => void;
	label: string;
	/** A field above it holds focus until the person arrows down */
	leavesFocus?: boolean;
}

// MARK: - Panel layout

/** A block in a right panel: a hairline above, its own gutter */
export const PanelSection: React.FC<TPanelSectionProps> = (props) => {
	const { title, aside, children, className, testId } = props;

	return (
		<section
			className={cn('border-line border-t px-4 py-3', className)}
			data-testid={testId}
		>
			{title != null ? (
				<div className="mb-1.5 flex items-baseline justify-between gap-2">
					<h3 className="text-ui text-ink font-semibold">{title}</h3>
					{aside}
				</div>
			) : null}
			{children}
		</section>
	);
};

interface TPanelSectionProps {
	title?: string;
	aside?: React.ReactNode;
	children: React.ReactNode;
	className?: string;
	testId?: string;
}

/** A value that's proposed or assumed and isn't the thing's own: paler and dashed under, so it can't be read as what's stated */
export const ProposedValue: React.FC<{ children: React.ReactNode }> = (props) => {
	return (
		<span
			className="text-ink-2 underline decoration-dashed decoration-1 underline-offset-[3px]"
			data-testid="proposed-value"
		>
			{props.children}
		</span>
	);
};

/** A label on the left, a value on the right, on one lane. Numbers are mono. */
export const FactRow: React.FC<TFactRowProps> = (props) => {
	const { label, value, isMono = true, aside, below, title, testId } = props;

	return (
		<div
			className={cn('text-ui flex min-h-[24px] items-baseline gap-x-3 py-[3px]', below != null && 'flex-wrap')}
			data-testid={testId}
			title={title}
		>
			<span className="text-ink-2 shrink-0">{label}</span>
			<span className={cn('text-ink min-w-0 flex-1 text-right', isMono && 'mono-tabular')}>{value}</span>
			{aside}
			{below != null ? <span className="w-full basis-full text-right">{below}</span> : null}
		</div>
	);
};

interface TFactRowProps {
	label: React.ReactNode;
	value: React.ReactNode;
	isMono?: boolean;
	aside?: React.ReactNode;
	/** What the value rests on, on a line of its own under it */
	below?: React.ReactNode;
	title?: string;
	testId?: string;
}

/** A quiet text button, for what isn't the main action */
export const TextButton: React.FC<React.ComponentProps<'button'>> = (props) => {
	const { className, type = 'button', ...rest } = props;

	return (
		<button
			className={cn('text-ui text-ink-2 hover:text-ink rounded-xs text-left underline decoration-transparent underline-offset-2 transition-colors [transition-duration:var(--duration-instant)] hover:decoration-current', className)}
			type={type}
			{...rest}
		/>
	);
};

/** A raised control, 26 tall */
export const ControlButton: React.FC<React.ComponentProps<'button'> & { isPrimary?: boolean }> = (props) => {
	const { className, isPrimary = false, type = 'button', ...rest } = props;

	return (
		<button
			className={cn(
				'text-ui inline-flex h-[26px] shrink-0 items-center justify-center gap-1.5 rounded-md px-2.5 font-medium whitespace-nowrap transition-colors [transition-duration:var(--duration-instant)] disabled:opacity-50',
				isPrimary ? 'bg-accent text-on-accent hover:opacity-90' : 'bg-control border-line-strong text-ink hover:bg-hover active:bg-press border',
				className
			)}
			type={type}
			{...rest}
		/>
	);
};

export const TextField: React.FC<React.ComponentProps<'input'> & { ref?: React.Ref<HTMLInputElement> }> = (props) => {
	const { className, ...rest } = props;

	return (
		<input
			className={cn('bg-control border-line-strong text-ui text-ink placeholder:text-ink-3 focus:border-accent-strong h-[26px] w-full min-w-0 rounded-md border px-2 outline-none!', className)}
			{...rest}
		/>
	);
};

/** A link that leaves the app, marked as such */
export const OutLink: React.FC<{ href: string; children: React.ReactNode; className?: string }> = (props) => {
	const { href, children, className } = props;

	// What a shared file calls a link may be anything, and then it's only words
	if (!isWebLink(href)) {
		return <span className={cn('text-ui text-ink-2', className)}>{children}</span>;
	}
	return (
		<a
			className={cn('text-ui text-ink-2 hover:text-ink inline-flex items-baseline gap-0.5 underline decoration-[0.5px] underline-offset-2', className)}
			href={href}
			rel="noreferrer"
			onClick={(event) => {
				// A desktop web view has no new window to give, so the person's own browser opens it
				event.preventDefault();
				openLink(href);
			}}
		>
			{children}
			<span aria-hidden>↗</span>
		</a>
	);
};

/** A source: its title, with a link when there is one, and how much of it was read when that's not the whole thing */
export const SourceLine: React.FC<{ source: TSourceView }> = (props) => {
	const { source } = props;
	const notes = [source.date?.slice(0, 4), readingNote(source.reading ?? null), accessNote(source.access)].filter((note) => note != null);

	return (
		<div className="text-ui text-ink-2">
			{source.link != null ? <OutLink href={source.link}>{source.title}</OutLink> : <span>{source.title}</span>}
			{notes.length > 0 ? <span className="text-ink-3"> · {notes.join(' · ')}</span> : null}
		</div>
	);
};

function readingNote(reading: string | null): string | null {
	switch (reading) {
		case 'read-part':
			return 'partly read';
		case 'second-hand':
			return 'second-hand';
		case 'not-read':
			return 'not read';
		default:
			return null;
	}
}

function accessNote(access: TSourceView['access']): string | null {
	switch (access) {
		case 'paid':
			return 'paid';
		case 'registration':
			return 'registration';
		case 'public':
		case 'private':
			return null;
	}
}

// MARK: - Severity

/** Shape as well as colour: a round dot, a square, and a dashed ring that means unknown, never a pass */
export const SeverityGlyph: React.FC<{ severity: string; size?: number }> = (props) => {
	const { severity, size = 8 } = props;

	switch (severity) {
		case 'error':
			return (
				<span
					aria-label="Error"
					className="bg-error inline-block shrink-0 rounded-full"
					role="img"
					style={{ width: size, height: size }}
				/>
			);
		case 'warning':
			return (
				<span
					aria-label="Warning"
					className="bg-warning inline-block shrink-0 rounded-[1.5px]"
					role="img"
					style={{ width: size, height: size }}
				/>
			);
		case 'not-verified':
			return (
				<span
					aria-label="Not verified"
					className="border-not-verified inline-block shrink-0 rounded-full border border-dashed"
					role="img"
					style={{ width: size + 1, height: size + 1 }}
				/>
			);
		default:
			return (
				<span
					aria-label="Note"
					className="bg-ink-3 inline-block shrink-0 rounded-full"
					role="img"
					style={{ width: size - 3, height: size - 3 }}
				/>
			);
	}
};

// MARK: - Copy

/** Copies text, and says so for a moment */
export const CopyButton: React.FC<{ text: string; label?: string }> = (props) => {
	const { text, label = 'Copy' } = props;
	const [hasCopied, setHasCopied] = React.useState(false);

	return (
		<ControlButton
			onClick={() => {
				void navigator.clipboard.writeText(text).then(() => {
					setHasCopied(true);
					window.setTimeout(() => {
						setHasCopied(false);
					}, 1400);
				});
			}}
		>
			{hasCopied ? 'Copied' : label}
		</ControlButton>
	);
};
