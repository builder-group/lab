import React from 'react';
import { cn } from '@/lib';
import { inputClass } from './ui';

export interface ComboboxGroup {
	heading: string;
	items: readonly string[];
	/** These can be forgotten from the list. */
	removable?: boolean;
}

/**
 * A searchable list with your own saved values alongside the built-in ones. Typing something new
 * offers to add it. Opens on a button, or straight away when it stands in for a table cell.
 */
export function SavedCombobox(props: {
	value: string;
	label: string;
	groups: ComboboxGroup[];
	onPick: (value: string) => void;
	onSave?: (value: string) => void;
	onForget?: (value: string) => void;
	/** Shown on the button when nothing is chosen. */
	placeholder?: string;
	searchPlaceholder?: string;
	addLabel?: (text: string) => string;
	forgetLabel?: (item: string) => string;
	/** Offers "no value" at the top of the list. */
	clearLabel?: string;
	startOpen?: boolean;
	onClose?: () => void;
	buttonClassName?: string;
}) {
	const { value, label, groups, onPick, onSave, onForget, placeholder, searchPlaceholder, addLabel, forgetLabel, clearLabel, startOpen, onClose, buttonClassName } = props;
	const [isOpen, setIsOpen] = React.useState(startOpen === true);
	const [query, setQuery] = React.useState('');
	const anchorRef = React.useRef<HTMLDivElement>(null);
	const panelRef = React.useRef<HTMLDivElement>(null);
	const [spot, setSpot] = React.useState<{ left: number; top: number } | null>(null);

	const close = React.useCallback(() => {
		setIsOpen(false);
		setQuery('');
		onClose?.();
	}, [onClose]);

	React.useLayoutEffect(() => {
		if (!isOpen) return;
		const box = anchorRef.current?.getBoundingClientRect();
		if (!box) return;
		const width = 256;
		const height = panelRef.current?.offsetHeight ?? 280;
		const left = Math.max(8, Math.min(box.left, window.innerWidth - width - 8));
		const fitsBelow = box.bottom + height + 8 <= window.innerHeight;
		setSpot({ left, top: fitsBelow ? box.bottom + 2 : Math.max(8, box.top - height - 2) });
	}, [isOpen]);

	React.useEffect(() => {
		if (!isOpen) return;
		const onDown = (event: PointerEvent) => {
			const target = event.target as Node;
			if (!panelRef.current?.contains(target) && !anchorRef.current?.contains(target)) close();
		};
		document.addEventListener('pointerdown', onDown, true);
		return () => document.removeEventListener('pointerdown', onDown, true);
	}, [isOpen, close]);

	const typed = query.trim();
	const needle = typed.toLowerCase();
	const everything = groups.flatMap((group) => [...group.items]);
	const isNew = typed !== '' && !everything.some((item) => item.toLowerCase() === needle);
	const shown = groups.map((group) => ({ ...group, items: group.items.filter((item) => item.toLowerCase().includes(needle)) })).filter((group) => group.items.length > 0);

	const pick = (next: string) => {
		onPick(next);
		close();
	};
	const addTyped = () => {
		onSave?.(typed);
		pick(typed);
	};

	return (
		<div ref={anchorRef} className="w-full min-w-0">
			{startOpen ? null : (
				<button type="button" aria-haspopup="listbox" aria-expanded={isOpen} aria-label={value ? `${label}: ${value}` : label} className={cn(inputClass, 'truncate text-left', !value && 'text-muted-foreground', buttonClassName)} onClick={() => (isOpen ? close() : setIsOpen(true))}>
					{value || placeholder || 'Choose…'}
				</button>
			)}
			{isOpen ? (
				<div ref={panelRef} role="dialog" aria-label={label} className="border-border bg-card fixed z-50 w-64 rounded-md border shadow-lg" style={spot ?? { left: -9999, top: 0 }}>
					<input
						autoFocus
						type="search"
						aria-label={searchPlaceholder ?? `Search ${label.toLowerCase()}`}
						placeholder={searchPlaceholder ?? 'Search…'}
						className="border-border bg-card w-full rounded-t-md border-b px-2 py-1.5 text-sm outline-none"
						value={query}
						onChange={(event) => setQuery(event.target.value)}
						onKeyDown={(event) => {
							event.stopPropagation();
							if (event.key === 'Escape') {
								event.preventDefault();
								close();
							} else if (event.key === 'Enter') {
								event.preventDefault();
								const exact = everything.find((item) => item.toLowerCase() === needle);
								const first = shown[0]?.items[0];
								if (exact) pick(exact);
								else if (isNew) addTyped();
								else if (first) pick(first);
							}
						}}
					/>
					<div className="max-h-56 overflow-y-auto py-1" role="listbox" aria-label={label}>
						{clearLabel && !typed ? (
							<button type="button" role="option" aria-selected={!value} className="hover:bg-muted text-muted-foreground block w-full px-2 py-1 text-left text-sm" onClick={() => pick('')}>
								{clearLabel}
							</button>
						) : null}
						{shown.map((group) => (
							<div key={group.heading}>
								<p className="text-muted-foreground px-2 pt-1.5 pb-0.5 text-[11px] font-medium">{group.heading}</p>
								{group.items.map((item) => (
									<div key={item} className="hover:bg-muted flex items-center">
										<button type="button" role="option" aria-selected={item === value} className={cn('min-w-0 flex-1 truncate px-2 py-1 text-left text-sm', item === value && 'font-medium')} onClick={() => pick(item)}>
											{item}
										</button>
										{group.removable && onForget ? (
											<button type="button" aria-label={forgetLabel?.(item) ?? `Forget ${item}`} title={forgetLabel?.(item) ?? `Forget ${item}`} className="text-muted-foreground hover:text-destructive px-2 text-xs" onClick={() => onForget(item)}>
												Forget
											</button>
										) : null}
									</div>
								))}
							</div>
						))}
						{shown.length === 0 && !isNew ? <p className="text-muted-foreground px-2 py-2 text-sm">Nothing to choose yet. Type a value.</p> : null}
					</div>
					{isNew ? (
						<button type="button" className="border-border hover:bg-muted block w-full border-t px-2 py-1.5 text-left text-sm" onClick={addTyped}>
							{addLabel?.(typed) ?? `Add “${typed}”`}
						</button>
					) : null}
				</div>
			) : null}
		</div>
	);
}
