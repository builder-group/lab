import type { Money } from '@/modules/catalog/catalog';
import { tables, type StandardId } from '@/modules/electrical/tables';
import wireColours from './wire-colours.json';

export type Currency = keyof Money;
export type UnitSystem = 'metric' | 'imperial';
export type WireColourStandard = StandardId;
export type DcNegativeColour = 'yellow' | 'black';

/** Second colours for a conductor, kept with the port colours. */
export interface CableStyles {
	tracers?: Record<string, boolean>;
	bands?: Record<string, string>;
	tracerColors?: Record<string, string>;
}

/** Saved settings rely on these field names. */
export interface DiagramDefaults {
	autoSizingEnabled: boolean;
	installationStandard: StandardId;
	unitSystem: UnitSystem;
	preferredUnit: 'mm2' | 'AWG';
	allowedVoltageDrop: number;
	temperatureRating: number;
	defaultAmbientTempC: number;
	/** Lowest temperature at the site, for a solar string's cold-weather voltage. */
	siteMinTempC: number;
	defaultGroupedCircuits: number;
	defaultInstallationMethod: string;
	continuousBuffer: number;
	nonContinuousBuffer: number;
	parallelBatteryLegMode: string;
	wireColorStandard: WireColourStandard;
	dcNegativeColor: DcNegativeColour;
	/** Port colours chosen by hand, by port kind. Anything absent uses the colour standard. */
	portColorOverrides: Record<string, string>;
	/** Tracers and bands chosen by hand. Solar conductors have a tracer until told otherwise. */
	cableStyles: CableStyles;
	currency: Currency;
}

const BASE_DEFAULTS: DiagramDefaults = {
	autoSizingEnabled: true,
	installationStandard: 'iec',
	unitSystem: 'metric',
	preferredUnit: 'mm2',
	allowedVoltageDrop: 3,
	temperatureRating: 90,
	defaultAmbientTempC: 30,
	siteMinTempC: -10,
	defaultGroupedCircuits: 1,
	defaultInstallationMethod: 'C',
	continuousBuffer: 1.25,
	nonContinuousBuffer: 1.1,
	parallelBatteryLegMode: 'N',
	wireColorStandard: 'iec',
	dcNegativeColor: 'yellow',
	portColorOverrides: {},
	cableStyles: {},
	currency: 'gbp'
};

const STORAGE_KEY = 'wireframe-wire-sizing-settings';
// Where the costs dialog kept its currency before it became a setting.
const LEGACY_CURRENCY_KEY = 'wireframe-currency';
const CURRENCIES: readonly Currency[] = ['gbp', 'usd', 'eur'];

function readStored(): DiagramDefaults {
	try {
		const raw = window.localStorage.getItem(STORAGE_KEY);
		const stored = raw ? (JSON.parse(raw) as Partial<DiagramDefaults>) : {};
		const legacyCurrency = window.localStorage.getItem(LEGACY_CURRENCY_KEY) as Currency | null;
		return {
			...BASE_DEFAULTS,
			...(legacyCurrency && CURRENCIES.includes(legacyCurrency) ? { currency: legacyCurrency } : {}),
			...stored
		};
	} catch {
		return BASE_DEFAULTS;
	}
}

let current: DiagramDefaults | null = null;
const listeners = new Set<() => void>();

/** The defaults as they stand, for code outside React. */
export function getDiagramDefaults(): DiagramDefaults {
	current ??= readStored();
	return current;
}

function publish(next: DiagramDefaults): void {
	current = next;
	for (const listener of listeners) listener();
}

export function updateDiagramDefaults(patch: Partial<DiagramDefaults>): void {
	const next = { ...getDiagramDefaults(), ...patch };
	try {
		window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
		window.localStorage.removeItem(LEGACY_CURRENCY_KEY);
	} catch {
		// Settings still apply for this visit if they can't be stored.
	}
	publish(next);
}

export function subscribeDiagramDefaults(listener: () => void): () => void {
	const onStorage = (event: StorageEvent) => {
		if (event.key === STORAGE_KEY) publish(readStored());
	};
	listeners.add(listener);
	window.addEventListener('storage', onStorage);
	return () => {
		listeners.delete(listener);
		window.removeEventListener('storage', onStorage);
	};
}

export const SERVER_DEFAULTS = BASE_DEFAULTS;

/** What a standard asks for, to apply when someone switches to it. */
export function standardDefaults(id: StandardId): Partial<DiagramDefaults> {
	const standard = tables.standards[id];
	const imperial = id !== 'iec';
	return {
		installationStandard: id,
		temperatureRating: standard.defaultTempRating ?? 90,
		defaultAmbientTempC: standard.defaultAmbientC,
		defaultInstallationMethod: standard.defaultMethodId,
		allowedVoltageDrop: standard.voltageDrop.nonCritical,
		defaultGroupedCircuits: 1,
		unitSystem: imperial ? 'imperial' : 'metric',
		preferredUnit: imperial ? 'AWG' : 'mm2',
		wireColorStandard: id,
		continuousBuffer: BASE_DEFAULTS.continuousBuffer,
		nonContinuousBuffer: BASE_DEFAULTS.nonContinuousBuffer,
		parallelBatteryLegMode: BASE_DEFAULTS.parallelBatteryLegMode
	};
}

/** What moving the default wire unit could take with it: the standard that goes with that unit, and its wire colours. */
export function unitSwitchOffers(defaults: DiagramDefaults, unit: 'mm2' | 'AWG'): { colours: WireColourStandard | null; standard: StandardId | null } {
	const standard: StandardId = unit === 'AWG' ? 'abyc' : 'iec';
	const isUsColours = unit === 'AWG' && defaults.wireColorStandard === 'nec';
	const nativeUnit = defaults.installationStandard === 'iec' ? 'mm2' : 'AWG';
	return {
		colours: defaults.wireColorStandard === standard || isUsColours ? null : standard,
		standard: defaults.installationStandard === standard || nativeUnit === unit ? null : standard
	};
}

/** The new defaults when someone moves their wire unit, with whichever of the offers they kept. */
export function unitSwitchDefaults(defaults: DiagramDefaults, unit: 'mm2' | 'AWG', keep: { colours: boolean; standard: boolean }): Partial<DiagramDefaults> {
	const offers = unitSwitchOffers(defaults, unit);
	if (keep.standard && offers.standard) return standardDefaults(offers.standard);
	return {
		preferredUnit: unit,
		unitSystem: unit === 'AWG' ? 'imperial' : 'metric',
		...(keep.colours && offers.colours ? { wireColorStandard: offers.colours } : {})
	};
}

// Colours ---------------------------------------------------------------------

export const WIRE_COLOUR_STANDARDS = wireColours.standards as {
	id: WireColourStandard;
	label: string;
	shortLabel: string;
	description: string;
	colors: Record<string, string>;
}[];

export const PORT_COLOUR_KINDS: string[] = wireColours.kinds;

// Coloured together: both solar polarities follow DC, and the rest are one conductor.
const COLOUR_KIND: Record<string, string> = {
	'PV+': 'DC+',
	'PV-': 'DC-',
	PE: 'EARTH',
	GND: 'EARTH',
	SENSE: 'SIG'
};

const BLACK_DC_NEGATIVE = 'hsl(220 8% 18%)';
const FALLBACK_COLOUR = 'hsl(210 10% 55%)';

/** A kind's colour in a standard: the standard's own, else IEC's for the data ports it leaves out. */
function standardColour(kind: string, standardId: WireColourStandard, dcNegative: DcNegativeColour): string | undefined {
	const standard = WIRE_COLOUR_STANDARDS.find((candidate) => candidate.id === standardId);
	const base = WIRE_COLOUR_STANDARDS[0];
	if (kind === 'DC-' && standardId === 'abyc' && dcNegative === 'black') return BLACK_DC_NEGATIVE;
	return standard?.colors[kind] ?? base?.colors[kind];
}

/** The colour a port type draws in under these settings. */
export function resolvePortColour(type: string, defaults: DiagramDefaults = getDiagramDefaults()): string {
	const kind = COLOUR_KIND[type] ?? type;
	return (
		defaults.portColorOverrides[type] ??
		defaults.portColorOverrides[kind] ??
		standardColour(kind, defaults.wireColorStandard, defaults.dcNegativeColor) ??
		FALLBACK_COLOUR
	);
}

/** The buffers the engine sizes with, in the shape it reads them. */
export function sizingBuffers(defaults: DiagramDefaults = getDiagramDefaults()) {
	return {
		continuous: defaults.continuousBuffer,
		nonContinuous: defaults.nonContinuousBuffer,
		parallelBatteryLegMode: defaults.parallelBatteryLegMode
	};
}
