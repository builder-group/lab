import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { analyzeProject, type TCore } from '@/environment/core';
import { materialMeasure } from '@/modules/catalog/catalog-search';
import { addFromCatalogCommands, applyCommands, materialKindsOf, type ProjectCx, type TCommandCall, useProjectCx } from '@/modules/project';
import { catalogParts } from '@/modules/project/catalog';
import { kindsAtEnds } from '@/modules/project/material-carries';
import { humanise } from './format';
import { MenuList, Popover, TextField } from './kit';
import { isTooSmall, kindsRefused, materialFit, type TFitInput } from './material-fit';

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

/** By what it measures, so a size sorts as a size: `18 AWG` is under `1/0 AWG` whatever their names say. What says no size comes last. */
function compareSizes(a: TCore.PartDefinition, b: TCore.PartDefinition): number {
	const [one, other] = [materialMeasure(a), materialMeasure(b)];
	if (one == null || other == null) {
		return Number(one == null) - Number(other == null);
	}
	return one.unit !== other.unit ? one.unit.localeCompare(other.unit) : one.value - other.value;
}

/** Every material there is, best fit first, each with what it can't carry here. The same guard is in the command. */
export function materialChoices(document: TCore.Project, packs: TCore.Pack[], fit: TFitInput): TMaterialChoice[] {
	const kinds = materialKindsOf(packs);
	const onList = Object.entries(document.parts).filter(([, part]) => part.definition.material != null);
	const fromCatalog = catalogParts(packs).filter(({ pack, part }) => part.material != null && !onList.some(([, listed]) => listed.origin?.packId === pack.manifest.id && listed.definition.id === part.id));
	return [
		...onList.map(([id, part]): TMaterialChoice => ({ id: `list:${id}`, label: part.definition.name, definition: part.definition, fit: materialFit(part.definition, fit, kinds), refused: kindsRefused(part.definition, fit), isListed: true })),
		...fromCatalog.map(({ pack, part }): TMaterialChoice => ({ id: `catalog:${pack.manifest.id}:${part.id}`, label: part.name, definition: part, fit: materialFit(part, fit, kinds), refused: kindsRefused(part, fit), isListed: false }))
	].sort((a, b) => a.fit - b.fit || Number(b.isListed) - Number(a.isListed) || compareSizes(a.definition, b.definition) || a.label.localeCompare(b.label, undefined, { numeric: true }));
}

/**
 * What a chip can offer in one press: what meets the suggestion, smallest first, and with no suggestion what the project already
 * draws with. With neither, nothing can be ranked and it's for the person to choose, as the app doesn't guess a size.
 */
export function materialOffers(choices: TMaterialChoice[], fit: TFitInput, most = 3): TMaterialChoice[] {
	const usable = choices.filter((choice) => choice.refused.length === 0 && choice.fit < 1e8);
	return (fit.suggested != null ? usable.filter((choice) => choice.fit < 1e6) : usable.filter((choice) => choice.isListed)).slice(0, most);
}

/** What setting one material on all of these takes */
export function materialCommands(document: TCore.Project, packs: TCore.Pack[], runIds: string[], id: string): TCommandCall[] {
	const setAll = (materialId: string | null): TCommandCall[] => runIds.map((runId) => ({ name: 'run.setMaterial', input: { id: runId, materialId } }));
	if (id === 'none') {
		return setAll(null);
	}
	if (id.startsWith('list:')) {
		return setAll(id.slice('list:'.length));
	}
	const [, packId, partId] = /^catalog:([^:]+):(.*)$/.exec(id) ?? [];
	const entry = catalogParts(packs).find(({ pack, part }) => pack.manifest.id === packId && part.id === partId);
	if (entry == null) {
		return [];
	}
	const { partId: listId, commands } = addFromCatalogCommands(document, entry.pack, entry.part);
	// Drawing with it says how much is needed, so nothing extra is wanted on top
	return [...commands, { name: 'part.setExtraQuantity', input: { id: listId, extraQuantity: 0 } }, ...setAll(listId)];
}

/** Sets one material on all of these as one Undo step */
export function chooseMaterial(project: ProjectCx, packs: TCore.Pack[], runIds: string[], id: string): void {
	const commands = materialCommands(project.$document.value, packs, runIds, id);
	if (commands.length > 0) {
		project.runAll(commands);
	}
}

/**
 * The smallest larger material that takes a problem off a connection, tried on a copy with the checks themselves, so it never names
 * what they wouldn't pass. Its own family comes first, as that's what's being bought. Null when nothing there is does it.
 */
export function materialThatClears(document: TCore.Project, packs: TCore.Pack[], runId: string, instanceKey: string): TMaterialChoice | null {
	const run = document.runs[runId];
	const own = run?.materialId != null ? document.parts[run.materialId]?.definition : null;
	const size = own != null ? materialMeasure(own) : null;
	if (own == null || size == null) {
		return null;
	}
	const clears = (choice: TMaterialChoice): boolean => {
		const [isEditOk, , next] = applyCommands(document, materialCommands(document, packs, [runId], choice.id));
		const [isAnalysisOk, , analysis] = isEditOk ? analyzeProject(next, packs) : [false];
		return isAnalysisOk === true && !analysis?.findings.some((finding) => finding.instanceKey === instanceKey || (finding.severity === 'error' && finding.runIds.includes(runId)));
	};
	// Larger holds up against more, so halving finds the smallest in a few tries
	const smallestIn = (choices: TMaterialChoice[]): TMaterialChoice | null => {
		let [low, high, found] = [0, choices.length - 1, null as TMaterialChoice | null];
		while (low <= high) {
			const middle = (low + high) >> 1;
			const choice = choices[middle] as TMaterialChoice;
			if (clears(choice)) {
				[found, high] = [choice, middle - 1];
			} else {
				low = middle + 1;
			}
		}
		return found;
	};
	const larger = materialChoices(document, packs, fitOfConnections(document, null, [runId]))
		.filter((choice) => {
			const measure = materialMeasure(choice.definition);
			return choice.refused.length === 0 && choice.fit < 1e8 && measure?.unit === size.unit && measure.value > size.value;
		})
		.sort((a, b) => compareSizes(a.definition, b.definition));
	const familyOf = (name: string): string => name.split(/\s\d/)[0] ?? name;
	return smallestIn(larger.filter((choice) => familyOf(choice.label) === familyOf(own.name))) ?? smallestIn(larger);
}

/** What takes the worst problem off these connections, when the checks have no suggestion of their own to say so */
function suggestedByTrying(document: TCore.Project, analysis: TCore.Analysis | null, packs: TCore.Pack[], runIds: string[]): TFitInput['suggested'] {
	const [runId] = runIds;
	const failing = runId != null && runIds.length === 1 ? analysis?.findings.find((finding) => finding.severity === 'error' && !finding.isDismissed && finding.runIds.length === 1 && finding.runIds[0] === runId) : null;
	const clearing = runId != null && failing != null ? materialThatClears(document, packs, runId, failing.instanceKey) : null;
	return clearing != null ? materialMeasure(clearing.definition) : null;
}

/**
 * The material chooser. What meets what's asked for comes first, smallest first, and what doesn't comes after and says so. Search has focus, Enter takes the best match, and what can't go on these connections isn't a choice:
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
	const all = React.useMemo(() => {
		const fit = fitOfConnections(document, analysis, runIds);
		return materialChoices(document, packs, { ...fit, suggested: fit.suggested ?? suggestedByTrying(document, analysis, packs, runIds) });
	}, [document, analysis, packs, runIds]);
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
					items={[...(hasAnyMaterial && words.length === 0 ? [{ id: 'none', label: 'Undecided' }] : []), ...items.map(({ id, label, fit }) => ({ id, label, note: isTooSmall(fit) ? 'Too small' : undefined }))]}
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
