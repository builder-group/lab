import type { StandardId } from '@/modules/electrical';

export interface SystemSpec {
	systemVoltage: 12 | 24 | 48;
	chemistry: 'lithium' | 'agm';
	capacityAh: number;
	inverterW?: number;
	solarW?: number;
	alternator: boolean;
	shore: boolean;
	loads: 'none' | 'light' | 'typical' | 'heavy';
	brand: string;
	standard: StandardId;
	/** A shunt and display. Left out, the engine decides from the chemistry. */
	monitoring?: boolean;
	/** Left out, the chosen standard's mains voltage. */
	acVoltage?: 230 | 120;
	/** Parts chosen by hand for a role, which the engine uses when they fit. */
	pins?: Partial<Record<PartRole, PinnedPart>>;
	/** What the system is for, which narrows the parts. Left out, every part is on offer. */
	buildType?: BuildType;
	/** Where mains comes from, when it isn't a shore inlet. */
	acSource?: 'generator' | 'grid';
	/** Named loads, wired instead of a `loads` set. */
	dcLoads?: LoadRequest[];
	acLoads?: LoadRequest[];
	/** Chargers of a set size, rather than sized from the bank. */
	dcdcA?: number;
	chargerA?: number;
	/** Whether to leave a spare DC way. Left out, the engine does. */
	dcSpare?: boolean;
}

export type BuildType = 'van' | 'boat' | 'off-grid' | 'hybrid';

export interface LoadRequest {
	componentId: string;
	modelId?: string;
	label?: string;
	watts?: number;
}

export type PartRole = 'bank' | 'inverter' | 'acdc' | 'dcdc' | 'mppt' | 'panel' | 'distributor' | 'feed';

export interface PinnedPart {
	componentId: string;
	modelId: string;
}

/** A part the engine would accept in a role, as design_alternatives lists them. */
export interface PartAlternative extends PinnedPart {
	preferred: boolean;
	chosen: boolean;
	/** Whether it does everything the spec asks. */
	meets: boolean;
	none?: boolean;
}

export type PartAlternatives = Record<PartRole, PartAlternative[]>;

/** The parts the engine may choose from. Precomputed per brand. */
export interface DesignData {
	candidates: unknown;
	parts: unknown;
}

export interface PlanPortRef {
	type: string;
	hint?: string;
	slot?: number;
}

export interface PlanEndpoint {
	node: string;
	port: PlanPortRef;
}

export interface PlanEdge {
	from: PlanEndpoint;
	to: PlanEndpoint;
	net: string;
	optional?: boolean;
	joint?: boolean;
}

export interface PlanInstance {
	id: string;
	role: string;
	componentId: string;
	modelId?: string;
}

export interface PlanLoad {
	instanceId: string;
	componentId: string;
	circuit: 'dc' | 'ac';
	currentA: number;
	watts?: number;
	label?: string;
	/** What a custom load was classified as. */
	archetype?: string;
}

export interface PlanArray {
	componentId: string;
	modelId: string;
	count: number;
	series: number;
	combine: 'none' | 'mc4' | 'combiner-box' | 'busbar';
	stringFuses: boolean;
	totalW: number;
	panelW?: number;
}

export interface PlanAdvisory {
	code: string;
	/** Why a part chosen by hand was passed over. */
	reason?: string;
	role?: string;
	subject?: string;
	values?: { key: string; value: number }[];
}

/** What the engine's design_system returns. Only the fields read here are listed. */
export interface DesignPlan {
	spec: { systemVoltage: number; chemistry: string; acVoltage: number; loadVoltage: number };
	bank: { componentId: string; modelId: string; count: number; series: number; totalAh: number; unitAh?: number };
	distributor?: { strings: number; componentId?: string; modelId?: string; units?: number; ways?: number; feed?: { componentId: string; modelId?: string; units?: number; connections?: number } };
	bars?: { componentId: string; modelId?: string; maxA: number };
	solar?: { array: PlanArray; onInverter?: { inputs: number }; mppt?: { componentId: string; modelId: string; amps: number } };
	inverter?: { componentId: string; modelId: string; continuousW: number; chargerA?: number };
	acTopology: string;
	alternator?: { dcdc: { componentId: string; modelId: string; amps: number }; chargesSolar?: boolean };
	acdc?: { componentId: string; modelId: string; amps: number };
	isolator: { ladder: { maxA: number; modelId?: string }[] };
	loads: PlanLoad[];
	netlist: { instances: PlanInstance[]; edges: PlanEdge[] };
	advisories: PlanAdvisory[];
}

export function describePlan(plan: DesignPlan): string {
	const watts = (value: number): string =>
		value >= 1000 ? `${Number((value / 1000).toFixed(1))} kW` : `${Math.round(value)} W`;
	const parts = [
		`${plan.spec.systemVoltage} V ${plan.spec.chemistry === 'lithium' ? 'lithium' : 'AGM'}`,
		`${Math.round(plan.bank.totalAh)} Ah`
	];
	if (plan.inverter) {
		const kind = plan.acTopology === 'inverter-charger' ? 'inverter-charger' : 'inverter';
		parts.push(`${watts(plan.inverter.continuousW)} ${kind}`);
	}
	if (plan.solar) parts.push(`${watts(plan.solar.array.totalW)} solar`);
	if (plan.alternator) parts.push(`${plan.alternator.dcdc.amps} A DC-DC${plan.alternator.chargesSolar ? ' + MPPT' : ''}`);
	if (plan.acdc) parts.push(`${plan.acdc.amps} A mains charger`);
	return parts.join(', ');
}

const ROLE_LABELS: Record<string, string> = {
	bank: 'battery',
	inverter: 'inverter',
	dcdc: 'DC-DC charger',
	alternator: 'alternator',
	mppt: 'solar charge controller',
	array: 'solar panel',
	acdc: 'mains charger',
	loadsConverter: 'DC-DC converter',
	mainIsolator: 'isolator',
	load: 'load',
	distributor: 'busbar',
	distributorFeed: 'Power In'
};

function describeIgnoredPin(advisory: PlanAdvisory, role: string, value: (key: string) => string): string {
	const has = (key: string): boolean => advisory.values?.some((candidate) => candidate.key === key) ?? false;
	const chosen = `The ${role} you chose`;
	const instead = 'so another was fitted instead';
	switch (advisory.reason) {
		case 'dc-voltage':
			return `${chosen} ${has('pinnedV') ? `is a ${value('pinnedV')} V ${role}` : `works on ${value('pinnedMinV')}–${value('pinnedMaxV')} V`}, and this system runs on ${value('systemV')} V, ${instead}.`;
		case 'alternator-voltage':
			return `${chosen} charges from ${has('pinnedV') ? `a ${value('pinnedV')} V alternator` : `a ${value('pinnedMinV')}–${value('pinnedMaxV')} V alternator`}, and this system's alternator is ${value('alternatorV')} V, ${instead}.`;
		case 'ac-voltage':
			return `${chosen} is a ${value('pinnedAcV')} V ${role}, and this system's mains is ${value('acV')} V, ${instead}.`;
		case 'too-small':
			return `${chosen} takes up to ${value('pinnedW')} W of solar, and this system has ${value('neededW')} W, ${instead}.`;
		case 'needs-inverter-charger':
			return `${chosen} has no charger, and no mains charger at this system's voltage could take the shore power beside it, ${instead}.`;
		case 'needs-inverter':
			return `${chosen} is an inverter/charger, and this system has no shore power for it to charge from, ${instead}.`;
		case 'too-few-ways':
			return `${chosen} carries at most ${value('pinnedWays')} fused ways, and this system has ${value('neededWays')} branches to fuse, so it keeps its busbars.`;
		case 'bar-too-small':
			return `${chosen} is rated ${value('pinnedA')} A, and this system puts up to ${value('neededA')} A through it, so it keeps its busbars.`;
		case 'too-many-batteries':
			return `${chosen} takes ${value('pinnedStrings')} batteries on its own fuses, and this bank has ${value('neededStrings')} in parallel, ${instead}.`;
		case 'feed-fuse-too-small':
			return `${chosen} takes fuses up to ${value('pinnedA')} A, and each battery here carries up to ${value('neededA')} A, ${instead}.`;
		default:
			return `${chosen} doesn't fit this system, so one that does was fitted instead.`;
	}
}

/** The engine reports advisories as codes with values. These are the wordings for them. */
export function describeAdvisory(advisory: PlanAdvisory, brand: string): string {
	const value = (key: string): string => {
		const found = advisory.values?.find((candidate) => candidate.key === key)?.value;
		if (found === undefined) return '?';
		return Number.isInteger(found) ? String(found) : String(Number(found.toFixed(1)));
	};
	const role = advisory.role ? (ROLE_LABELS[advisory.role] ?? advisory.role) : 'part';
	const units = advisory.values?.find((candidate) => candidate.key === 'units')?.value ?? 1;
	const inBatteries = units > 1 ? ` in ${units} batteries` : '';
	switch (advisory.code) {
		case 'candidate-ignored':
			return `The catalogue ${role} ${advisory.subject} was skipped because its datasheet figures are incomplete.`;
		case 'bank-count-capped':
			return `The bank stops at 8 batteries, which gives ${value('deliveredAh')} Ah rather than the ${value('requestedAh')} Ah asked for.`;
		case 'array-count-capped':
			return `The array stops at ${value('panels')} panels, which gives ${value('deliveredW')} W rather than the ${value('requestedW')} W asked for.`;
		case 'inverter-below-request':
			return `No inverter at this voltage reaches ${value('requestedW')} W, so the largest one (${value('chosenW')} W) is used.`;
		case 'inverter-near-request':
			return `The nearest inverter at this voltage is ${value('chosenW')} W continuous, within 10% of the ${value('requestedW')} W asked for, so it is used rather than the next size up.`;
		case 'dcdc-below-target':
			return `The largest DC-DC charger for this voltage is ${value('chosenA')} A, below the ${value('targetA')} A this bank could take.`;
		case 'alternator-below-target':
			return `A ${value('chosenA')} A alternator is drawn; that DC-DC charger wants one of at least ${value('targetA')} A.`;
		case 'shore-charger-outside-window':
			return `No mains charger falls between ${value('minA')} A and ${value('maxA')} A (0.1–0.2 C for this bank), so a ${value('chosenA')} A one is used.`;
		case 'mppt-clipping':
			return `The largest charge controller that suits the array is ${value('chosenA')} A, so it will clip the array's ${value('requiredA')} A peak.`;
		case 'vmp-margin-dropped':
			return `The string voltage (${value('stringVmp')} V) sits close to the ${value('chargingVoltage')} V charging voltage, so charging may stop early on hot days.`;
		case 'converter-below-target':
			return `The largest DC-DC converter is ${value('chosenA')} A, below the ${value('targetA')} A the DC loads could draw.`;
		case 'isolator-ladder-defaulted':
			return 'No isolator models were found, so isolators are rated from a standard ladder.';
		case 'brand-fallback':
			return `No ${brand} ${role} fits this spec, so a generic one is used.`;
		case 'load-omitted':
			return `${advisory.subject} has no ${value('loadVoltage')} V version, so it was left out.`;
		case 'pin-ignored':
			return describeIgnoredPin(advisory, role, value);
		case 'charger-sized-to-bank':
			return `The ${role} is ${value('chosenA')} A rather than ${value('wantedA')} A, to leave the other chargers room within the ${value('acceptanceA')} A the batteries take.`;
		case 'bank-sized-to-charging':
			return `The bank is ${value('deliveredAh')} Ah rather than ${value('requestedAh')} Ah, so it can take the ${value('chargeA')} A its chargers deliver at once.`;
		case 'charger-below-request':
			return advisory.role === 'inverter'
				? `No inverter/charger that suits this system charges at ${value('requestedA')} A, so the one fitted charges at ${value('chosenA')} A.`
				: `No mains charger at this voltage reaches ${value('requestedA')} A, so the largest one (${value('chosenA')} A) is used.`;
		case 'bank-sized-to-inverter':
			return `The bank is ${value('deliveredAh')} Ah${inBatteries} rather than ${value('requestedAh')} Ah, so it can run the ${value('inverterW')} W inverter, the smallest ${brand} makes for this system, rather than a generic one.`;
		case 'bank-sized-to-run-inverter':
			return `The bank is ${value('deliveredAh')} Ah${inBatteries} rather than ${value('requestedAh')} Ah, so it can run the ${value('inverterW')} W inverter at full load: no smaller one reaches what your appliances draw.`;
		case 'charge-over-bank':
			return `The chargers deliver ${value('chargeA')} A at once, counting shore and alternator charging one at a time, more than the ${value('acceptanceA')} A the batteries take. Set their current limits to share it.`;
		case 'monitoring-built-in':
			return 'No battery monitor is fitted: the battery reports its charge to the inverter, which shows it.';
		case 'ac-loads-exceed-inverter':
			return `The AC appliances add up to ${value('acLoadsW')} W, more than the ${value('inverterW')} W inverter, so they cannot all run at once from the batteries.`;
		default:
			return advisory.code;
	}
}
