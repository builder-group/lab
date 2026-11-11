import React from 'react';
import { Button, inputClass } from '@/components/ui';
import { componentTables, type CatalogPort } from '@/modules/catalog';
import { newProperty, setNodePorts, updateNode, type DiagramDoc, type DiagramNode } from '@/modules/diagram';
import { firstUseHint } from '../hints';
import type { NodeSectionProps } from '../InspectorPanel';
import { DialogFrame, SectionLabel, ToggleRow } from './shared';

const CUSTOM_IDS = new Set(['custom-dc', 'custom-ac', 'custom-component']);
const ESSENTIAL_COUNT = 3;
/** Lets the dialog close first. */
const HINT_DELAY_MS = 350;
const labels = componentTables.archetypeLabels as Record<string, string>;
const suggested = componentTables.suggestedProperties as Record<string, string[]>;
const archetypePorts = componentTables.archetypePorts as Record<string, { side: CatalogPort['side']; type: string; role?: string }[]>;

export const isCustomComponent = (node: DiagramNode): boolean => node.type === 'custom' || CUSTOM_IDS.has(node.componentId);

/** What choosing a type does to a part: its properties, label and, when it has no wires, its ports. */
export function classifyNode(doc: DiagramDoc, node: DiagramNode, archetype: string, chosen: string[], label: string): DiagramDoc {
	const existing = new Set((node.modelProperties ?? []).map((property) => property.name.toLowerCase()));
	const added = chosen.filter((name) => !existing.has(name.toLowerCase())).map((name) => newProperty(name));
	const named = node.label && node.label !== 'Custom component' && !CUSTOM_IDS.has(node.label) ? node.label : label;
	const classified = updateNode(doc, node.id, {
		label: named,
		modelProperties: [...(node.modelProperties ?? []), ...added],
		data: { ...node.data, classifiedArchetype: archetype }
	});
	const isWired = doc.wires.some((wire) => wire.sourceNodeId === node.id || wire.targetNodeId === node.id);
	const layout = archetypePorts[archetype];
	if (isWired || !layout) return classified;
	const onSide = (side: CatalogPort['side']) => layout.filter((port) => port.side === side);
	const ports = layout.map((port): CatalogPort => {
		const side = onSide(port.side);
		return { id: crypto.randomUUID(), type: port.type, side: port.side, offset: (side.indexOf(port) + 1) / (side.length + 1), ...(port.role ? { role: port.role } : {}) };
	});
	return setNodePorts(classified, node.id, ports);
}

export function ClassifyDialog(props: { node: DiagramNode; onConfirm: (archetype: string, properties: string[], label: string) => void; onClose: () => void }) {
	const { node, onConfirm, onClose } = props;
	const current = node.data['classifiedArchetype'] as string | undefined;
	const [query, setQuery] = React.useState('');
	const [picked, setPicked] = React.useState<{ archetype: string; label: string } | null>(() => (current ? { archetype: current, label: labels[current] ?? current } : null));
	const [chosen, setChosen] = React.useState<Set<string>>(new Set());
	const existing = new Set((node.modelProperties ?? []).map((property) => property.name.toLowerCase()));
	const available = picked ? (suggested[picked.archetype] ?? []).filter((name) => !existing.has(name.toLowerCase())) : [];
	React.useEffect(() => setChosen(new Set(available.slice(0, ESSENTIAL_COUNT))), [picked?.archetype]); // eslint-disable-line react-hooks/exhaustive-deps
	const terms = query.toLowerCase().trim();
	const groups = componentTables.classifierGroups
		.map((group) => ({ ...group, items: group.items.filter((item) => !terms || `${item.label} ${item.description ?? ''} ${item.archetype}`.toLowerCase().includes(terms)) }))
		.filter((group) => group.items.length > 0);
	return (
		<DialogFrame
			title={picked ? `Set up: ${picked.label}` : 'Set up custom component'}
			description={picked ? 'Choose which properties this component should have.' : 'Pick what kind of component this is so wire sizing, validation and properties know how to treat it.'}
			onClose={onClose}
		>
			{picked ? (
				<div className="space-y-2">
					{available.length === 0 ? <p className="text-muted-foreground text-sm">No suggested properties for this type. You can still add your own from the inspector.</p> : null}
					{available.map((name) => (
						<ToggleRow
							key={name}
							label={name}
							checked={chosen.has(name)}
							onChange={(checked) =>
								setChosen((before) => {
									const next = new Set(before);
									if (checked) next.add(name);
									else next.delete(name);
									return next;
								})
							}
						/>
					))}
					<div className="flex justify-between gap-2 pt-2">
						<Button onClick={() => setPicked(null)}>Change type</Button>
						<Button variant="primary" onClick={() => onConfirm(picked.archetype, [...chosen], picked.label)}>
							Use this type
						</Button>
					</div>
				</div>
			) : (
				<div className="space-y-2">
					<input aria-label="Search component types" type="search" className={inputClass} placeholder="Search component types (battery, mppt, ac load…)" value={query} onChange={(event) => setQuery(event.target.value)} />
					<div className="max-h-80 space-y-3 overflow-y-auto">
						{groups.map((group) => (
							<div key={group.label}>
								<SectionLabel>{group.label}</SectionLabel>
								<ul>
									{group.items.map((item) => (
										<li key={item.archetype}>
											<button type="button" className="hover:bg-muted w-full rounded p-1.5 text-left text-sm" onClick={() => setPicked({ archetype: item.archetype, label: item.label })}>
												<span className="block font-medium">{item.label}</span>
												{item.description ? <span className="text-muted-foreground block text-xs">{item.description}</span> : null}
											</button>
										</li>
									))}
								</ul>
							</div>
						))}
						{groups.length === 0 ? <p className="text-muted-foreground text-sm">No types match "{query}". Try a simpler word like "battery", "mppt", "fuse" or "ac load".</p> : null}
					</div>
					<div className="flex justify-end pt-1">
						<Button onClick={onClose}>Skip, leave unclassified</Button>
					</div>
				</div>
			)}
		</DialogFrame>
	);
}

export function ClassifySection(props: NodeSectionProps) {
	const { editor, node, onNotice } = props;
	const [isOpen, setIsOpen] = React.useState(false);
	const archetype = node.data['classifiedArchetype'] as string | undefined;
	const label = archetype ? (labels[archetype] ?? archetype) : null;
	const missing = archetype ? (suggested[archetype] ?? []).filter((name) => !(node.modelProperties ?? []).some((property) => property.name.toLowerCase() === name.toLowerCase())) : [];
	return (
		<div className="space-y-1">
			<SectionLabel>Component type</SectionLabel>
			<Button className="w-full justify-start" onClick={() => setIsOpen(true)}>
				{label ?? 'Choose component type…'}
			</Button>
			<p className="text-muted-foreground text-xs">{label ? `Wire sizing, validation and property suggestions treat this like a real ${label}.` : 'Classify this so wire sizing, validation and property suggestions know what it is.'}</p>
			{missing.length > 0 ? (
				<div>
					<SectionLabel>Suggested properties</SectionLabel>
					<div className="flex flex-wrap gap-1">
						{missing.map((name) => (
							<Button key={name} className="h-7 px-2 text-xs" title={`Add "${name}" to this component`} onClick={() => editor.apply((doc) => updateNode(doc, node.id, { modelProperties: [...(node.modelProperties ?? []), newProperty(name)] }))}>
								+ {name}
							</Button>
						))}
					</div>
				</div>
			) : null}
			{isOpen ? (
				<ClassifyDialog
					node={node}
					onClose={() => setIsOpen(false)}
					onConfirm={(chosenArchetype, properties, chosenLabel) => {
						editor.apply((doc) => classifyNode(doc, node, chosenArchetype, properties, chosenLabel));
						setIsOpen(false);
						const hint = firstUseHint('first-custom-component-classified');
						if (hint) window.setTimeout(() => onNotice(hint, { label: 'Save', run: () => window.dispatchEvent(new CustomEvent('wireframe:save-component', { detail: node.id })) }), HINT_DELAY_MS);
					}}
				/>
			) : null}
		</div>
	);
}
