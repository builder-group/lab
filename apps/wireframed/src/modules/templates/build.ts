import { estimateCost } from '@/modules/costs/estimate';
import type { Money } from '@/modules/catalog';
import type { DiagramDoc } from '@/modules/diagram/types';
import { validateDiagram } from '@/modules/engine';
import { generateSystem, type GeneratorSource } from '@/modules/generator/generate';
import type { DesignPlan } from '@/modules/generator/plan';
import { specsFor, systemSpecFor, type StarterTemplate, type TemplateSpecs } from './catalog';

export const GENERATED_NOTICE =
	"Built from this template's spec by the generator, so it can differ from the description. Check it before you build from it.";

// The generator has no way to draw these, so the closest it can do comes with a plain note.
const ALL_IN_ONE_TEMPLATES = new Set(['the-one-box-wonder-victron']);

/** What was actually generated. Every figure the UI shows about a result comes from here. */
export interface GeneratedFacts {
	batteryAh: number;
	batteryCount: number;
	solarW: number | null;
	inverterW: number | null;
	inverterCharger: boolean;
	dcdcA: number | null;
	mainsChargerA: number | null;
	partCount: number;
	wireCount: number;
	safetyIssues: number;
	cost: Money;
}

export interface BuiltTemplate {
	doc: DiagramDoc;
	name: string;
	facts: GeneratedFacts;
	differences: string[];
	headline: string;
}

function factsOf(doc: DiagramDoc, plan: DesignPlan): GeneratedFacts {
	return {
		batteryAh: Math.round(plan.bank.totalAh),
		batteryCount: plan.bank.count,
		solarW: plan.solar ? plan.solar.array.totalW : null,
		inverterW: plan.inverter ? plan.inverter.continuousW : null,
		inverterCharger: plan.acTopology === 'inverter-charger',
		dcdcA: plan.alternator ? plan.alternator.dcdc.amps : null,
		mainsChargerA: plan.acdc ? plan.acdc.amps : null,
		partCount: doc.nodes.length,
		wireCount: doc.wires.length,
		safetyIssues: validateDiagram(doc).filter((issue) => issue.severity === 'safety').length,
		cost: estimateCost(doc).total
	};
}

const numberIn = (text: string | undefined, pattern: RegExp): number | null => {
	const match = text ? pattern.exec(text) : null;
	return match ? Number.parseFloat(match[1] as string) : null;
};

/** Says where the generated system departs from the template's spec, one plain line each. */
export function templateDifferences(template: StarterTemplate, specs: TemplateSpecs, facts: GeneratedFacts): string[] {
	const lines: string[] = [];
	if (ALL_IN_ONE_TEMPLATES.has(template.id)) {
		lines.push('The spec has the inverter, charger and MPPT in one box. The generator can only draw them as separate parts, so that is what you get here, at the same ratings.');
	}
	const ah = numberIn(specs.batteryCapacity, /(\d+(?:\.\d+)?)\s*Ah/i);
	if (ah !== null && ah !== facts.batteryAh) lines.push(`Battery: the spec says ${ah} Ah. This has ${facts.batteryAh} Ah.`);

	const inverter = numberIn(specs.inverterSize, /(\d+(?:\.\d+)?)\s*W/i);
	if (inverter !== null && inverter !== facts.inverterW) lines.push(`Inverter: the spec says ${inverter} W. This has ${facts.inverterW ?? 0} W.`);

	const solar = numberIn(specs.solarSize, /(\d+(?:\.\d+)?)\s*W/i);
	if (solar !== null && solar !== facts.solarW) lines.push(`Solar: the spec says ${solar} W. This has ${facts.solarW ?? 0} W.`);

	if (/vsr/i.test(specs.alternatorCharging ?? '')) {
		lines.push(`Alternator charging: the spec uses a VSR. The generator only draws DC-DC chargers, so this has a ${facts.dcdcA ?? 0} A DC-DC charger instead.`);
	} else {
		const dcdc = numberIn(specs.alternatorCharging, /(\d+(?:\.\d+)?)\s*A/i);
		if (dcdc !== null && dcdc !== facts.dcdcA) lines.push(`Alternator charging: the spec says ${dcdc} A. This has ${facts.dcdcA ?? 0} A.`);
	}

	const mains = numberIn(specs.shoreCharger, /(\d+(?:\.\d+)?)\s*A/i);
	if (mains !== null) {
		if (facts.mainsChargerA === null && facts.inverterCharger) {
			lines.push(`Shore charging: the spec has a separate ${mains} A mains charger. This charges through a combined inverter-charger instead.`);
		} else if (mains !== facts.mainsChargerA) {
			lines.push(`Shore charging: the spec says ${mains} A. This has ${facts.mainsChargerA ?? 0} A.`);
		}
	} else if (/built-in/i.test(specs.shoreCharger ?? '') && !facts.inverterCharger) {
		lines.push('Shore charging: the spec has it built into the inverter. This has a separate mains charger.');
	}
	return lines;
}

export function templateDiagramName(template: StarterTemplate, brand: string | null): string {
	const variant = template.variants.find((candidate) => candidate.brand === brand);
	// Names like "The Easy Rider" have only one version, so it needn't be spelled out.
	return variant && template.variants.length > 1 && variant.brand !== 'generic' ? `${template.name} (${variant.brandDisplayName})` : template.name;
}

/** Builds a template in the picked brand. The notes on the result say how it was made. */
export async function buildTemplate(template: StarterTemplate, brand: string | null, source?: GeneratorSource): Promise<BuiltTemplate> {
	const generated = await generateSystem(systemSpecFor(template, brand), source);
	const facts = factsOf(generated.doc, generated.plan);
	const differences = templateDifferences(template, specsFor(template, brand), facts);
	const notes = [GENERATED_NOTICE, ...differences, ...generated.advisories];
	return {
		doc: { ...generated.doc, notes },
		name: templateDiagramName(template, brand),
		facts,
		differences,
		headline: generated.headline
	};
}
