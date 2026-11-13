import type { CatalogPort, ModelProperty, Money } from '@/modules/catalog';
import type { StandardId } from '@/modules/electrical';

export interface Point {
	x: number;
	y: number;
	isPortStub?: boolean;
}

export interface Rect extends Point {
	width: number;
	height: number;
}

export type LabelPosition = 'top' | 'bottom' | 'left' | 'right' | 'center';

/** Editor state. Saved diagrams rely on these field names. */
export interface NodeData {
	[key: string]: unknown;
	locked?: boolean;
	groupId?: string;
	/** Negative sends a node behind the wires; 0 or unset keeps it in array order. */
	zIndex?: number;
	rotation?: number;
	flipHorizontal?: boolean;
	flipVertical?: boolean;
	labelOffset?: Point;
	labelPositionOverride?: LabelPosition;
	freeAspect?: boolean;
	shapeAspect?: number;
}

export interface DiagramNode extends Rect {
	id: string;
	componentId: string;
	type: string;
	label: string;
	brand: string;
	hasModels: boolean;
	brandColor?: string;
	shape: string | null;
	ports: CatalogPort[];
	data: NodeData;
	category?: string;
	modelId?: string;
	/** The chosen model's name, shown under the label. */
	subtitle?: string;
	modelProperties?: ModelProperty[];
	price?: Money;
	fusePrice?: Money;
}

/** Field names match the engine's wire schema, so wires pass through to it unchanged. */
export interface DiagramWire {
	id: string;
	sourceNodeId: string;
	sourcePortId: string;
	targetNodeId: string;
	targetPortId: string;
	midpoints: Point[];
	routingMode: 'auto' | 'manual';
	label?: string;
	/** Length of this cable alone, in `wireLengthUnit`. */
	wireLength?: number;
	/** Metres if unset. */
	wireLengthUnit?: LengthUnit;
	/** Whether `wireLength` was typed as this cable's own length, not mirrored from the run. */
	isSegmentLength?: boolean;
	/** One-way source-to-load length of the whole run this cable belongs to. */
	circuitRunLength?: number;
	circuitRunLengthUnit?: LengthUnit;
	wireSize?: number;
	wireSizeUnit?: string;
	/** False once someone picks a size by hand, so automatic sizing leaves it alone. */
	isAutoSized?: boolean;
	/** Set on parts bolted directly together, where there's no cable to size. */
	/** `direct` is a joint with no cable. `cable` is one the user chose over a joint, which is never offered again. */
	connectionType?: 'direct' | 'cable';
	cableTag?: string;
	isAutoTagged?: boolean;
	bundleId?: string;
	bundleOrder?: number;
	/** The engine's description of a bundle's shared run, kept on one member. */
	bundleSpec?: unknown;
	/** What this wire carries, when its ends leave a choice. */
	type?: string;
	/** Wires run side by side between one pair of terminals. */
	parallelGroupId?: string;
	/** A count from older diagrams, where one wire stood for several conductors. */
	parallelCount?: number;
	/** How a run's parallel conductors are fused, when a maker says: 'per-strand'. Read by the engine. */
	parallelFuseTopology?: string;
	voltageDropOverride?: number;
	tempRatingOverride?: number;
	ambientTempOverride?: number;
	groupedCircuitsOverride?: number;
	installationMethodOverride?: string;
	colorOverride?: string;
	strokeWidth?: number;
	labelFontSize?: number;
	/** How far along the wire its label sits, from 0 to 1. Unset lets it find its own place. */
	labelPosition?: number;
	showLabel?: boolean;
	/** Hidden from the run lengths dialog. */
	sizingDismissed?: boolean;
	// What the schedules show in place of what they'd work out from the drawing.
	scheduleFunction?: string;
	scheduleFrom?: string;
	scheduleTo?: string;
	scheduleFuse?: string;
	scheduleMaxCurrentA?: number;
	scheduleColour?: string;
	scheduleCableType?: string;
	scheduleRoute?: string;
	scheduleNotes?: string;
}

export type LengthUnit = 'cm' | 'm' | 'inch' | 'feet';

/** What a bill of materials line was worth when its prices were locked, in minor units. */
export interface MaterialPriceLock {
	at: string;
	currency: string;
	unit: string;
	bookCostMinor?: number;
	bookSellMinor?: number;
	estimateSellMinor?: number;
	markupPct?: number;
	markupFrom?: string;
}

/** A bill of materials line as typed over on this diagram. Anything absent follows the drawing and price book. */
export interface MaterialOverride {
	description?: string;
	quantity?: number;
	supplier?: string;
	sku?: string;
	notes?: string;
	costMinor?: number;
	sellMinor?: number;
	currency?: string;
	excluded?: boolean;
	locked?: MaterialPriceLock;
}

export interface DiagramSettings {
	installationStandard?: StandardId;
	/** A cable unit this diagram keeps whatever the settings say, as when a calculator drew it. */
	preferredUnit?: 'mm2' | 'AWG';
	showCableTags?: boolean;
}

export interface TitleBlock {
	project?: string;
	drawnBy?: string;
	checkedBy?: string;
	drawingNumber?: string;
	revision?: string;
	notes?: string;
	client?: string;
	projectInfo?: string;
	jobReference?: string;
	diagramTitle?: string;
	approvedBy?: string;
	customFields?: TitleBlockField[];
	position?: TitleBlockPosition;
	/** How much of the sheet's height the block takes, from 0.08 to 0.5. */
	heightFraction?: number;
	/** How much of the sheet's width the block takes, from 0.2 to 1. */
	widthFraction?: number;
	textScale?: number;
	logoWatermark?: boolean;
	watermarkOpacity?: number;
	/** A small "Built with Wireframed" on the sheet. */
	showWatermark?: boolean;
}

export type TitleBlockPosition = 'strip' | 'bottom-right' | 'bottom-center' | 'top-center';

export interface TitleBlockField {
	label: string;
	value: string;
}

export interface DiagramDoc {
	version: 1;
	nodes: DiagramNode[];
	wires: DiagramWire[];
	settings?: DiagramSettings;
	dismissedIssueKeys?: string[];
	/** Compromises the generator made, shown until dismissed. */
	notes?: string[];
	titleBlock?: TitleBlock;
	/** By line key. A line belongs to the whole diagram, so these are kept here and not on its parts. */
	materialsOverrides?: Record<string, MaterialOverride>;
	/** The physical panel layout, in its saved form. Read through `@/modules/board-layout`. */
	boardLayout?: unknown;
	/** Answers to the Design Questions, so they travel with the diagram. Read through `generator/questions/session`. */
	designSession?: unknown;
}

/** What's known about a diagram besides its drawing. Restoring a version leaves these alone. */
export interface DiagramDetails {
	description?: string;
	folderId?: string;
	clientId?: string;
}

export interface DiagramRecord extends DiagramDetails {
	id: string;
	name: string;
	createdAt: number;
	updatedAt: number;
	doc: DiagramDoc;
}

export interface DiagramFolder {
	id: string;
	name: string;
	createdAt: number;
}

export interface DiagramVersion {
	id: string;
	diagramId: string;
	/** Shown as v1, v2 and so on, and never reused. */
	number: number;
	name?: string;
	note?: string;
	createdAt: number;
	doc: DiagramDoc;
}

export const EMPTY_DOC: DiagramDoc = { version: 1, nodes: [], wires: [] };
