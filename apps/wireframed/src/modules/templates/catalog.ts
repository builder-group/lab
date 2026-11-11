import type { StandardId } from '@/modules/electrical';
import type { SystemSpec } from '@/modules/generator/plan';
import data from './templates-data.json';

// Starter templates, each built from its spec with the generator.

export type Complexity = 'Ultra-Basic' | 'Basic' | 'Intermediate' | 'Advanced' | 'Ultra-Advanced';
export type ChargingSource = 'solar' | 'alternator' | 'shore';

export interface TemplateSpecs {
	architecture: string;
	systemVoltage: string;
	batteryCapacity: string;
	inverterSize?: string;
	solarSize?: string;
	alternatorCharging?: string;
	shoreCharger?: string;
	primaryBrand?: string;
}

export interface TemplateVariant {
	brand: string;
	brandDisplayName: string;
	specs?: Partial<TemplateSpecs>;
}

export interface StarterTemplate {
	id: string;
	name: string;
	shortDescription: string;
	description: string;
	typicalUse: string;
	complexity: Complexity;
	version: string;
	specs: TemplateSpecs;
	chargingSources: ChargingSource[];
	highlights: { label: string; value: string }[];
	variants: TemplateVariant[];
}

export const TEMPLATES = data.templates as unknown as StarterTemplate[];
export const WIZARD_COPY = data.copy as Record<string, string>;
export const COMPLEXITIES: Complexity[] = ['Ultra-Basic', 'Basic', 'Intermediate', 'Advanced', 'Ultra-Advanced'];

export const COMPLEXITY_LABELS: Record<Complexity, string> = {
	'Ultra-Basic': 'Ultra Basic',
	Basic: 'Basic',
	Intermediate: 'Intermediate',
	Advanced: 'Advanced',
	'Ultra-Advanced': 'Ultra Advanced'
};

export const SOURCE_LABELS: Record<ChargingSource, string> = { solar: 'Solar', alternator: 'Alternator', shore: 'Shore' };

export interface TemplateFilters {
	complexity: Complexity | null;
	architecture: string | null;
	chargingSources: ChargingSource[];
	voltage: string | null;
}

export const NO_FILTERS: TemplateFilters = { complexity: null, architecture: null, chargingSources: [], voltage: null };

/** Each filter narrows the list. Every ticked charging source has to be one the template uses. */
export function filterTemplates(templates: StarterTemplate[], filters: TemplateFilters, search = ''): StarterTemplate[] {
	const query = search.trim().toLowerCase();
	return templates
		.filter((template) => {
			if (filters.complexity && template.complexity !== filters.complexity) return false;
			if (filters.architecture && template.specs.architecture !== filters.architecture) return false;
			if (filters.voltage && template.specs.systemVoltage !== filters.voltage) return false;
			if (filters.chargingSources.some((source) => !template.chargingSources.includes(source))) return false;
			if (query && !`${template.name} ${template.description} ${template.typicalUse}`.toLowerCase().includes(query)) return false;
			return true;
		})
		.sort((a, b) => COMPLEXITIES.indexOf(a.complexity) - COMPLEXITIES.indexOf(b.complexity));
}

export const variantOf = (template: StarterTemplate, brand: string | null): TemplateVariant | null =>
	template.variants.find((variant) => variant.brand === brand) ?? null;

export const specsFor = (template: StarterTemplate, brand: string | null): TemplateSpecs => ({
	...template.specs,
	...variantOf(template, brand)?.specs
});

const leadingNumber = (text: string | undefined): number | undefined => {
	const parsed = Number.parseFloat(text ?? '');
	return Number.isFinite(parsed) ? parsed : undefined;
};

// A template's spec doesn't name its loads, and the generator needs a set to wire up. A starting
// set that grows with the system: the descriptions speak of lights and USB at the small end.
const LOADS_BY_COMPLEXITY: Record<Complexity, SystemSpec['loads']> = {
	'Ultra-Basic': 'light',
	Basic: 'light',
	Intermediate: 'typical',
	Advanced: 'typical',
	'Ultra-Advanced': 'heavy'
};

/** The generator's input for a template in the picked brand, read from the template's own spec. */
export function systemSpecFor(template: StarterTemplate, brand: string | null, standard: StandardId = 'iec'): SystemSpec {
	const specs = specsFor(template, brand);
	const inverterW = leadingNumber(specs.inverterSize);
	const solarW = leadingNumber(specs.solarSize);
	return {
		systemVoltage: leadingNumber(specs.systemVoltage) as SystemSpec['systemVoltage'],
		chemistry: /agm/i.test(specs.batteryCapacity) ? 'agm' : 'lithium',
		capacityAh: leadingNumber(specs.batteryCapacity) ?? 100,
		...(inverterW ? { inverterW } : {}),
		...(solarW ? { solarW } : {}),
		alternator: template.chargingSources.includes('alternator'),
		shore: template.chargingSources.includes('shore'),
		loads: LOADS_BY_COMPLEXITY[template.complexity],
		brand: brand ?? template.variants[0]?.brand ?? 'generic',
		standard
	};
}
