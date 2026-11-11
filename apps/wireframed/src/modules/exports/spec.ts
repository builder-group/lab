import type { DiagramDoc, DiagramNode } from '@/modules/diagram/types';
import { getBatteryBankAh, getEngine, getSystemVoltage, sessionFor, toEngineNode } from '@/modules/engine';
import { isAnnotation } from './annotations';

// The eight sections of the system specification.

export interface SpecLine {
	label: string;
	value: string;
}

export interface SpecSection {
	title: string;
	lines: SpecLine[];
	notes?: string[];
}

export interface SystemSpecification {
	overview: SpecSection;
	battery: SpecSection;
	charging: SpecSection;
	inverterAc: SpecSection;
	loads: SpecSection;
	protection: SpecSection;
	earthing: SpecSection;
	monitoring: SpecSection;
}

interface Facts {
	isInverter?: boolean;
	isInverterCharger?: boolean;
	isShorePowerInlet?: boolean;
	isSolarPanel?: boolean;
	isChargeController?: boolean;
	isDCDCCharger?: boolean;
	isACDCCharger?: boolean;
	isAlternator?: boolean;
	isVSR?: boolean;
	isStarterBattery?: boolean;
	isBattery?: boolean;
	isConsumerUnit?: boolean;
	isACDistributionPanel?: boolean;
	isProtectionDevice?: boolean;
	isFuseBox?: boolean;
	isFusedBusbar?: boolean;
	isShunt?: boolean;
	isCerboGX?: boolean;
	isChassisGround?: boolean;
	fuseFamily?: string | null;
	fuseRating?: number | null;
	panelWattage?: number | null;
	chargerOutputCurrent?: number | null;
	chargerCurrent?: number | null;
	batteryChemistry?: string | null;
	batteryMaxDischargeCurrent?: number | null;
	batteryMaxChargeCurrent?: number | null;
}

interface SpecEngine {
	get_ac_voltage(handle: number): number;
	vehicle_battery_ids(handle: number): string;
}

const engine = (): SpecEngine => getEngine() as unknown as SpecEngine;

const factsOf = (node: DiagramNode): Facts => {
	const { id, type, data } = toEngineNode(node);
	return JSON.parse(getEngine().describe_node(JSON.stringify({ id, type, data }))) as Facts;
};

const idOf = (node: DiagramNode): string => node.componentId.toLowerCase();
const labelOf = (node: DiagramNode): string => node.label.toLowerCase();
const plural = (count: number, one: string, other: string): string => (count === 1 ? one : other);
const unique = (items: string[]): string[] => [...new Set(items)];
const decimals = (value: number, places: number): string => value.toFixed(places);

/** The first number in a property whose name mentions any of these words. */
function numberIn(node: DiagramNode, ...words: string[]): number | undefined {
	for (const property of node.modelProperties ?? []) {
		const name = property.name.toLowerCase();
		if (words.some((word) => name.includes(word))) {
			const match = /(\d+(?:\.\d+)?)/.exec(String(property.value));
			if (match) return Number.parseFloat(match[1] as string);
		}
	}
	return undefined;
}

const wattageOf = (node: DiagramNode): number | undefined => numberIn(node, 'watt', 'power', 'va') ?? (node.data['wattage'] as number | undefined);

const subscriptsToDigits = (text: string): string => text.replace(/[₀-₉]/g, (digit) => String(digit.charCodeAt(0) - 8320));

const specBasis = (acVoltage: number): { hz: number; compliance: string } =>
	acVoltage <= 120
		? { hz: 60, compliance: 'NEC Article 551 (RV electrical), UL 458 inverter standards' }
		: { hz: 50, compliance: 'BS 7671 (Section 721), BS EN 1648-2' };

interface Part {
	node: DiagramNode;
	facts: Facts;
}

function overview(parts: Part[], systemVoltage: number, acVoltage: number): SpecSection {
	const inverters = parts.filter(({ facts }) => facts.isInverter || facts.isInverterCharger);
	const shore = parts.filter(({ facts }) => facts.isShorePowerInlet);
	const solar = parts.filter(({ facts }) => facts.isSolarPanel || facts.isChargeController);
	const alternator = parts.filter(({ facts }) => facts.isDCDCCharger || facts.isAlternator || facts.isVSR || facts.isStarterBattery);
	const sources: string[] = [];
	if (inverters.length) sources.push('Inverter');
	if (shore.length) sources.push('Shore');
	if (solar.length) sources.push('Solar');
	if (alternator.length) sources.push('Alternator');
	const type = sources.length >= 2 ? `Off-grid hybrid (${sources.join(' + ')})` : (sources[0] ?? 'DC-only system');
	const { hz, compliance } = specBasis(acVoltage);
	const ac = `${acVoltage}V AC (${hz} Hz)`;
	return {
		title: 'System Overview',
		lines: [
			{ label: 'System Voltage', value: inverters.length > 0 || shore.length > 0 ? `${systemVoltage}V DC / ${ac}` : `${systemVoltage}V DC` },
			{ label: 'System Type', value: type },
			{ label: 'Compliance Basis', value: compliance },
			{ label: 'Total Components', value: `${parts.length}` }
		]
	};
}

function battery(parts: Part[], bankAh: number | null, vehicleIds: Set<string>): SpecSection {
	const batteries = parts.filter(({ node, facts }) => facts.isBattery && !vehicleIds.has(node.id));
	const [first] = batteries;
	if (!first) return { title: 'Battery System', lines: [{ label: 'Status', value: 'No battery bank defined' }] };
	const capacity = bankAh ?? 0;
	const chemistry = first.facts.batteryChemistry;
	const name = subscriptsToDigits(chemistry || 'Battery');
	const shown = chemistry ? name : 'Battery';
	const voltage = numberIn(first.node, 'nominal', 'voltage') || 12.8;
	const kwh = capacity > 0 ? decimals((capacity * voltage) / 1000, 2) : null;
	const count = batteries.length;
	const lines: SpecLine[] = [
		{ label: 'Battery Type', value: shown },
		{ label: 'Bank Capacity', value: kwh ? `${capacity}Ah (${kwh} kWh)` : `${count} x ${shown} ${plural(count, 'battery', 'batteries')}` },
		{ label: 'Nominal Voltage', value: `${voltage}V` },
		{ label: 'Bank Configuration', value: count === 1 ? `${count} x ${shown} battery` : `${count} x ${shown} batteries in parallel` }
	];
	if (first.facts.batteryMaxDischargeCurrent) lines.push({ label: 'Max Continuous Discharge', value: `${first.facts.batteryMaxDischargeCurrent}A (BMS limited)` });
	if (first.facts.batteryMaxChargeCurrent) lines.push({ label: 'Max Charge Current', value: `${first.facts.batteryMaxChargeCurrent}A` });
	const notes: string[] = [];
	const lower = name.toLowerCase();
	if (lower.includes('lifepo') || lower.includes('lithium')) notes.push('Lithium bank. Verify low-temperature charge cut-off and BMS communication paths.');
	if (lower.includes('agm') || lower.includes('gel')) notes.push('Sealed lead-acid bank. Ensure compartment is vented per BS EN 1648-2.');
	return { title: 'Battery System', lines, notes };
}

function charging(parts: Part[]): SpecSection {
	const lines: SpecLine[] = [];
	const notes: string[] = [];
	const panels = parts.filter(({ facts }) => facts.isSolarPanel);
	if (panels.length) {
		const total = panels.reduce((sum, { facts }) => sum + (facts.panelWattage || 0), 0);
		const each = panels[0]?.facts.panelWattage;
		lines.push({
			label: 'Solar Array',
			value: total > 0 && each ? `${panels.length} x ${each}W (${total}W total)` : `${panels.length} ${plural(panels.length, 'panel', 'panels')}`
		});
	}
	for (const { node, facts } of parts) {
		if (!facts.isChargeController || facts.isInverterCharger) continue;
		const amps = facts.chargerOutputCurrent;
		const name = node.label || 'MPPT';
		lines.push({ label: 'Solar Controller', value: amps ? `${name} - ${amps}A max charge` : name });
	}
	for (const { node, facts } of parts) {
		if (!facts.isDCDCCharger) continue;
		const amps = facts.chargerOutputCurrent;
		const name = node.label || 'DC-DC Charger';
		lines.push({ label: 'Alternator Charging', value: amps ? `${name} - ${amps}A` : name });
	}
	const shoreChargers = parts.filter(({ facts }) => facts.isACDCCharger && !facts.isInverterCharger);
	for (const { node, facts } of shoreChargers) {
		const amps = facts.chargerOutputCurrent;
		const name = node.label || 'AC Charger';
		lines.push({ label: 'Shore Charger', value: amps ? `${name} - ${amps}A` : name });
	}
	const inverterChargers = parts.filter(({ facts }) => facts.isInverterCharger);
	for (const { node, facts } of inverterChargers) {
		const va = wattageOf(node);
		const amps = facts.chargerCurrent;
		lines.push({
			label: 'Inverter/Charger',
			value: [node.label || 'Inverter/Charger', va ? `${va}VA` : null, amps ? `${amps}A charger` : null].filter(Boolean).join(' - ')
		});
	}
	if (parts.some(({ facts }) => facts.isShorePowerInlet) && !inverterChargers.length && !shoreChargers.length) {
		lines.push({ label: 'Shore Inlet', value: 'AC shore inlet detected' });
		notes.push('Shore inlet present without dedicated charger - confirm charging path.');
	}
	if (!lines.length) lines.push({ label: 'Status', value: 'No charging sources defined' });
	return { title: 'Charging Sources', lines, notes };
}

function inverterAc(parts: Part[], acVoltage: number): SpecSection {
	const inverters = parts.filter(({ facts }) => facts.isInverter && !facts.isInverterCharger);
	const combined = parts.filter(({ facts }) => facts.isInverterCharger);
	const boards = parts.filter(({ facts }) => facts.isConsumerUnit || facts.isACDistributionPanel);
	const shore = parts.filter(({ facts }) => facts.isShorePowerInlet);
	const ac = `${acVoltage}V AC (${specBasis(acVoltage).hz} Hz)`;
	const lines: SpecLine[] = [];
	const [first] = [...inverters, ...combined];
	if (first) {
		const va = wattageOf(first.node);
		const watts = va ? Math.round(va * 0.8) : null;
		const name = first.node.label || 'Inverter';
		lines.push({ label: 'Inverter', value: va ? (watts ? `${name} - ${va}VA (~${watts}W continuous)` : `${name} - ${va}VA`) : name });
		lines.push({ label: 'Output Voltage', value: ac });
		lines.push({
			label: 'Shore Bypass',
			value: combined.length ? 'Yes - automatic transfer switch built-in' : shore.length ? 'Yes - separate transfer switching' : 'N/A'
		});
	} else {
		lines.push({ label: 'AC System', value: 'No inverter present (DC-only system)' });
	}
	if (boards.length) {
		lines.push({ label: 'AC Distribution', value: `${boards.length} ${plural(boards.length, 'consumer unit', 'consumer units')} - RCD + MCB protected circuits` });
	}
	return { title: 'Inverter / AC System', lines };
}

function loads(parts: Part[], acVoltage: number): SpecSection {
	const lines: SpecLine[] = [];
	const nodes = parts.map(({ node }) => node);
	const has = (test: (node: DiagramNode, id: string) => boolean): DiagramNode[] => nodes.filter((node) => test(node, idOf(node)));
	const induction = has((node, id) => id.includes('induction') || labelOf(node).includes('induction'));
	if (induction.length) lines.push({ label: 'Induction Hob', value: `${induction.length} x ~2800W (intermittent)` });
	const air = has((node, id) => id.includes('air-con') || id.includes('aircon') || labelOf(node).includes('air con'));
	if (air.length) lines.push({ label: 'Air Conditioning', value: `${air.length} x ${acVoltage}V AC unit` });
	const microwave = has((_, id) => id.includes('microwave'));
	if (microwave.length) lines.push({ label: 'Microwave', value: `${microwave.length} x ${acVoltage}V AC unit` });
	const heater = has((_, id) => id.includes('water-heater') || id.includes('boiler'));
	if (heater.length) lines.push({ label: 'Water Heater', value: `${heater.length} ${plural(heater.length, 'unit', 'units')}` });
	const cold = has((_, id) => id.includes('fridge') || id.includes('refrigerator') || id.includes('cooler'));
	if (cold.length) lines.push({ label: 'Refrigeration', value: `${cold.length} x 12V compressor fridge` });
	const lights = has((_, id) => id.includes('light') || id.includes('lamp') || id === 'led' || id.startsWith('led-'));
	if (lights.length) lines.push({ label: 'Lighting', value: `${lights.length} LED ${plural(lights.length, 'circuit', 'circuits')}` });
	const sockets = has((_, id) => id.includes('socket') || id.includes('outlet') || id.includes('plug-socket'));
	if (sockets.length) {
		const count = sockets.reduce((sum, node) => sum + ((node.data['outletCount'] as number | undefined) || 1), 0);
		lines.push({ label: 'AC Sockets', value: `${count} x ${acVoltage}V ${plural(count, 'outlet', 'outlets')}` });
	}
	const usb = has((_, id) => id.includes('usb'));
	if (usb.length) {
		const count = usb.reduce((sum, node) => sum + ((node.data['usbPortCount'] as number | undefined) || 2), 0);
		lines.push({ label: 'USB Outlets', value: `${count} x USB ${plural(count, 'port', 'ports')}` });
	}
	const heating = has((_, id) => id.includes('heater') || id.includes('hydronic') || id.includes('diesel'));
	if (heating.length) lines.push({ label: 'Heating', value: heating.map((node) => node.label || 'Heater').join(', ') });
	const pumps = has((_, id) => id.includes('pump'));
	if (pumps.length) lines.push({ label: 'Pumps', value: `${pumps.length} x 12V pump` });
	const fans = has((_, id) => id.includes('fan') || id.includes('vent'));
	if (fans.length) lines.push({ label: 'Ventilation', value: `${fans.length} x fan/vent` });
	const aux = has((_, id) => id.includes('starlink') || id.includes('router') || id.includes('tv') || id.includes('audio'));
	if (aux.length) lines.push({ label: 'Auxiliary', value: unique(aux.map((node) => node.label || node.componentId || 'Aux')).slice(0, 6).join(', ') });
	if (!lines.length) lines.push({ label: 'Status', value: 'No loads defined' });
	return { title: 'Loads (Design Basis)', lines };
}

function protection(parts: Part[], wireCount: number, vehicleIds: Set<string>): SpecSection {
	const lines: SpecLine[] = [];
	const banks = parts.filter(({ node, facts }) => facts.isBattery && !vehicleIds.has(node.id));
	const devices = parts.filter(({ facts }) => facts.isProtectionDevice && !facts.isFuseBox && !facts.isFusedBusbar);
	const family = (name: string): Part[] => devices.filter(({ facts }) => facts.fuseFamily === name);
	// A Lynx Class-T is a fused busbar, so it isn't in `devices`. Without its id the next fuse found would be named as the main one.
	const classT = parts.filter((part) => family('class-t').includes(part) || idOf(part.node).includes('class-t'));
	const mega = family('mega');
	const midi = family('midi');
	const anl = family('anl');
	if (classT.length) {
		const sizes = unique(classT.map(({ facts }) => (facts.fuseRating === null || facts.fuseRating === undefined ? '' : `${facts.fuseRating}A`)));
		lines.push({
			label: 'Main Battery Protection',
			value: sizes[0] ? `${classT.length} x Class-T fuse (${sizes.join(', ')})` : `${classT.length} x Class-T fuse`
		});
	} else if (banks.length && (mega.length || anl.length)) {
		const main = [...mega, ...anl].reduce((largest, part) => ((part.facts.fuseRating ?? 0) > (largest.facts.fuseRating ?? 0) ? part : largest));
		const name = main.facts.fuseFamily === 'mega' ? 'MEGA' : 'ANL';
		const rating = main.node.data['rating'];
		lines.push({ label: 'Main Battery Protection', value: rating ? `${name} fuse (${String(rating)})` : `${name} fuse` });
	} else if (banks.length) {
		lines.push({ label: 'Main Battery Protection', value: 'NOT DEFINED - review required' });
	}
	if (mega.length || midi.length) {
		const kinds: string[] = [];
		if (mega.length) kinds.push(`${mega.length} x MEGA`);
		if (midi.length) kinds.push(`${midi.length} x MIDI`);
		const total = mega.length + midi.length;
		lines.push({ label: 'Distribution Protection', value: `${kinds.join(' / ')} ${plural(total, 'fuse', 'fuses')}` });
	}
	const boxes = parts.filter(({ facts }) => facts.isFuseBox);
	if (boxes.length) {
		const circuits = boxes.reduce((sum, { node }) => sum + ((node.data['bladeCount'] as number | undefined) || (node.data['fuseCount'] as number | undefined) || 0), 0);
		lines.push({ label: 'DC Circuits', value: circuits ? `${boxes.length} x blade fuse box (${circuits} circuits)` : `${boxes.length} x blade fuse box` });
	}
	const rcds = parts.filter(({ node }) => idOf(node).includes('rcd'));
	const mcbs = parts.filter(({ node }) => idOf(node).includes('mcb'));
	const [rcd] = rcds;
	if (rcd) {
		lines.push({
			label: 'AC RCD',
			value: `${rcds.length} x RCD (${String(rcd.node.data['residualCurrent'] ?? 30)}mA trip, Type ${String(rcd.node.data['rcdType'] ?? 'A')})`
		});
	}
	if (mcbs.length) lines.push({ label: 'AC MCBs', value: `${mcbs.length} x circuit-specific ${plural(mcbs.length, 'MCB', 'MCBs')}` });
	if (wireCount) lines.push({ label: 'Total Connections', value: `${wireCount} wires/cables` });
	if (!lines.length) lines.push({ label: 'Status', value: 'No protection devices defined' });
	const notes: string[] = [];
	if (!rcds.length && !mcbs.length && parts.some(({ facts }) => facts.isInverter)) {
		notes.push('AC circuit detected without RCD/MCB protection - required by BS 7671 Section 721.');
	}
	return { title: 'Protection Strategy', lines, notes };
}

function earthing(parts: Part[]): SpecSection {
	const grounds = parts.filter(({ facts }) => facts.isChassisGround);
	const hasDc = grounds.some(({ node }) => node.data['groundType'] === 'DC');
	const hasAc = grounds.some(({ node }) => node.data['groundType'] === 'AC');
	return {
		title: 'Earthing & Bonding',
		lines: [
			{ label: 'DC Negative', value: hasDc ? 'Bonded to chassis (single point)' : 'Bond to chassis (verify on installation)' },
			{ label: 'AC Earth', value: hasAc ? 'Bonded to chassis' : 'Bond AC PE to chassis (verify on installation)' },
			{ label: 'Neutral-Earth Bond', value: 'Single bond within inverter (system-dependent - verify with manufacturer)' },
			{ label: 'Chassis Connection', value: 'Recommended: 70-95mm2 cable to chassis from negative busbar' }
		]
	};
}

function monitoring(parts: Part[]): SpecSection {
	const lines: SpecLine[] = [];
	const monitors = parts.filter(({ node, facts }) => facts.isShunt || idOf(node).includes('monitor') || idOf(node).includes('bmv'));
	if (monitors.length) lines.push({ label: 'Battery Monitor', value: monitors.map(({ node }) => node.label || 'Monitor').join(', ') });
	const controllers = parts.filter(({ node, facts }) => facts.isCerboGX || idOf(node).includes('venus'));
	if (controllers.length) lines.push({ label: 'System Controller', value: controllers.map(({ node }) => node.label || 'GX device').join(', ') });
	const displays = parts.filter(({ node }) => idOf(node).includes('display') || idOf(node).includes('touch'));
	if (displays.length) lines.push({ label: 'Display', value: displays.map(({ node }) => node.label || 'Display').join(', ') });
	if (!lines.length) lines.push({ label: 'Status', value: 'No system monitoring devices specified' });
	return { title: 'Monitoring & Control', lines };
}

/** The engine reads the diagram; the words are here. */
export function buildSpecification(doc: DiagramDoc, systemVoltage = getSystemVoltage(doc)): SystemSpecification {
	const parts = doc.nodes.filter((node) => !isAnnotation(node)).map((node) => ({ node, facts: factsOf(node) }));
	const hasWires = doc.wires.length > 0;
	const handle = sessionFor(doc);
	const acVoltage = engine().get_ac_voltage(handle) || 230;
	const bankAh = hasWires || doc.nodes.length > 0 ? getBatteryBankAh(doc) : null;
	const vehicleIds = new Set(JSON.parse(engine().vehicle_battery_ids(handle)) as string[]);
	return {
		overview: overview(parts, systemVoltage, acVoltage),
		battery: battery(parts, bankAh, vehicleIds),
		charging: charging(parts),
		inverterAc: inverterAc(parts, acVoltage),
		loads: loads(parts, acVoltage),
		protection: protection(parts, doc.wires.length, vehicleIds),
		earthing: earthing(parts),
		monitoring: monitoring(parts)
	};
}

export const specificationSections = (spec: SystemSpecification): SpecSection[] => [
	spec.overview,
	spec.battery,
	spec.charging,
	spec.inverterAc,
	spec.loads,
	spec.protection,
	spec.earthing,
	spec.monitoring
];
