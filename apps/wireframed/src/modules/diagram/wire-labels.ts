import type { CatalogPort } from '@/modules/catalog';
import { formatWireSize, hasOwnLength, wireStrokeWidth, wireType } from '@/modules/engine';
import { portTypeInfo } from './components';
import { findPort } from './routing';
import { cableKind, cableLayers, cableLook, type CableLayer, type CableLook } from './wire-style';
import type { DiagramDoc, DiagramWire, LengthUnit } from './types';
import rules from './wire-rules.json';

// How a wire looks: shared by the canvas and every export, so they can't drift apart.

export type WireLengthMode = 'both' | 'run' | 'segment';

const UNIT_LABELS: Record<LengthUnit, string> = { cm: 'cm', m: 'm', inch: 'in', feet: 'ft' };

function formatLength(value: number, unit: LengthUnit | undefined): string {
	const shown = unit ?? 'm';
	return `${Math.round(value * 100) / 100}${UNIT_LABELS[shown]}`;
}

/** What a wire's chip says about its length. */
export function wireLengthText(wire: DiagramWire, mode: WireLengthMode, isMeasuredRun: boolean): { segment: string; run: string } {
	const ownLength = hasOwnLength(wire);
	const segment = ownLength ? formatLength(wire.wireLength as number, wire.wireLengthUnit) : '';
	const hasRun = wire.circuitRunLength !== undefined && wire.circuitRunLength > 0;
	const run = hasRun ? formatLength(wire.circuitRunLength as number, wire.circuitRunLengthUnit ?? wire.wireLengthUnit) : '';
	const runText = (partOf: boolean): string => (partOf ? `of ${run} run` : isMeasuredRun || ownLength ? `${run} run` : run);
	if (mode === 'segment') return { segment, run: '' };
	if (mode === 'run') return { segment: '', run: run ? runText(false) : segment };
	if (segment && run) return { segment, run: runText(true) };
	if (segment) return { segment, run: '' };
	return run ? { segment: '', run: runText(false) } : { segment: '', run: '' };
}

/** A wire with no length of its own that still prints one: a one-cable run keeps a plain length. */
function plainLength(wire: DiagramWire): string {
	if (wire.wireLength === undefined || wire.wireLength <= 0 || wire.circuitRunLength !== undefined) return '';
	return formatLength(wire.wireLength, wire.wireLengthUnit);
}

type ConductorInfo = { label: string; meaning: string; rank: number };
const CONDUCTORS = rules.conductors as Record<string, ConductorInfo>;
export const conductorInfo = (conductor: string): ConductorInfo | undefined => CONDUCTORS[conductor];

/** The conductors a wire between two ports can be, from what its ends carry. With neither saying, any of them. */
export function conductorChoices(a: Pick<CatalogPort, 'type'>, b: Pick<CatalogPort, 'type'>): string[] {
	const ends = [portTypeInfo(a.type)?.conductor, portTypeInfo(b.type)?.conductor].filter((conductor): conductor is string => !!conductor);
	if (ends.length === 0) return Object.keys(CONDUCTORS);
	return [...new Set(ends)].sort((left, right) => (CONDUCTORS[left]?.rank ?? 0) - (CONDUCTORS[right]?.rank ?? 0));
}

export interface ConductorMenu {
	/** What the wire is. */
	resolved: string | null;
	/** What its ends alone would make it. */
	fromEnds: string | null;
	/** Set by hand to something its ends no longer allow, so it has no effect. */
	isStale: boolean;
	options: string[];
	/** The option showing, with '' for following the ends. */
	value: string;
}

/** The wire inspector's Type menu, or null when there's nothing to choose: a custom port has no conductor. */
export function conductorMenu(doc: DiagramDoc, wire: DiagramWire): ConductorMenu | null {
	const source = findPort(doc, wire.sourceNodeId, wire.sourcePortId);
	const target = findPort(doc, wire.targetNodeId, wire.targetPortId);
	if (!source || !target || source.port.custom || target.port.custom) return null;
	const { type: _type, ...rest } = wire;
	const fromEnds = wireType({ ...doc, wires: doc.wires.map((candidate) => (candidate.id === wire.id ? rest : candidate)) }, wire.id);
	const resolved = wireType(doc, wire.id);
	const isStale = !!wire.type && resolved !== wire.type;
	const options = conductorChoices(source.port, target.port).filter((conductor) => conductor !== fromEnds);
	if (options.length === 0 && !isStale) return null;
	return { resolved, fromEnds, isStale, options, value: wire.type && !isStale ? wire.type : '' };
}

/** Everything on a wire's label, in order. */
export function wireLabelText(wire: DiagramWire, mode: WireLengthMode, isMeasuredRun: boolean): string {
	const lengths = wireLengthText(wire, mode, isMeasuredRun);
	return [
		wire.label && wire.showLabel !== false ? wire.label : null,
		wire.wireSize ? formatWireSize(wire.wireSize, wire.wireSizeUnit ?? 'mm2') : null,
		lengths.segment || null,
		lengths.run || null,
		!lengths.segment && !lengths.run ? plainLength(wire) || null : null
	]
		.filter(Boolean)
		.join(' · ');
}

export const wireLabelSize = (wire: DiagramWire, diagramSize: number): number => wire.labelFontSize ?? diagramSize;

const FAMILY: Record<string, string> = rules.family;
const THICKNESS: Record<string, string> = { DC: 'thick', AC: 'medium', EARTH: 'medium', SIGNAL: 'thin', DATA: 'thin' };

const carriedType = (doc: DiagramDoc, wire: DiagramWire): string | null => {
	if (wire.type) return wire.type;
	const source = findPort(doc, wire.sourceNodeId, wire.sourcePortId);
	const target = findPort(doc, wire.targetNodeId, wire.targetPortId);
	if (!source || !target) return null;
	return source.port.type !== 'OPEN' ? source.port.type : target.port.type;
};

function lookOf(doc: DiagramDoc, wire: DiagramWire): { look: CableLook; custom: string | undefined } {
	const source = findPort(doc, wire.sourceNodeId, wire.sourcePortId);
	const target = findPort(doc, wire.targetNodeId, wire.targetPortId);
	const kind = cableKind(wire.type, source?.port, target?.port, source?.node.componentId, target?.node.componentId);
	const look = cableLook(kind, source?.port.custom ? undefined : source?.port.type, target?.port.custom ? undefined : target?.port.type);
	return { look, custom: source?.port.custom?.color ?? target?.port.custom?.color };
}

export function wireColour(doc: DiagramDoc, wire: DiagramWire): string {
	const { look, custom } = lookOf(doc, wire);
	return wire.colorOverride ?? custom ?? look.color;
}

/** Everything stroked along a wire, bottom first: its edge, body, tracer, bands and stripe. */
export function wireLayers(doc: DiagramDoc, wire: DiagramWire): CableLayer[] {
	const { look, custom } = lookOf(doc, wire);
	return cableLayers(look, wire.colorOverride ?? custom ?? look.color, wireThickness(doc, wire));
}

/** A wire's drawn width. The engine scales it with the cable, unless someone has set one. */
export function wireThickness(doc: DiagramDoc, wire: DiagramWire): number {
	if (wire.strokeWidth != null) return wire.strokeWidth;
	const type = carriedType(doc, wire);
	if (!type) return 2;
	const width = wireStrokeWidth(THICKNESS[FAMILY[type] ?? ''] ?? 'thin', wire.wireSize);
	return Math.round(width * 2) / 2;
}
