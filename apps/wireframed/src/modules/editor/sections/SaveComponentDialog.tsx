import React from 'react';
import { Button, Field, inputClass } from '@/components/ui';
import { componentTables } from '@/modules/catalog';
import { deleteCustomPart, listCustomParts, saveCustomPart, toSavedPart, type DiagramNode } from '@/modules/diagram';
import { DialogFrame } from './shared';

const MAX_NAME = 60;
const plural = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`;
export const normaliseName = (name: string): string => name.trim().replace(/\s+/g, ' ').slice(0, MAX_NAME);

/** Saves any part to the top of the palette, for every diagram. Later edits to the copy don't change it. */
export function SaveComponentDialog(props: { node: DiagramNode; onSaved: () => void; onNotice: (message: string) => void; onClose: () => void }) {
	const { node, onSaved, onNotice, onClose } = props;
	const [name, setName] = React.useState(node.label || 'Custom component');
	const [existing, setExisting] = React.useState<{ id: string; label: string }[]>([]);
	React.useEffect(() => {
		listCustomParts()
			.then(setExisting)
			.catch(() => setExisting([]));
	}, []);
	const clean = normaliseName(name);
	const clash = existing.find((part) => part.label.toLowerCase() === clean.toLowerCase());
	const archetype = node.data['classifiedArchetype'] as string | undefined;
	const archetypeLabel = archetype ? (componentTables.archetypeLabels as Record<string, string>)[archetype] : undefined;
	const counted = `${plural(node.modelProperties?.length ?? 0, 'property', 'properties')} and ${plural(node.ports.length, 'port', 'ports')}`;
	return (
		<DialogFrame title="Save to my components" description="It appears at the top of the palette in every diagram you open. Placing it drops a copy, so later edits to that copy don't change the saved one." onClose={onClose} width="max-w-md">
			<div className="space-y-3">
				<Field label="Name">
					<input aria-label="Name" className={inputClass} maxLength={MAX_NAME} placeholder="e.g. Diesel heater 12V" value={name} onChange={(event) => setName(event.target.value)} />
				</Field>
				<p className="text-muted-foreground text-xs">{archetypeLabel ? `Saves a ${archetypeLabel} with ${counted}.` : `Saves ${counted}.`}</p>
				{clash ? <p className="text-warning text-xs">You already have a component called "{clean}". Saving replaces it. Diagrams that already use it are unaffected.</p> : null}
				<div className="flex justify-end gap-2">
					<Button onClick={onClose}>Cancel</Button>
					<Button
						variant="primary"
						disabled={!clean}
						onClick={() => {
							const part = toSavedPart(node, clean);
							Promise.resolve(clash ? deleteCustomPart(clash.id) : undefined)
								.then(() => saveCustomPart(part))
								.then(() => {
									onSaved();
									onNotice(`Saved ${clean} to My parts.`);
									onClose();
								})
								.catch((cause: Error) => onNotice(cause.message));
						}}
					>
						{clash ? 'Replace' : 'Save component'}
					</Button>
				</div>
			</div>
		</DialogFrame>
	);
}
