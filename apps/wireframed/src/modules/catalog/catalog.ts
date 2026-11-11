export type PortSide = 'top' | 'right' | 'bottom' | 'left';

export interface Money {
	gbp: number;
	usd: number;
	eur: number;
}

export interface PortTermination {
	connectorType: string;
	heatshrink?: string;
	studSize?: string;
}

export interface CatalogPort {
	id: string;
	type: string;
	side: PortSide;
	/** Position along the side, from 0 to 1. */
	offset: number;
	/** Where the port really sits when it's inside the part, such as a terminal on a board's bars. */
	local?: { x: number; y: number };
	role?: string;
	ordinal?: number;
	marking?: string;
	/** Someone's own name for the port, shown in place of the printed marking. */
	label?: string;
	/** A port type someone made themselves. Its wires carry no conductor and are never sized. */
	custom?: CustomPortRef;
	termination?: PortTermination;
}

export interface CustomPortRef {
	id?: string;
	name?: string;
	color?: string;
}

export interface PaletteEntry {
	id: string;
	type: string;
	label: string;
	brand: string;
	hasModels: boolean;
	brandColor?: string;
	categories: string[];
	/** What the engine is told this part is, where that isn't the first list it's filed under. */
	category?: string;
	/** Artwork file in /shapes, or null when the component is drawn as a labelled box. */
	shape: string | null;
	width: number;
	height: number;
	ports: CatalogPort[];
	data: Record<string, unknown>;
	properties?: ModelProperty[];
	price?: Money;
	fusePrice?: Money;
	/** For a saved custom part: the component the engine should treat it as. */
	baseComponentId?: string;
	/** The model this part starts as. */
	modelId?: string;
	subtitle?: string;
}

export interface ModelProperty {
	id: string;
	name: string;
	value: string;
	visible: boolean;
	/** False on a property someone added, which they can also remove. */
	isDefault?: boolean;
	/** Set once someone types a value, so derived values leave it alone. */
	userEdited?: boolean;
	/** How sizing arrived at the value, kept on a rating so the engine can tell a hand-set one. */
	calculationInfo?: unknown;
}

export interface CatalogModel {
	id: string;
	name: string;
	summary?: string;
	series?: string;
	subtitle?: string;
	discontinued?: boolean;
	filters?: string[];
	searchTokens?: string[];
	datasheetUrl?: string;
	properties: ModelProperty[];
	dataOverrides?: Record<string, unknown>;
	/** What the maker says about running conductors side by side. */
	parallelHint?: { recommendedStrands?: number; quote?: string; sourceUrl?: string; preferredFuseTopology?: string };
	/** The part as the node factory builds it with this model. */
	resolved?: ResolvedModel;
}

export interface ResolvedModel {
	shape: string | null;
	width: number;
	height: number;
	ports: CatalogPort[];
	properties: ModelProperty[];
	data: Record<string, unknown>;
	price?: Money;
	fusePrice?: Money;
}

export interface ComponentLibrary {
	componentId: string;
	brand: string;
	title: string;
	description: string;
	brandUrl?: string;
	/** The ways this range can be filtered, matching each model's `filters`. */
	filters?: { key: string; label: string; options: { value: string; label: string }[] }[];
	models: CatalogModel[];
	defaultModelIds?: string[];
}

export const CATEGORY_LABELS: Record<string, string> = {
	general: 'Annotations',
	'vehicle-sources': 'Vehicle & generators',
	batteries: 'Batteries',
	'home-backup': 'Home backup',
	'portable-power-stations': 'Power stations',
	'dcdc-chargers': 'DC-DC chargers',
	'acdc-chargers': 'AC-DC chargers',
	solar: 'Solar',
	inverters: 'Inverters',
	fuses: 'Fuses & protection',
	busbars: 'Busbars & distribution',
	'dc-appliances': 'DC appliances',
	'dc-outlets-switches': 'DC outlets & switches',
	'ac-components': 'AC components',
	monitoring: 'Monitoring',
	networking: 'Networking',
	'my-parts': 'My parts'
};

let palettePromise: Promise<PaletteEntry[]> | null = null;

export function loadPalette(): Promise<PaletteEntry[]> {
	palettePromise ??= fetch('/data/palette.json').then((response) => {
		if (!response.ok) throw new Error(`Could not load the component palette (${response.status})`);
		return response.json() as Promise<PaletteEntry[]>;
	});
	return palettePromise;
}

const loadedLibraries = new Map<string, ComponentLibrary>();

export async function loadComponentLibrary(componentId: string): Promise<ComponentLibrary> {
	const response = await fetch(`/data/models/${encodeURIComponent(componentId)}.json`);
	if (!response.ok) throw new Error(`Could not load models for ${componentId} (${response.status})`);
	const library = (await response.json()) as ComponentLibrary;
	loadedLibraries.set(componentId, library);
	return library;
}

/** A library already fetched, for work that can't wait for one. */
export const loadedComponentLibrary = (componentId: string): ComponentLibrary | undefined => loadedLibraries.get(componentId);

export function rememberComponentLibrary(componentId: string, library: ComponentLibrary): void {
	loadedLibraries.set(componentId, library);
}

/** Facts about a component, worked out from its ports, properties and models. */
export interface ComponentStats {
	voltages: number[] | null;
	maxVoltage: number | null;
	phases: string[];
	rating: number | null;
}

export interface ComponentMeta {
	archetype: string | null;
	din: boolean;
	dc: boolean;
	ac: boolean;
	types: string[];
	basePhase: 'single' | 'split' | 'three' | null;
	rated: boolean;
	battery: boolean;
	stats: ComponentStats;
	activeStats: ComponentStats;
	discontinued: boolean;
	families: string[];
}

let metaPromise: Promise<Record<string, ComponentMeta>> | null = null;

export function loadComponentMeta(): Promise<Record<string, ComponentMeta>> {
	metaPromise ??= fetch('/data/component-meta.json').then((response) => {
		if (!response.ok) throw new Error(`Could not load the component details (${response.status})`);
		return response.json() as Promise<Record<string, ComponentMeta>>;
	});
	return metaPromise;
}
