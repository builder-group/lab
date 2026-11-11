import { describe, expect, it } from 'vitest';
import { getDiagramDefaults, type CableStyles, type DiagramDefaults } from '@/modules/settings/store';
import { buildDiagramScene } from '@/modules/exports/drawing';
import type { DiagramDoc } from './types';
import fixture from './wire-style-cases.json';
import { autoTracerColour, bandSpans, cableKind, cableLayers, cableLook, cableMode, cableSecondColour, portMark, setCableMode } from './wire-style';

const settingsFor = (standard: string, overrides: Record<string, unknown>): DiagramDefaults => {
	const { tracers, bands, tracerColors, ...colours } = overrides;
	return {
		...getDiagramDefaults(),
		wireColorStandard: standard as DiagramDefaults['wireColorStandard'],
		dcNegativeColor: 'yellow',
		portColorOverrides: colours as Record<string, string>,
		cableStyles: { ...(tracers ? { tracers } : {}), ...(bands ? { bands } : {}), ...(tracerColors ? { tracerColors } : {}) } as CableStyles
	};
};

describe('cable style', () => {
	it('matches reveal z for every port type, standard and setting', () => {
		const wrong: unknown[] = [];
		for (const { standard, overrideIndex, source, target, style } of fixture.styles) {
			const settings = settingsFor(standard, fixture.overrides[overrideIndex] as Record<string, unknown>);
			const kind = cableKind(undefined, { type: source }, { type: target });
			const look = cableLook(kind, source, target, settings);
			const { tracer, ...rest } = look;
			const ours = { ...rest, ...(tracer ? { tracer } : {}) } as Record<string, unknown>;
			if (ours['fade'] === 0) delete ours['fade'];
			if (JSON.stringify(Object.entries(ours).sort()) !== JSON.stringify(Object.entries(style).sort())) wrong.push({ standard, overrideIndex, source, target, ours, style });
		}
		expect(wrong).toEqual([]);
	});

	it('puts a tracer on solar conductors by default and nothing else', () => {
		const settings = settingsFor('nec', {});
		expect(cableLook('PV+', 'PV+', 'PV+', settings).tracer).toBe(true);
		expect(cableLook('PV-', 'PV-', 'PV-', settings).tracer).toBe(true);
		expect(cableLook('DC+', 'DC+', 'DC+', settings).tracer).toBe(false);
	});

	it('works out the automatic tracer colour', () => {
		for (const { hex, tracer } of fixture.tracerColours) expect(autoTracerColour(hex)).toBe(tracer);
	});

	it('places bands', () => {
		for (const { points, length, spans } of fixture.bands) {
			const ours = bandSpans(points, length);
			expect(ours.length).toBe(spans.length);
			ours.forEach((span, index) => span.forEach((point, at) => {
				const theirs = spans[index]?.[at];
				expect(point.x).toBeCloseTo(theirs?.x ?? NaN, 6);
				expect(point.y).toBeCloseTo(theirs?.y ?? NaN, 6);
			}));
		}
	});

	it('changes modes as the picker does', () => {
		for (const { kind, mode, colour, start, next, reads, second } of fixture.modes) {
			const ours = setCableMode(start as CableStyles, kind, mode as 'solid', colour ?? undefined);
			expect(ours).toEqual(next);
			expect(cableMode(kind, ours)).toBe(reads);
			expect(cableSecondColour(kind, ours) ?? null).toBe(second);
		}
	});
});

describe('cable layers in an export', () => {
	it('draws the same layers the canvas does', async () => {
		const part = (id: string, type: string, x: number) => ({ id, componentId: 'x', type: 'component', label: id, brand: 'generic', hasModels: false, shape: null, x, y: 0, width: 100, height: 60, data: {}, ports: [{ id: 'p', type, side: 'right', offset: 0.5 }] });
		const doc = {
			version: 1,
			nodes: [part('a', 'PV+', 0), part('b', 'PV+', 300), part('c', 'PE', 0), part('d', 'PE', 300)],
			wires: [
				{ id: 'solar', sourceNodeId: 'a', sourcePortId: 'p', targetNodeId: 'b', targetPortId: 'p', midpoints: [], routingMode: 'auto' },
				{ id: 'earth', sourceNodeId: 'c', sourcePortId: 'p', targetNodeId: 'd', targetPortId: 'p', midpoints: [], routingMode: 'auto' }
			]
		} as unknown as DiagramDoc;
		const scene = await buildDiagramScene(doc);
		const strokes = scene.items.flatMap((item) => (item.kind === 'path' && item.layer.startsWith('WF-WIRE') ? [item.stroke?.color] : []));
		const solar = cableLayers(cableLook('PV+', 'PV+', 'PV+', getDiagramDefaults()), cableLook('PV+', 'PV+', 'PV+', getDiagramDefaults()).color, 2).map((layer) => layer.color);
		expect(strokes).toEqual(expect.arrayContaining(solar));
		expect(strokes.length).toBeGreaterThanOrEqual(5);
	});
});

describe('cable layers', () => {
	it('draws edge, body, stripe for IEC earth, and body and tracer for solar', () => {
		const earth = cableLayers(cableLook('EARTH', 'PE', 'PE', settingsFor('iec', {})), 'hsl(52 95% 52%)', 3);
		expect(earth.map((layer) => layer.width)).toEqual([4.2, 3, 3 * 0.55]);
		const solar = cableLayers(cableLook('PV+', 'PV+', 'PV+', settingsFor('iec', {})), '#ff0000', 5);
		expect(solar.map((layer) => layer.width)).toEqual([5, 5 * 0.36]);
		expect(solar[1]?.color).toBe('#ffc1b3');
	});

	it('marks a port with its tracer and turns bands across it', () => {
		const settings = settingsFor('iec', {});
		expect(portMark('DC+', false, 'left', 0, 0, 5, 2, settings)).toBeNull();
		expect(portMark('PE', false, 'left', 0, 0, 5, 2, settings)).toBeNull();
		const tracer = portMark('PV+', false, 'left', 10, 10, 5, 2, settings);
		expect(tracer?.y1).toBe(10);
		const banded = portMark('DC+', false, 'left', 10, 10, 5, 2, { ...settings, cableStyles: { bands: { 'DC+': '#123456' } } });
		expect(banded?.x1).toBe(10);
		expect(banded?.color).toBe('#123456');
	});
});
