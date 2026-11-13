import React from 'react';
import { loadPalette, type PaletteEntry } from '@/modules/catalog';

export function SectionLabel(props: { children: React.ReactNode }) {
	return <h3 className="text-muted-foreground mb-1 text-xs font-medium">{props.children}</h3>;
}

/** The two columns of dots a row is dragged by. */
export function GripIcon() {
	return (
		<svg aria-hidden viewBox="0 0 12 12" className="h-3 w-3 shrink-0" fill="currentColor">
			{[2, 6, 10].flatMap((y) => [4, 8].map((x) => <circle key={`${x},${y}`} cx={x} cy={y} r={1} />))}
		</svg>
	);
}

export function ToggleRow(props: { label: string; checked: boolean; onChange: (checked: boolean) => void; hint?: string }) {
	const { label, checked, onChange, hint } = props;
	return (
		<label className="flex items-start gap-2 text-sm">
			<input type="checkbox" className="mt-0.5" checked={checked} onChange={(event) => onChange(event.target.checked)} />
			<span>
				{label}
				{hint ? <span className="text-muted-foreground block text-xs">{hint}</span> : null}
			</span>
		</label>
	);
}

export function SliderRow(props: { label: string; value: number; min: number; max: number; step?: number; suffix?: string; onChange: (value: number) => void }) {
	const { label, value, min, max, step = 1, suffix = '', onChange } = props;
	return (
		<label className="block">
			<span className="text-muted-foreground mb-1 flex justify-between text-xs font-medium">
				<span>{label}</span>
				<span className="font-mono">
					{value}
					{suffix}
				</span>
			</span>
			<input type="range" className="w-full" aria-label={label} min={min} max={max} step={step} value={value} onChange={(event) => onChange(Number(event.target.value))} />
		</label>
	);
}

export function ColorRow(props: { label: string; value: string; onChange: (value: string) => void }) {
	const { label, value, onChange } = props;
	return (
		<label className="flex items-center justify-between gap-2 text-xs">
			<span className="text-muted-foreground font-medium">{label}</span>
			<input type="color" aria-label={label} className="h-7 w-12" value={value} onChange={(event) => onChange(event.target.value)} />
		</label>
	);
}

export function DialogFrame(props: { title: string; description?: string; onClose: () => void; width?: string; children: React.ReactNode }) {
	const { title, description, onClose, width = 'max-w-lg', children } = props;
	const ref = React.useRef<HTMLDialogElement>(null);
	React.useEffect(() => {
		const dialog = ref.current;
		if (dialog && !dialog.open) dialog.showModal();
	}, []);
	return (
		<dialog ref={ref} onClose={onClose} className={`bg-card text-foreground border-border m-auto w-full ${width} rounded-lg border p-5 shadow-xl backdrop:bg-black/30`}>
			<h2 className="font-display text-base font-semibold">{title}</h2>
			{description ? <p className="text-muted-foreground mt-1 text-sm">{description}</p> : null}
			<div className="mt-3">{children}</div>
		</dialog>
	);
}

let cachedPalette: Map<string, PaletteEntry> | null = null;

/** The component a part was placed from, for its original size. */
export function usePaletteEntry(componentId: string): PaletteEntry | null {
	const [entry, setEntry] = React.useState<PaletteEntry | null>(() => cachedPalette?.get(componentId) ?? null);
	React.useEffect(() => {
		let cancelled = false;
		loadPalette()
			.then((palette) => {
				cachedPalette ??= new Map(palette.map((candidate) => [candidate.id, candidate]));
				if (!cancelled) setEntry(cachedPalette.get(componentId) ?? null);
			})
			.catch(() => {
				if (!cancelled) setEntry(null);
			});
		return () => {
			cancelled = true;
		};
	}, [componentId]);
	return entry;
}

const COLLAPSED_KEY = 'wireframe-inspector-collapsed';

function readCollapsed(): Set<string> {
	try {
		return new Set(JSON.parse(localStorage.getItem(COLLAPSED_KEY) ?? '[]') as string[]);
	} catch {
		return new Set();
	}
}

/** Which inspector sections are folded away, remembered between sessions. */
export function useCollapsedSections() {
	const [collapsed, setCollapsedSet] = React.useState(readCollapsed);
	return {
		isCollapsed: (id: string) => collapsed.has(id),
		setCollapsed: (id: string, isCollapsed: boolean) => {
			if (collapsed.has(id) === isCollapsed) return;
			const next = new Set(collapsed);
			if (isCollapsed) next.add(id);
			else next.delete(id);
			setCollapsedSet(next);
			try {
				localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...next]));
			} catch {
				// A private window keeps it for this session only.
			}
		}
	};
}
