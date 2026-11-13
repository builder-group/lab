import React from 'react';
import { Button, inputClass } from '@/components/ui';
import { loadComponentLibrary, loadComponentMeta, loadPalette, type CatalogModel, type ComponentLibrary, type PaletteEntry } from '@/modules/catalog';
import { listCustomParts, replaceComponent, swapCandidates, swapGroupFor, type DiagramDoc, type DiagramNode, type SwapCandidate } from '@/modules/diagram';
import { ModelPickerDialog } from './ModelPickerDialog';
import { DialogFrame, SectionLabel } from './shared';

/** Swap a part for another of its kind. Connected wires stay where they still fit. */
export function ReplaceDialog(props: { node: DiagramNode; getDoc: () => DiagramDoc; apply: (doc: DiagramDoc) => void; onNotice: (message: string) => void; onClose: () => void }) {
	const { node, getDoc, apply, onNotice, onClose } = props;
	const [candidates, setCandidates] = React.useState<SwapCandidate[] | null>(null);
	const [groupLabel, setGroupLabel] = React.useState<string | undefined>();
	const [query, setQuery] = React.useState('');
	const [modelStep, setModelStep] = React.useState<{ entry: PaletteEntry; library: ComponentLibrary } | null>(null);
	React.useEffect(() => {
		let cancelled = false;
		Promise.all([loadPalette(), listCustomParts(), loadComponentMeta()])
			.then(([palette, saved, meta]) => {
				if (cancelled) return;
				const archetypeOf = (id: string) => meta[id]?.archetype;
				setCandidates(swapCandidates(node, [...saved, ...palette], archetypeOf));
				setGroupLabel(swapGroupFor((node.data['classifiedArchetype'] as string | undefined) ?? archetypeOf(node.componentId))?.label);
			})
			.catch((cause: Error) => onNotice(cause.message));
		return () => {
			cancelled = true;
		};
	}, [node, onNotice]);
	const finish = (entry: PaletteEntry, model?: CatalogModel) => {
		const result = replaceComponent(getDoc(), node.id, entry, model);
		if (!result) return;
		apply(result.doc);
		const lost = result.orphanedWireIds.length;
		onNotice(lost > 0 ? `${lost} ${lost === 1 ? 'wire' : 'wires'} disconnected. ${result.newLabel} has fewer matching terminals than ${result.previousLabel}. Reconnect them where they belong.` : `Replaced ${result.previousLabel} with ${result.newLabel}`);
		onClose();
	};
	const pick = (candidate: SwapCandidate) => {
		if (!candidate.entry.hasModels) {
			finish(candidate.entry);
			return;
		}
		loadComponentLibrary(candidate.entry.id)
			.then((library) => setModelStep({ entry: candidate.entry, library }))
			.catch(() => finish(candidate.entry));
	};
	if (modelStep) {
		return <ModelPickerDialog library={modelStep.library} onSelect={(model) => finish(modelStep.entry, model)} onClose={() => setModelStep(null)} />;
	}
	const terms = query.trim().toLowerCase();
	const shown = (candidates ?? []).filter((candidate) => !terms || `${candidate.entry.label} ${candidate.entry.brand} ${candidate.archetypeLabel}`.toLowerCase().includes(terms));
	const grouped = new Map<string, SwapCandidate[]>();
	for (const candidate of shown) grouped.set(candidate.archetypeLabel, [...(grouped.get(candidate.archetypeLabel) ?? []), candidate]);
	return (
		<DialogFrame
			title={node.label ? `Replace "${node.label}"` : 'Replace component'}
			description={groupLabel ? `Swap for another component of type: ${groupLabel}. Connected wires stay attached.` : 'Swap for another component of the same type. Connected wires stay attached.'}
			onClose={onClose}
		>
			<input aria-label="Search by name or brand" type="search" className={inputClass} placeholder="Search by name or brand…" value={query} onChange={(event) => setQuery(event.target.value)} />
			<div className="mt-2 max-h-96 space-y-3 overflow-y-auto">
				{[...grouped.entries()].map(([label, items]) => (
					<div key={label}>
						{grouped.size > 1 ? <SectionLabel>{label}</SectionLabel> : null}
						<ul>
							{items.map(({ entry, saved }) => (
								<li key={entry.id}>
									<button type="button" className="hover:bg-muted flex w-full items-center gap-2 rounded p-1.5 text-left" onClick={() => pick({ entry, archetype: '', archetypeLabel: label, saved })}>
										<span className="bg-muted flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded">{entry.shape ? <img src={`/shapes/${entry.shape}.svg`} alt="" loading="lazy" className="max-h-full max-w-full object-contain" /> : null}</span>
										<span className="min-w-0">
											<span className="block truncate text-sm">{entry.label}</span>
											<span className="text-muted-foreground block truncate text-xs capitalize">
												{saved ? 'Your saved component' : entry.brand}
												{entry.hasModels ? ' · Choose a model next' : ''}
											</span>
										</span>
									</button>
								</li>
							))}
						</ul>
					</div>
				))}
				{candidates && candidates.length === 0 ? <p className="text-muted-foreground p-3 text-center text-sm">No other components of this type to swap to.</p> : null}
				{candidates && candidates.length > 0 && shown.length === 0 ? <p className="text-muted-foreground p-3 text-center text-sm">No components match that search.</p> : null}
			</div>
			<div className="mt-3 flex justify-end">
				<Button onClick={onClose}>Cancel</Button>
			</div>
		</DialogFrame>
	);
}
