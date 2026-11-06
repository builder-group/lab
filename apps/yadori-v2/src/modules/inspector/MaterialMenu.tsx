import { useFeatureState } from 'feature-react/state';
import React from 'react';
import type { TCore } from '@/environment/core';
import { addFromCatalogCommands, type ProjectCx, useProjectCx } from '@/modules/project';
import { catalogParts } from '@/modules/project/catalog';
import { kindsAtEnds } from '@/modules/project/material-carries';
import { humanise } from './format';
import { MenuList, Popover, TextField } from './kit';
import { kindsRefused, materialFit, type TFitInput } from './material-fit';

/** A material someone could choose: `list:` is on the parts list and `catalog:` comes from a pack */
export interface TMaterialChoice {
	id: string;
	label: string;
	definition: TCore.PartDefinition;
	fit: number;
	refused: string[];
	isListed: boolean;
}

/** What a material has to suit on these connections: the kinds at their ends, their conductors, and the most the checks suggest */
export function fitOfConnections(document: TCore.Project, analysis: TCore.Analysis | null, runIds: string[]): TFitInput {
	const runs = runIds.flatMap((id) => document.runs[id] ?? []);
	const suggested = runIds
		.flatMap((id) => (analysis?.suggestions ?? []).filter((suggestion) => suggestion.runId === id && suggestion.fix?.commands.some((command) => command.name === 'run.setMaterial')))
		.flatMap((suggestion) => (typeof suggestion.value?.value === 'number' ? [{ value: suggestion.value.value, unit: suggestion.value.unit }] : []))
		.reduce<TFitInput['suggested']>((most, one) => (most == null || one.value > most.value ? one : most), null);
	return { kinds: kindsAtEnds(document, runs.flatMap((run) => run.conductors)), conductors: runs[0]?.conductors.length ?? 1, suggested };
}

/** Every material there is, best fit first, each with what it can't carry here. The same guard is in the command. */
export function materialChoices(document: TCore.Project, packs: TCore.Pack[], fit: TFitInput): TMaterialChoice[] {
	const onList = Object.entries(document.parts).filter(([, part]) => part.definition.material != null);
	const fromCatalog = catalogParts(packs).filter(({ pack, part }) => part.material != null && !onList.some(([, listed]) => listed.origin?.packId === pack.manifest.id && listed.definition.id === part.id));
	return [
		...onList.map(([id, part]): TMaterialChoice => ({ id: `list:${id}`, label: part.definition.name, definition: part.definition, fit: materialFit(part.definition, fit), refused: kindsRefused(part.definition, fit), isListed: true })),
		...fromCatalog.map(({ pack, part }): TMaterialChoice => ({ id: `catalog:${pack.manifest.id}:${part.id}`, label: part.name, definition: part, fit: materialFit(part, fit), refused: kindsRefused(part, fit), isListed: false }))
	].sort((a, b) => a.fit - b.fit || Number(b.isListed) - Number(a.isListed) || a.label.localeCompare(b.label, undefined, { numeric: true }));
}

/**
 * What a chip can offer in one press: what meets the suggestion, smallest first, and with no suggestion what the project already
 * draws with. With neither, nothing can be ranked and it's for the person to choose, as the app doesn't guess a size.
 */
export function materialOffers(choices: TMaterialChoice[], fit: TFitInput, most = 3): TMaterialChoice[] {
	const usable = choices.filter((choice) => choice.refused.length === 0 && choice.fit < 1e8);
	return (fit.suggested != null ? usable.filter((choice) => choice.fit < 1e6) : usable.filter((choice) => choice.isListed)).slice(0, most);
}

/** Sets one material on all of these as one Undo step */
export function chooseMaterial(project: ProjectCx, packs: TCore.Pack[], runIds: string[], id: string): void {
	const setAll = (materialId: string | null): { name: string; input: unknown }[] => runIds.map((runId) => ({ name: 'run.setMaterial', input: { id: runId, materialId } }));
	if (id === 'none') {
		project.runAll(setAll(null));
	} else if (id.startsWith('list:')) {
		project.runAll(setAll(id.slice('list:'.length)));
	} else {
		const [, packId, partId] = /^catalog:([^:]+):(.*)$/.exec(id) ?? [];
		const entry = catalogParts(packs).find(({ pack, part }) => pack.manifest.id === packId && part.id === partId);
		if (entry != null) {
			const { partId: listId, commands } = addFromCatalogCommands(project.$document.value, entry.pack, entry.part);
			// Drawing with it says how much is needed, so nothing extra is wanted on top
			project.runAll([...commands, { name: 'part.setExtraQuantity', input: { id: listId, extraQuantity: 0 } }, ...setAll(listId)]);
		}
	}
}

/**
 * The material chooser. Search has focus, Enter takes the best match, and what can't go on these connections isn't a choice:
 * one line says so, and asked for by name it says why.
 */
export const MaterialMenu: React.FC<TMaterialMenuProps> = (props) => {
	const { runIds, anchorRef, onClose, align = 'end' } = props;
	const project = useProjectCx();
	const document = useFeatureState(project.$document);
	const packs = useFeatureState(project.$catalog);
	const analysis = useFeatureState(project.$analysis);
	const [filter, setFilter] = React.useState('');
	const listRef = React.useRef<HTMLDivElement>(null);

	const runs = runIds.flatMap((id) => document.runs[id] ?? []);
	const firstMaterial = runs[0]?.materialId ?? null;
	const sameMaterial = runs.every((run) => run.materialId === firstMaterial) ? firstMaterial : null;
	const hasAnyMaterial = runs.some((run) => run.materialId != null);
	const words = filter.trim().toLowerCase().split(/\s+/).filter((word) => word !== '');
	const kindName = (kind: string): string => packs.flatMap((pack) => pack.portKinds).find((one) => one.id === kind)?.name ?? humanise(kind);
	const all = materialChoices(document, packs, fitOfConnections(document, analysis, runIds));
	const every = all.filter((item) => words.every((word) => item.label.toLowerCase().includes(word)));
	const items = every.filter((item) => item.refused.length === 0 || item.id === `list:${sameMaterial ?? ''}`);
	const refusals = new Map<string, string[]>();
	for (const item of every) {
		if (item.refused.length > 0 && item.id !== `list:${sameMaterial ?? ''}`) {
			const reason = item.refused.map(kindName).join(' or ');
			refusals.set(reason, [...(refusals.get(reason) ?? []), item.label]);
		}
	}

	const pick = (id: string): void => {
		onClose();
		chooseMaterial(project, packs, runIds, id);
	};

	return (
		<Popover
			align={align}
			anchorRef={anchorRef}
			label="Material"
			onClose={onClose}
			testId="material-menu"
			width={240}
		>
			{all.length > 8 ? (
				<div className="p-1.5 pb-0">
					<TextField
						autoFocus
						onChange={(event) => {
							setFilter(event.target.value);
						}}
						onKeyDown={(event) => {
							event.stopPropagation();
							if (event.key === 'Enter' && items[0] != null) {
								event.preventDefault();
								pick(items[0].id);
							} else if (event.key === 'ArrowDown') {
								event.preventDefault();
								listRef.current?.querySelector<HTMLElement>('[role=listbox]')?.focus();
							}
						}}
						placeholder="Find a material"
						value={filter}
					/>
				</div>
			) : null}
			<div
				className="max-h-[280px] overflow-y-auto"
				ref={listRef}
			>
				<MenuList
					items={[...(hasAnyMaterial && words.length === 0 ? [{ id: 'none', label: 'Undecided' }] : []), ...items.map(({ id, label }) => ({ id, label }))]}
					label="Material"
					leavesFocus={all.length > 8}
					onPick={pick}
					selected={sameMaterial != null ? `list:${sameMaterial}` : null}
				/>
				{[...refusals.entries()].map(([reason, names]) => (
					<div
						className="border-line text-ui text-ink-3 border-t px-3 py-1.5"
						data-testid="material-refused"
						key={reason}
					>
						{words.length > 0 ? (
							<>
								<div className="text-ink-2">Doesn't carry {reason}</div>
								{names.slice(0, 6).map((name) => (
									<div key={name}>{name}</div>
								))}
								{names.length > 6 ? <div>and {names.length - 6} more</div> : null}
							</>
						) : (
							<>Materials that don't carry {reason} aren't listed.</>
						)}
					</div>
				))}
			</div>
		</Popover>
	);
};

interface TMaterialMenuProps {
	runIds: string[];
	anchorRef: React.RefObject<HTMLElement | null>;
	onClose: () => void;
	align?: 'start' | 'end';
}
