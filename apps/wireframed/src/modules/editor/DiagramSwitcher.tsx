import React from 'react';
import { cn } from '@/lib';
import { inputClass } from '@/components/ui';
import { listDiagrams, type DiagramRecord } from '@/modules/diagram';

const RECENT_LIMIT = 8;

/** The menu beside a diagram's name: its recent neighbours, and the ways out to the rest. */
export function DiagramSwitcher(props: { currentId: string; onOpen: (id: string) => void; onBrowseAll: () => void; onNew: () => void; onVersions: () => void; onRename: () => void }) {
	const { currentId, onOpen, onBrowseAll, onNew, onVersions, onRename } = props;
	const [isOpen, setIsOpen] = React.useState(false);
	const [diagrams, setDiagrams] = React.useState<DiagramRecord[] | null>(null);
	const [query, setQuery] = React.useState('');
	const anchorRef = React.useRef<HTMLDivElement>(null);

	React.useEffect(() => {
		if (!isOpen) return;
		let cancelled = false;
		listDiagrams()
			.then((records) => {
				if (!cancelled) setDiagrams(records);
			})
			.catch(() => {
				if (!cancelled) setDiagrams([]);
			});
		const onDown = (event: PointerEvent) => {
			if (!anchorRef.current?.contains(event.target as Node)) setIsOpen(false);
		};
		document.addEventListener('pointerdown', onDown, true);
		return () => {
			cancelled = true;
			document.removeEventListener('pointerdown', onDown, true);
		};
	}, [isOpen]);

	const needle = query.trim().toLowerCase();
	const others = (diagrams ?? []).filter((record) => record.id !== currentId && record.name.toLowerCase().includes(needle)).sort((a, b) => b.updatedAt - a.updatedAt);
	const shown = needle ? others : others.slice(0, RECENT_LIMIT);
	const close = (then: () => void) => () => {
		setIsOpen(false);
		setQuery('');
		then();
	};
	const row = 'hover:bg-muted block w-full truncate px-3 py-1.5 text-left text-sm';

	return (
		<div ref={anchorRef} className="relative shrink-0">
			<button type="button" aria-label="Switch diagram" aria-haspopup="menu" aria-expanded={isOpen} title="Switch diagram" className={cn('hover:bg-muted text-muted-foreground flex h-7 w-6 items-center justify-center rounded text-xs', isOpen && 'bg-muted')} onClick={() => setIsOpen(!isOpen)}>
				▾
			</button>
			{isOpen ? (
				<div role="menu" aria-label="Switch diagram" className="border-border bg-card absolute top-full left-0 z-50 mt-1 w-72 rounded-md border py-1 shadow-lg">
					<button type="button" role="menuitem" className={row} onClick={close(onRename)}>
						Rename this diagram
					</button>
					<button type="button" role="menuitem" className={row} onClick={close(onVersions)}>
						Version history…
					</button>
					<div className="border-border my-1 border-t" />
					<div className="px-2 pb-1">
						<input type="search" autoFocus aria-label="Search diagrams" placeholder="Search diagrams…" className={cn(inputClass, 'h-7 text-xs')} value={query} onChange={(event) => setQuery(event.target.value)} />
					</div>
					<p className="text-muted-foreground px-3 pt-1 text-[11px] font-medium">Recent diagrams</p>
					<div className="max-h-56 overflow-y-auto">
						{diagrams === null ? <p className="text-muted-foreground px-3 py-1.5 text-sm">Loading diagrams…</p> : null}
						{diagrams !== null && shown.length === 0 ? <p className="text-muted-foreground px-3 py-1.5 text-sm">No saved diagrams found.</p> : null}
						{shown.map((record) => (
							<button key={record.id} type="button" role="menuitem" className={row} onClick={close(() => onOpen(record.id))}>
								{record.name}
							</button>
						))}
					</div>
					<div className="border-border my-1 border-t" />
					<button type="button" role="menuitem" className={row} onClick={close(onBrowseAll)}>
						Browse all diagrams…
					</button>
					<button type="button" role="menuitem" className={row} onClick={close(onNew)}>
						New diagram
					</button>
				</div>
			) : null}
		</div>
	);
}
