import React from 'react';
import { Button, CommitInput, inputClass } from '@/components/ui';
import { fuseStyleOptions, fuseStylePatch, setNodeData, slotRows, slotsOf, wayName, type DiagramDoc, type DiagramNode, type FuseSlot, type FuseStyleOption } from '@/modules/diagram';
import { classTSlotRating, classTSlots, connectedComponents, describeNode, MANUAL_FUSE_RATING, pvStringSlots, slotRatingFor, type ConnectedComponent } from '@/modules/engine';
import type { NodeSectionProps } from '../InspectorPanel';
import { SectionLabel } from './shared';

export type FuseEditorKind = 'distributor' | 'class-t-power-in' | 'fused-busbar' | 'dc-fuse-box' | 'battery-terminal-fuse' | 'pv-strings';

const MAX_SLOTS: Record<FuseEditorKind, number> = { distributor: 4, 'class-t-power-in': 2, 'fused-busbar': 12, 'dc-fuse-box': 12, 'battery-terminal-fuse': 6, 'pv-strings': 6 };
const SIMPLE_BOX_MAX = 10;
const MANUAL = '__manual__';

const HELP: Record<FuseEditorKind, (max: number) => string> = {
	'class-t-power-in': (max) => `One Class-T fuse per connected battery, added automatically as you wire them, or add one yourself (max ${max}). Standard ratings: 225 / 250 / 350 / 400 A.`,
	'dc-fuse-box': () => 'Assign fuses to connected DC loads. Switches and relays are passed through.',
	'fused-busbar': (max) => `Add fuses to the bus bar (max ${max})`,
	'pv-strings': () => "One breaker per string input, protecting that string from the others backfeeding it (NEC 690.9). Each is sized at 1.56 × the string's short-circuit current.",
	'battery-terminal-fuse': (max) => (max === 1 ? 'Auto-detects the connected device and sizes the fuse to protect it.' : `Assign one fuse per stud (max ${max}). Auto-sized to the connected device.`),
	distributor: () => 'Up to 4 fuses can be installed'
};

/** Which slot editor a part gets, from what the engine says it is. */
export function fuseEditorKind(node: DiagramNode): FuseEditorKind | null {
	const { distributorKind, slotProtects } = describeNode(node);
	switch (distributorKind) {
		case 'lynx-distributor':
			return 'distributor';
		case 'power-in':
			return 'class-t-power-in';
		case 'fused-busbar':
			return 'fused-busbar';
		case 'fuse-box':
			return slotProtects === 'battery-terminal' ? 'battery-terminal-fuse' : slotProtects === 'pv-strings' ? 'pv-strings' : 'dc-fuse-box';
		default:
			return null;
	}
}

export const hasFuseSlots = (node: DiagramNode): boolean => fuseEditorKind(node) !== null || node.type === 'fusebox';

function offered(doc: DiagramDoc, node: DiagramNode, kind: FuseEditorKind | null): ConnectedComponent[] {
	if (doc.wires.length === 0 || kind === 'pv-strings') return [];
	try {
		return connectedComponents(doc, node.id, kind === 'class-t-power-in' ? 'batteries' : kind === 'dc-fuse-box' ? 'appliances' : 'all');
	} catch {
		return [];
	}
}

const slotFor = (candidate: ConnectedComponent, rating: { rating?: string; calculationInfo?: Record<string, unknown> } | null): FuseSlot => ({
	label: candidate.label,
	amp: rating?.rating ?? '',
	connectedNodeId: candidate.nodeId,
	...(candidate.groupedNodes ? { groupedNodeIds: candidate.groupedNodes.map((grouped) => grouped.nodeId) } : {}),
	...(candidate.groupType ? { groupType: candidate.groupType } : {}),
	...(rating?.calculationInfo ? { calculationInfo: rating.calculationInfo } : {})
});

const takenSlotIds = (slots: FuseSlot[]): Set<string> => new Set(slots.flatMap((slot) => [...(slot.connectedNodeId ? [slot.connectedNodeId] : []), ...(slot.groupedNodeIds ?? [])]));

const isTaken = (candidate: ConnectedComponent, taken: Set<string>): boolean => taken.has(candidate.nodeId) || !!candidate.groupedNodes?.some((grouped) => taken.has(grouped.nodeId));

function pvStringChoices(doc: DiagramDoc, node: DiagramNode): FuseSlot[] {
	try {
		return pvStringSlots(doc, node.id) as FuseSlot[];
	} catch {
		return [];
	}
}

/** What each slot would be rated at now: by battery, by string, or by the part it protects. */
function slotSuggestions(doc: DiagramDoc, node: DiagramNode, slots: FuseSlot[], candidates: ConnectedComponent[], kind: FuseEditorKind | null, pvChoices: FuseSlot[]): Map<number, FuseSlot> {
	const found = new Map<number, FuseSlot>();
	try {
		if (kind === 'class-t-power-in') {
			const list = classTSlots(doc, node.id) as FuseSlot[];
			slots.forEach((slot, index) => {
				const match = slot.connectedNodeId ? list.find((item) => item.connectedNodeId === slot.connectedNodeId) : slots.length === list.length ? list[index] : undefined;
				if (match?.amp) found.set(index, match);
			});
		} else if (kind === 'pv-strings') {
			slots.forEach((slot, index) => {
				const match = pvChoices.find((item) => item.position === slot.position);
				if (match?.amp) found.set(index, match);
			});
		} else {
			slots.forEach((slot, index) => {
				const candidate = candidates.find((item) => item.nodeId === slot.connectedNodeId);
				if (!candidate) return;
				const rating = slotRatingFor(doc, node.id, candidate);
				if (rating.rating) found.set(index, { ...slot, amp: rating.rating, ...(rating.calculationInfo ? { calculationInfo: rating.calculationInfo } : {}) });
			});
		}
	} catch {
		found.clear();
	}
	return found;
}

/** One slot's sizing at a glance: how the rating came about, what's suggested, and a button to take it. */
function SlotRatingStatus(props: { info: FuseSlot['calculationInfo']; selected: string | undefined; suggested: string | undefined; onRecalculate: () => void }) {
	const { info, selected, suggested, onRecalculate } = props;
	const isCustom = info?.['userOverride'] === true;
	const isCalculated = info?.['wasAutoSized'] === true;
	const differs = !!suggested && !!selected && suggested !== selected;
	const atFamilyMax = !isCustom && isCalculated && info?.['familyCapExceeded'] === true;
	const familyMax = info?.['familyMax'];
	const status = isCustom ? 'Custom rating set' : !isCalculated ? 'Not calculated yet' : atFamilyMax ? 'At fuse family maximum' : differs ? 'Rating differs from calculation' : 'Slot sizing OK';
	const title = differs ? `Set this slot to ${suggested}` : isCustom ? 'Replace your custom value with the calculated rating' : isCalculated ? 'Recalculate this rating from the connected devices' : 'Size this rating from the connected devices';
	const rated = info?.['ratedCurrent'];
	const multiplier = info?.['multiplier'];
	const source = info?.['source'];
	return (
		<div className="space-y-1 text-xs">
			<div className="flex items-center justify-between gap-2">
				<span className="min-w-0 truncate font-medium">{status}</span>
				<Button className="h-7 shrink-0 px-2 text-xs" title={title} onClick={onRecalculate}>
					{differs ? `Set to ${suggested}` : 'Recalculate'}
				</Button>
			</div>
			{differs ? (
				<p className="text-muted-foreground">
					Suggested rating: <strong className="text-foreground">{suggested}</strong> (nearest standard)
				</p>
			) : null}
			{atFamilyMax ? (
				<p className="text-muted-foreground">
					<strong>At family max:</strong> The required current exceeds the largest fuse this holder or fuse family takes{familyMax ? ` (${String(familyMax)}A)` : ''}. The rating has been clamped: consider a larger holder, a higher-capacity fuse family or splitting the load across fuses.
				</p>
			) : null}
			{isCalculated && !isCustom ? (
				<details className="text-muted-foreground">
					<summary className="cursor-pointer">Details</summary>
					{source ? <p>Driven by: {String(source)}</p> : null}
					{rated !== undefined ? (
						<p>
							Calculation: {String(rated)}A × {multiplier === undefined ? '?' : String(multiplier)} = {Number(info?.['calculatedMin'] ?? 0).toFixed(1)}A min
						</p>
					) : null}
				</details>
			) : null}
		</div>
	);
}

/** A fuse block's slots: what each protects, its rating and type, and per-fuse or whole-board recalculation. */
export function FuseSlotsEditor(props: NodeSectionProps) {
	const { editor, node, onNotice } = props;
	const doc = editor.doc;
	const kind = fuseEditorKind(node);
	const isClassT = kind === 'class-t-power-in';
	const isPv = kind === 'pv-strings';
	const slots = slotsOf(node);
	const pvChoices = isPv ? pvStringChoices(doc, node) : [];
	const max = isPv ? pvChoices.length : (describeNode(node).slotCapacity ?? (kind ? MAX_SLOTS[kind] : SIMPLE_BOX_MAX));
	const candidates = offered(doc, node, kind);
	const isTerminal = kind === 'battery-terminal-fuse' && max === 1;
	const assigned = takenSlotIds(slots);
	const commit = (fuses: FuseSlot[]) => editor.apply((current) => setNodeData(current, node.id, { fuses }));
	const patchSlot = (index: number, patch: Partial<FuseSlot>) => commit(slots.map((slot, position) => (position === index ? { ...slot, ...patch } : slot)));
	const rows = slotRows(node, doc.wires) ?? slots.map((_, index) => ({ index, position: undefined, label: undefined }));
	const rowFor = (index: number) => rows.find((row) => row.index === index);
	const suggestions = slotSuggestions(doc, node, slots, candidates, kind, pvChoices);


	// Wired loads get a slot, sized, as soon as this editor sees them. Only when the count changes, so removing a slot sticks.
	const autoFilledForRef = React.useRef<string | null>(null);
	const autoFillKey = `${node.id}:${kind}:${candidates.length}`;
	React.useEffect(() => {
		if (autoFilledForRef.current === autoFillKey) return;
		autoFilledForRef.current = autoFillKey;
		if (!kind || isClassT || isPv || node.data['locked']) return;
		const taken = takenSlotIds(slots);
		const unassigned = candidates.filter((candidate) => !isTaken(candidate, taken)).slice(0, Math.max(0, max - slots.length));
		if (unassigned.length === 0) return;
		const added = unassigned.map((candidate) => slotFor(candidate, slotRatingFor(doc, node.id, candidate)));
		editor.apply((current) => setNodeData(current, node.id, { fuses: [...slots, ...added] }));
	});

	const slotName = (index: number): string => rowFor(index)?.label ?? slots[index]?.label ?? `Slot ${index + 1}`;

	const recalculate = (index: number) => {
		const slot = slots[index] as FuseSlot;
		const next = suggestions.get(index);
		if (!next?.amp) {
			onNotice('No change: nothing to size this slot from.');
			return;
		}
		commit(slots.map((item, position) => (position === index ? { ...next } : item)));
		onNotice(String(next.amp) === String(slot.amp) ? 'No change: slot is already correctly sized.' : `${slotName(index)} recalculated: ${next.amp}`);
	};
	const recalculateAll = () => {
		if (isPv) {
			commit(slots.map((slot) => pvChoices.find((item) => item.position === slot.position) ?? slot));
			return;
		}
		if (isClassT) {
			commit(classTSlots(doc, node.id) as FuseSlot[]);
			return;
		}
		commit(
			slots.map((slot) => {
				const candidate = candidates.find((item) => item.nodeId === slot.connectedNodeId);
				if (!candidate) return slot;
				const rating = slotRatingFor(doc, node.id, candidate);
				return { ...slot, amp: rating.rating, ...(rating.calculationInfo ? { calculationInfo: rating.calculationInfo } : {}) };
			})
		);
	};
	const add = () => {
		if (isPv) {
			const free = pvChoices.find((item) => !slots.some((slot) => slot.position === item.position));
			commit([...slots, free ?? { label: '', amp: '' }].sort((a, b) => (a.position ?? Infinity) - (b.position ?? Infinity)));
			return;
		}
		if (isClassT) {
			const free = candidates.find((candidate) => !assigned.has(candidate.nodeId));
			const rating = classTSlotRating(doc, node.id);
			commit([...slots, free ? slotFor(free, rating) : { label: '', amp: rating?.rating ?? '', ...(rating?.calculationInfo ? { calculationInfo: rating.calculationInfo } : {}) }]);
			return;
		}
		const free = candidates.find((candidate) => !isTaken(candidate, assigned));
		commit([...slots, free ? slotFor(free, slotRatingFor(doc, node.id, free)) : { label: '', amp: kind ? '' : '15A' }]);
	};
	const assign = (index: number, value: string) => {
		const slot = slots[index] as FuseSlot;
		if (value === MANUAL) {
			const { connectedNodeId: _connected, groupedNodeIds: _grouped, groupType: _type, calculationInfo: _info, ...rest } = slot;
			commit(slots.map((item, position) => (position === index ? rest : item)));
			return;
		}
		const candidate = candidates.find((item) => item.nodeId === value);
		if (!candidate) return;
		const rating = isClassT ? (classTSlotRating(doc, node.id) ?? { rating: '' }) : slotRatingFor(doc, node.id, candidate);
		patchSlot(index, {
			connectedNodeId: value,
			label: candidate.label,
			...(candidate.groupedNodes ? { groupedNodeIds: candidate.groupedNodes.map((grouped) => grouped.nodeId) } : {}),
			...(candidate.groupType ? { groupType: candidate.groupType } : {}),
			...(slot.amp ? {} : { amp: rating.rating, ...(rating.calculationInfo ? { calculationInfo: rating.calculationInfo } : {}) })
		});
	};
	const choosePvString = (index: number, value: string) => {
		const slot = slots[index] as FuseSlot;
		const choice = pvChoices.find((item) => String(item.position) === value);
		if (choice) patchSlot(index, slot.amp ? { ...choice, amp: slot.amp, ...(slot.calculationInfo ? { calculationInfo: slot.calculationInfo } : {}) } : choice);
	};
	const pvChoiceName = (choice: FuseSlot): string => {
		const panel = choice.connectedNodeId ? doc.nodes.find((item) => item.id === choice.connectedNodeId) : undefined;
		return panel ? `${choice.label}: ${panel.label || panel.componentId}` : `${choice.label}: nothing wired`;
	};
	const chooseStyle = (index: number, options: FuseStyleOption[], id: string) => {
		const option = options.find((item) => item.style.id === id);
		if (option && !option.unavailable) patchSlot(index, fuseStylePatch(doc, node, index, option));
	};

	return (
		<div className="space-y-2">
			<SectionLabel>Fuses</SectionLabel>
			{kind ? <p className="text-muted-foreground text-xs">{HELP[kind](max)}</p> : null}
			{slots.length === 0 && candidates.length === 0 && kind ? <p className="text-muted-foreground text-xs">{isClassT ? 'Wire a battery to a top DC+ port and a Class-T fuse is added and sized for you, or add one below and set the rating yourself.' : 'Connect components to see them here.'}</p> : null}
			{rows.map(({ index, label }) => {
				const slot = slots[index] as FuseSlot;
				const isConnected = !!slot.connectedNodeId && candidates.some((candidate) => candidate.nodeId === slot.connectedNodeId);
				const options = fuseStyleOptions(doc, node, index);
				const chosen = options.find((option) => option.moveTo === undefined && !option.unavailable && option.style.id === slot.style)?.style.id ?? options[0]?.style.id;
				return (
					<div key={`${index}-${slot.connectedNodeId ?? ''}`} className="border-border space-y-1 rounded-md border p-2">
						<div className="flex items-center justify-between">
							<span className="text-xs font-medium">{label ?? (slot.position ? `Position ${slot.position}` : `Fuse slot ${index + 1}`)}</span>
							<button type="button" aria-label={label ? `Remove ${label}` : `Remove fuse slot ${index + 1}`} className="text-muted-foreground hover:text-destructive text-xs" onClick={() => commit(slots.filter((_, position) => position !== index))}>
								Remove
							</button>
						</div>
						{isPv ? (
							<select aria-label={`String for slot ${index + 1}`} className={inputClass} value={slot.position === undefined ? '' : String(slot.position)} onChange={(event) => choosePvString(index, event.target.value)}>
								{slot.position === undefined ? <option value="">Select string…</option> : null}
								{pvChoices.map((choice) => {
									const isUsed = slots.some((other, position) => position !== index && other.position === choice.position);
									return (
										<option key={choice.position} value={String(choice.position)} disabled={isUsed}>
											{pvChoiceName(choice)}
											{isUsed ? ' (assigned)' : ''}
										</option>
									);
								})}
							</select>
						) : null}
						{kind && !isTerminal && !isPv ? (
							<select aria-label={`What slot ${index + 1} protects`} className={inputClass} value={isConnected ? slot.connectedNodeId : MANUAL} onChange={(event) => assign(index, event.target.value)}>
								{candidates.map((candidate) => {
									const isUsed = isTaken(candidate, assigned) && slot.connectedNodeId !== candidate.nodeId;
									return (
										<option key={candidate.nodeId} value={candidate.nodeId} disabled={isUsed}>
											{candidate.label}
											{isUsed ? ' (assigned)' : ''}
										</option>
									);
								})}
								<option value={MANUAL}>Enter manually…</option>
							</select>
						) : null}
						{isTerminal && slot.connectedNodeId && slot.label ? <p className="text-xs">Protecting: <strong>{slot.label}</strong></p> : null}
						{!isConnected && !isTerminal && !isPv ? <CommitInput aria-label={`Slot ${index + 1} name`} placeholder="Component name" value={slot.label ?? ''} onCommit={(name) => patchSlot(index, { label: name })} /> : null}
						{isClassT || slot.connectedNodeId ? <SlotRatingStatus info={slot.calculationInfo} selected={slot.amp} suggested={suggestions.get(index)?.amp} onRecalculate={() => recalculate(index)} /> : null}
						<div className="flex items-center gap-2">
							<CommitInput
								aria-label={`Slot ${index + 1} rating`}
								className={`${inputClass} w-24 shrink-0`}
								placeholder="e.g. 60A"
								value={String(slot.amp ?? '')}
								onCommit={(amp) => patchSlot(index, { amp, calculationInfo: { ...(slot.calculationInfo ?? MANUAL_FUSE_RATING), wasAutoSized: false, userOverride: true } })}
							/>
							{options.length === 1 ? (
								<span className="text-muted-foreground min-w-0 flex-1 truncate text-xs" title={options[0]?.style.name}>
									{options[0]?.style.name}
								</span>
							) : null}
							{options.length > 1 ? (
								<select aria-label={`Fuse type for ${slotName(index)}`} className={`${inputClass} min-w-0 flex-1`} value={chosen} onChange={(event) => chooseStyle(index, options, event.target.value)}>
									{options.map((option) => (
										<option key={option.style.id} value={option.style.id} disabled={!!option.unavailable}>
											{option.style.name}
											{option.moveTo !== undefined ? ` · moves to ${wayName(node, option.moveTo)}` : ''}
											{option.unavailable ? ` · ${option.unavailable}` : ''}
										</option>
									))}
								</select>
							) : null}
						</div>
					</div>
				);
			})}
			{slots.some((slot) => slot.calculationInfo?.['wasAutoSized']) ? <p className="text-muted-foreground text-xs">Estimate only: verify on site and consult a qualified electrician before installation.</p> : null}
			<div className="flex flex-wrap gap-2">
				<Button disabled={slots.length >= max} onClick={add}>
					{isClassT ? 'Add Class-T fuse' : 'Add fuse'} ({slots.length}/{max})
				</Button>
				{kind && (slots.length > 0 || isClassT) ? (
					<Button title="Recalculate every slot from the connected devices" onClick={recalculateAll}>
						Recalculate all
					</Button>
				) : null}
			</div>
		</div>
	);
}
