import type { DiagramDoc, DiagramNode } from '@/modules/diagram/types';
import { getEngine, readConceptNumber, toEngineNode, vehicleBatteryIds } from '@/modules/engine';

interface Facts {
	isBattery?: boolean;
	isStarterBattery?: boolean;
	batteryChemistry?: string | null;
	isDCDCCharger?: boolean;
	isChargeController?: boolean;
	isSolarPanel?: boolean;
	isInverter?: boolean;
	isInverterCharger?: boolean;
	isACDCCharger?: boolean;
	isShorePowerInlet?: boolean;
	isShunt?: boolean;
}

export interface Highlight {
	label: string;
	value: string;
}

const MAX_HIGHLIGHTS = 6;

function factsOf(node: DiagramNode): Facts {
	const { id, type, data } = toEngineNode(node);
	return JSON.parse(getEngine().describe_node(JSON.stringify({ id, type, data }))) as Facts;
}

const reading = (node: DiagramNode, concept: string): number | null => readConceptNumber(node.modelProperties ?? [], concept);
const legacy = (node: DiagramNode, key: string): number | undefined => node.data[key] as number | undefined;

function chemistryName(chemistry: string | null | undefined): string {
	const lower = (chemistry ?? '').toLowerCase();
	if (lower.includes('lifepo') || lower.includes('lithium')) return 'Lithium';
	if (lower.includes('agm')) return 'AGM';
	return lower.includes('gel') ? 'Gel' : 'Battery';
}

/** Up to six facts about a system for its dashboard card. */
export function highlightsOf(doc: DiagramDoc): Highlight[] {
	const parts = doc.nodes.map((node) => ({ node, facts: factsOf(node) }));
	const vehicle = doc.wires.length > 0 ? vehicleBatteryIds(doc) : null;
	const list: Highlight[] = [];

	const batteries = parts.filter(({ node, facts }) => facts.isBattery && !(vehicle ? vehicle.has(node.id) : facts.isStarterBattery));
	const [firstBattery] = batteries;
	if (firstBattery) {
		const ah = batteries.reduce((sum, { node }) => {
			const value = reading(node, 'DISPLAY_CAPACITY');
			return value !== null ? sum + Math.round(value) : sum + (legacy(node, 'ampHours') ?? 0);
		}, 0);
		const name = chemistryName(firstBattery.facts.batteryChemistry);
		list.push({ label: 'Battery', value: ah > 0 ? `${ah}Ah ${name}` : `${batteries.length}x ${name}` });
	}

	const firstOf = (test: (facts: Facts) => boolean | undefined) => parts.find(({ facts }) => test(facts))?.node;
	const rating = (node: DiagramNode, concept: string, key: string): number | undefined => {
		const value = reading(node, concept);
		return value !== null ? Math.round(value) : legacy(node, key);
	};

	const dcdc = firstOf((facts) => facts.isDCDCCharger);
	if (dcdc) {
		const amps = rating(dcdc, 'DISPLAY_CURRENT', 'ampRating');
		list.push({ label: 'DC-DC', value: amps ? `${amps}A DC-DC` : 'DC-DC Charger' });
	}
	const mppt = firstOf((facts) => facts.isChargeController);
	if (mppt) {
		const amps = rating(mppt, 'DISPLAY_CURRENT', 'ampRating');
		list.push({ label: 'MPPT', value: amps ? `${amps}A MPPT` : 'MPPT Controller' });
	}

	const panels = parts.filter(({ facts }) => facts.isSolarPanel);
	if (panels.length > 0) {
		const watts = panels.reduce((sum, { node }) => {
			const value = reading(node, 'DISPLAY_WATTAGE');
			return value !== null ? sum + Math.round(value) : sum + (legacy(node, 'wattage') ?? 0);
		}, 0);
		list.push({ label: 'Solar', value: watts > 0 ? `${watts}W Solar` : `${panels.length}x Panel` });
	}

	const inverter = firstOf((facts) => facts.isInverter && !facts.isInverterCharger);
	if (inverter) {
		const watts = rating(inverter, 'DISPLAY_WATTAGE', 'wattage');
		list.push({ label: 'Inverter', value: watts ? `${watts}W Inverter` : 'Inverter' });
	}
	const combi = firstOf((facts) => facts.isInverterCharger);
	if (combi) {
		const watts = rating(combi, 'DISPLAY_WATTAGE', 'wattage');
		list.push({ label: 'Inv/Chg', value: watts ? `${watts}W Inv/Charger` : 'Inverter/Charger' });
	}

	if (!combi && parts.some(({ facts }) => facts.isACDCCharger || facts.isShorePowerInlet)) list.push({ label: 'Shore', value: 'Shore Power' });
	const hasMonitor = parts.some(({ node, facts }) => facts.isShunt || node.componentId.includes('monitor') || node.componentId.includes('bmv'));
	if (hasMonitor) list.push({ label: 'Monitor', value: 'Battery Monitor' });
	if (doc.nodes.some((node) => ['heater', 'hydronic', 'diesel'].some((word) => node.componentId.includes(word)))) list.push({ label: 'Heater', value: 'Heater' });

	return list.slice(0, MAX_HIGHLIGHTS);
}
