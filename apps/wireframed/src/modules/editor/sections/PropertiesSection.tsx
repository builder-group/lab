import { SavedCombobox } from '@/components/SavedCombobox';
import { Button, CommitInput, inputClass } from '@/components/ui';
import { componentTables, type ModelProperty } from '@/modules/catalog';
import { isBondProperty, newProperty, propertyBase, RCD_TYPES, sameUnitAs, setNeutralEarthBond, TRIP_CURVES, updateNode, updateProperty, type DiagramNode } from '@/modules/diagram';
import { isSwitchTypeProperty, switchTypeOptions, withSwitchType } from '@/modules/diagram/switch-topology';
import { describeNode, MANUAL_FUSE_RATING } from '@/modules/engine';
import { BUILT_IN_CHEMISTRIES, joinUnit, SAVED_CHEMISTRIES, SAVED_LABELS, SAVED_UNITS, splitUnit, UNIT_GROUPS, useSavedValues } from '@/modules/settings/savedValues';
import type { NodeSectionProps } from '../InspectorPanel';
import { SectionLabel, ToggleRow } from './shared';

const POLES = ['1P', '2P', '3P', '4P', 'Single', 'Double'];

const catalog = componentTables.properties as { id: string; label: string; unit?: string; boolean?: boolean }[];
const definitionOf = (name: string) => catalog.find((property) => property.label.toLowerCase() === name.trim().toLowerCase());

function panelEstimates(node: DiagramNode): Record<string, string> {
	if (!node.componentId.includes('panel') && !node.componentId.includes('solar')) return {};
	const value = (id: string): number | null => {
		const found = node.modelProperties?.find((property) => propertyBase(property.id) === id);
		const parsed = found ? Number.parseFloat(found.value) : Number.NaN;
		return parsed > 0 ? parsed : null;
	};
	const power = value('rated-power');
	const band = (watts: number) => (watts <= 200 ? { vmp: 18.5, voc: 22.5 } : watts <= 330 ? { vmp: 31, voc: 38 } : watts <= 500 ? { vmp: 34, voc: 41 } : { vmp: 42, voc: 50 });
	const knownVoc = value('voc');
	const knownVmp = value('vmp');
	const knownImp = value('imp');
	const voc = knownVoc ?? (knownVmp ? knownVmp / 0.82 : power ? band(power).voc : null);
	const vmp = knownVmp ?? (knownVoc ? knownVoc * 0.82 : power ? band(power).vmp : null);
	const imp = knownImp ?? (power && vmp ? power / vmp : null);
	const estimates: Record<string, string> = {};
	if (!knownVoc && voc) estimates['voc'] = `~${voc.toFixed(1)} V`;
	if (!knownVmp && vmp) estimates['vmp'] = `~${vmp.toFixed(1)} V`;
	if (imp) {
		estimates['imp'] = `~${imp.toFixed(1)} A`;
		estimates['isc'] = `~${(imp * 1.06).toFixed(1)} A`;
	}
	return estimates;
}

function ChemistryInput(props: { property: ModelProperty; onValue: (value: string) => void }) {
	const { property, onValue } = props;
	const saved = useSavedValues(SAVED_CHEMISTRIES);
	return (
		<SavedCombobox
			value={property.value}
			label={property.name || 'Chemistry'}
			placeholder="Select chemistry…"
			searchPlaceholder="Search chemistries…"
			groups={[
				{ heading: 'Built-in', items: BUILT_IN_CHEMISTRIES },
				{ heading: 'Your chemistries', items: saved.values, removable: true }
			]}
			onPick={onValue}
			onSave={saved.add}
			onForget={saved.forget}
			addLabel={(text) => `Save “${text}” as custom chemistry`}
			forgetLabel={() => 'Delete custom chemistry'}
		/>
	);
}

/** A value with its unit picked apart. */
function UnitValueInput(props: { property: ModelProperty; placeholder?: string | undefined; suggested: string | undefined; onExactValue: (value: string) => void }) {
	const { property, placeholder, suggested, onExactValue } = props;
	const saved = useSavedValues(SAVED_UNITS);
	const { magnitude, unit } = splitUnit(String(property.value ?? ''), saved.values);
	const shown = unit || suggested || '';
	return (
		<div className="grid grid-cols-[1fr_4.5rem] gap-1">
			<CommitInput aria-label={property.name || 'Value'} value={magnitude} placeholder={placeholder ?? ''} onCommit={(typed) => onExactValue(joinUnit(typed, shown))} />
			<SavedCombobox
				value={shown}
				label={`Unit for ${property.name || 'this property'}`}
				placeholder="Unit"
				searchPlaceholder="Search symbols…"
				clearLabel="No symbol"
				groups={[{ heading: 'Your symbols', items: saved.values, removable: true }, ...UNIT_GROUPS.map((group) => ({ heading: group.group, items: group.symbols }))]}
				onPick={(next) => onExactValue(joinUnit(magnitude, next))}
				onSave={saved.add}
				onForget={saved.forget}
				addLabel={(text) => `Save “${text}” as custom symbol`}
				forgetLabel={() => 'Delete custom symbol'}
			/>
		</div>
	);
}

function PropertyInput(props: { property: ModelProperty; placeholder?: string | undefined; choices?: string[]; isAdded?: boolean; onValue: (value: string) => void; onExactValue?: (value: string) => void }) {
	const { property, placeholder, choices, isAdded, onValue, onExactValue } = props;
	const base = propertyBase(property.id);
	const name = property.name.trim().toLowerCase();
	const definition = definitionOf(property.name);
	if (!choices?.length && (base === 'chemistry' || name === 'chemistry')) return <ChemistryInput property={property} onValue={onValue} />;
	const options = choices?.length ? choices : (base === 'poles' || name === 'poles') && !/^(SP|DP)(ST|DT)$/i.test(property.value) ? POLES : base === 'trip-curve' || name === 'trip curve' ? TRIP_CURVES : base === 'rcd-type' ? RCD_TYPES : null;
	if (options) {
		const all = property.value && !options.includes(property.value) ? [property.value, ...options] : options;
		return (
			<select aria-label={property.name} className={inputClass} value={property.value} onChange={(event) => onValue(event.target.value)}>
				<option value="">Choose…</option>
				{all.map((option) => (
					<option key={option}>{option}</option>
				))}
			</select>
		);
	}
	const isYesNo = property.value.trim() === '' || /^(yes|no)$/i.test(property.value.trim());
	if (definition?.boolean && isYesNo) {
		return (
			<select aria-label={property.name} className={inputClass} value={/^yes$/i.test(property.value.trim()) ? 'Yes' : /^no$/i.test(property.value.trim()) ? 'No' : ''} onChange={(event) => onValue(event.target.value)}>
				<option value="">Choose…</option>
				<option>Yes</option>
				<option>No</option>
			</select>
		);
	}
	if (onExactValue && (definition?.unit || isAdded || splitUnit(String(property.value ?? '')).unit)) {
		return <UnitValueInput property={property} placeholder={placeholder} suggested={definition?.unit} onExactValue={onExactValue} />;
	}
	return <CommitInput aria-label={property.name || 'Value'} value={String(property.value ?? '')} placeholder={placeholder ?? (definition?.unit ? `In ${definition.unit}` : '')} onCommit={onValue} />;
}

function LabelInput(props: { value: string; onName: (name: string) => void }) {
	const { value, onName } = props;
	const saved = useSavedValues(SAVED_LABELS);
	return (
		<SavedCombobox
			value={value}
			label="Property name"
			placeholder="Property name"
			searchPlaceholder="Search or type a custom label…"
			groups={[
				{ heading: 'Your custom labels', items: saved.values, removable: true },
				{ heading: 'Standard labels', items: catalog.map((property) => property.label) }
			]}
			onPick={onName}
			onSave={saved.add}
			onForget={saved.forget}
			addLabel={(text) => `Save “${text}” as custom label`}
			forgetLabel={() => 'Delete custom label'}
		/>
	);
}

export function PropertiesEditor(props: NodeSectionProps) {
	const { editor, node, library } = props;
	const properties = (node.modelProperties ?? []).filter((property) => !isBondProperty(property));
	const defaults = properties.filter((property) => property.isDefault !== false);
	const added = properties.filter((property) => property.isDefault === false);
	const estimates = panelEstimates(node);
	const description = describeNode(node);
	const typeChoices = switchTypeOptions(node);
	const setValue = (property: ModelProperty, value: string, isExact = false) => {
		const switched = typeChoices.length > 0 && isSwitchTypeProperty(property) ? withSwitchType(node, value, library) : null;
		if (switched) {
			editor.apply((doc) => updateNode(doc, node.id, switched));
			return;
		}
		const patch = updateProperty(node, property.id, { value: isExact ? value : sameUnitAs(property.value, value) });
		const isRating = propertyBase(property.id) === 'rated-current';
		const withRating = isRating && value.trim() ? { ...patch, modelProperties: patch.modelProperties?.map((candidate) => (candidate.id === property.id ? { ...candidate, calculationInfo: MANUAL_FUSE_RATING } : candidate)) } : patch;
		editor.apply((doc) => updateNode(doc, node.id, withRating as Partial<DiagramNode>));
	};
	const setName = (property: ModelProperty, name: string) =>
		editor.apply((doc) => updateNode(doc, node.id, { modelProperties: node.modelProperties?.map((candidate) => (candidate.id === property.id ? { ...candidate, name } : candidate)) }));
	const remove = (property: ModelProperty) =>
		editor.apply((doc) => updateNode(doc, node.id, { modelProperties: node.modelProperties?.filter((candidate) => candidate.id !== property.id) }));
	const bondProperty = node.modelProperties?.find(isBondProperty);
	const makerSays = description.bondsNeutralInternally === true;
	const bonds = bondProperty ? !/^\s*no\b/i.test(bondProperty.value) : makerSays;
	return (
		<div className="space-y-2">
			{defaults.length > 0 ? <SectionLabel>Properties</SectionLabel> : null}
			{defaults.map((property) => (
				<label key={property.id} className="block">
					<span className="text-muted-foreground mb-1 block text-xs font-medium">{property.name}</span>
					<PropertyInput property={property} placeholder={estimates[propertyBase(property.id)]} {...(isSwitchTypeProperty(property) ? { choices: typeChoices } : {})} onValue={(value) => setValue(property, value)} onExactValue={(value) => setValue(property, value, true)} />
					{!property.value && estimates[propertyBase(property.id)] ? <span className="text-muted-foreground mt-0.5 block text-xs">Estimated from rated power. The value on your panel's datasheet is more accurate.</span> : null}
				</label>
			))}
			{description.isInverter ? (
				<ToggleRow
					label="Bonds neutral to earth"
					checked={bonds}
					hint={`${bondProperty ? (makerSays ? 'Set by you. The maker says it does.' : 'Set by you. The maker says it does not.') : "From the maker's documentation."} ${bonds ? 'Add no second neutral-earth bond.' : 'Its output neutral floats: the installation needs a neutral-earth bond for an RCD to trip.'}`}
					onChange={(checked) => editor.apply((doc) => updateNode(doc, node.id, { modelProperties: setNeutralEarthBond(node, checked, makerSays) }))}
				/>
			) : null}
			{added.map((property) => (
				<div key={property.id} className="grid grid-cols-[1fr_1fr_auto] items-center gap-1">
					<LabelInput value={property.name} onName={(name) => setName(property, name)} />
					<PropertyInput property={property} isAdded onValue={(value) => setValue(property, value)} onExactValue={(value) => setValue(property, value, true)} />
					<button type="button" title="Remove property" aria-label={`Remove ${property.name || 'property'}`} className="text-muted-foreground hover:text-destructive text-xs" onClick={() => remove(property)}>
						Remove
					</button>
				</div>
			))}
			<Button onClick={() => editor.apply((doc) => updateNode(doc, node.id, { modelProperties: [...(node.modelProperties ?? []), newProperty()] }))}>Add property</Button>
		</div>
	);
}

export function DisplayedProperties(props: NodeSectionProps) {
	const { editor, node } = props;
	const properties = (node.modelProperties ?? []).filter((property) => !isBondProperty(property));
	if (properties.length === 0) return null;
	return (
		<div>
			<SectionLabel>Shows on the canvas</SectionLabel>
			<ul className="border-border divide-border divide-y rounded-md border text-xs">
				{properties.map((property) => (
					<li key={property.id}>
						<label className="flex items-center gap-2 px-2 py-1.5">
							<input
								type="checkbox"
								aria-label={`Show ${property.name || 'this property'} on the canvas`}
								checked={property.visible}
								onChange={() =>
									editor.apply((doc) => updateNode(doc, node.id, { modelProperties: node.modelProperties?.map((candidate) => (candidate.id === property.id ? { ...candidate, visible: !candidate.visible } : candidate)) }))
								}
							/>
							<span className="min-w-0 flex-1 truncate">{property.name || 'Untitled property'}</span>
							<span className="text-muted-foreground shrink-0 font-mono">{property.value}</span>
						</label>
					</li>
				))}
			</ul>
			<p className="text-muted-foreground mt-1 text-xs">Ticked properties are printed under the component on the drawing.</p>
		</div>
	);
}
