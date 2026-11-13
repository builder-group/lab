import { useFeatureState } from 'feature-react/state';
import React from 'react';
import type { StudioCx } from '@/modules/studio';
import { libraryItemLabel } from './FilmLibraryCx';

/**
 * Export This Look…, from Themes: a name, then the current look always goes in as a theme under that name, with any
 * skins and decor ticked, and Notes for Agents, the Pack's `AGENTS.md`, started from what the film wears
 */
export const ExportPackSheet: React.FC<{ cx: StudioCx }> = ({ cx }) => {
	const options = useFeatureState(cx.library.$exportPack);
	const items = useFeatureState(cx.library.$projectItems);
	const history = useFeatureState(cx.$history);
	const project = history?.present ?? null;

	React.useEffect(() => {
		if (options == null) return;
		function onKeyDown(event: KeyboardEvent): void {
			if (event.key !== 'Escape') return;
			event.preventDefault();
			event.stopPropagation();
			cx.library.$exportPack.set(null);
		}
		window.addEventListener('keydown', onKeyDown, true);
		return () => window.removeEventListener('keydown', onKeyDown, true);
	}, [cx, options == null]); // eslint-disable-line react-hooks/exhaustive-deps -- rebinding on each keystroke isn't needed

	if (options == null || project == null) return null;
	const assets = items.filter((item) => item.manifest?.role === 'skin' || item.manifest?.role === 'decoration');

	function toggle(id: string): void {
		if (options == null) return;
		cx.library.$exportPack.set({ ...options, assetIds: options.assetIds.includes(id) ? options.assetIds.filter((item) => item !== id) : [...options.assetIds, id] });
	}

	async function exportPack(): Promise<void> {
		if (options == null) return;
		const [isExportedOk, , path] = await cx.library.exportPack({ ...options, includesTheme: true });
		if (isExportedOk && path != null) cx.library.$exportPack.set(null);
	}

	return (
		<div className="absolute inset-0 z-50 flex justify-center bg-black/10" onPointerDown={(event) => event.stopPropagation()}>
			<div role="dialog" aria-modal aria-label="Export This Look" className="mm-sheet flex w-[480px] flex-col">
				<div className="font-semibold">Export This Look</div>
				<label className="flex items-center gap-3">
					<span className="w-[64px] text-right text-[var(--text-secondary)]">Name</span>
					<input className="mm-input flex-1" autoFocus value={options.name} onChange={(event) => cx.library.$exportPack.set({ ...options, name: event.target.value })} />
				</label>
				<label className="flex items-center gap-3">
					<span className="w-[64px] text-right text-[var(--text-secondary)]">Author</span>
					<input className="mm-input flex-1" placeholder="Optional" value={options.author ?? ''} onChange={(event) => cx.library.$exportPack.set({ ...options, author: event.target.value })} />
				</label>
				<label className="flex items-center gap-3">
					<span className="w-[64px] text-right text-[var(--text-secondary)]">Link</span>
					<input className="mm-input flex-1" placeholder="Optional: where to get this Pack" value={options.link ?? ''} onChange={(event) => cx.library.$exportPack.set({ ...options, link: event.target.value })} />
				</label>
				<label className="flex items-start gap-3">
					<span className="w-[64px] pt-1 text-right leading-tight text-[var(--text-secondary)]">Notes for Agents</span>
					<textarea
						className="mm-input flex-1 resize-none py-1 font-mono text-[11px] leading-[1.45]"
						style={{ height: 132 }}
						aria-label="Notes for Agents"
						title="Saved as the Pack's AGENTS.md: the mood, which skin goes on what and what to avoid, so an agent can wear this look or make one like it"
						value={options.agentNotes ?? ''}
						onChange={(event) => cx.library.$exportPack.set({ ...options, agentNotes: event.target.value })}
						onKeyDown={(event) => event.stopPropagation()}
					/>
				</label>
				<div className="flex max-h-[220px] flex-col overflow-y-auto rounded-[8px] border border-[var(--separator)] bg-[var(--content)]">
					<label className="flex h-7 items-center gap-2 border-b border-[var(--separator)] px-3 last:border-b-0">
						<input type="checkbox" className="mm-checkbox" checked disabled aria-label="The current look always goes in" />
						<span className="flex-1 truncate">{options.name.trim() || 'This film'}</span>
						<span className="text-[11px] text-[var(--text-tertiary)]">Theme</span>
					</label>
					{assets.map((item) => (
						<label key={item.id} className="flex h-7 items-center gap-2 border-b border-[var(--separator)] px-3 last:border-b-0">
							<input type="checkbox" className="mm-checkbox" checked={options.assetIds.includes(item.id)} onChange={() => toggle(item.id)} />
							<span className="flex-1 truncate">{libraryItemLabel(item)}</span>
							<span className="text-[11px] text-[var(--text-tertiary)]">{item.manifest?.role === 'skin' ? 'Skin' : 'Decor'}</span>
						</label>
					))}
				</div>
				<div className="flex items-center justify-end gap-2">
					<button className="mm-button" data-size="dialog" onClick={() => cx.library.$exportPack.set(null)} title="Cancel (Esc)" type="button">
						Cancel
					</button>
					<button className="mm-button" data-size="dialog" data-variant="primary" disabled={options.name.trim() === ''} onClick={() => void exportPack()} type="button">
						Export…
					</button>
				</div>
			</div>
		</div>
	);
};
