import { describe, expect, it } from 'vitest';
import type { TCore } from '@/environment/core';
import { previewTexts, type TPreviewMeasure } from './preview-text';

const measure: TPreviewMeasure = (text, _font, size) => text.length * size * 0.5;

function projectWith(notes: TCore.Project['notes']): TCore.Project {
	const definition = { id: 'p', name: 'Battery', brand: null, model: null, category: null, links: [], unit: 'piece', body: { width: { value: 400, unit: 'mm', source: null }, height: { value: 200, unit: 'mm', source: null }, depth: null }, art: null, artSvg: null, image: null, referenceImage: null, ports: [], behaviours: [], material: null, price: null, priceHistory: [], sources: {} } as unknown as TCore.PartDefinition;
	return {
		canvases: [{ id: 'c', name: 'C', kind: 'connections' }],
		parts: { p: { definition } },
		placements: { a: { canvasId: 'c', partId: 'p', x: 100, y: 200, rotation: 0, frameId: null, groupId: null, label: null, order: 0 } },
		runs: {},
		joints: {},
		frames: { f: { canvasId: 'c', name: 'Power Storage', x: 0, y: 0, width: 1000, height: 800, parentId: null } },
		groups: {},
		notes,
		scenario: { on: [] }
	} as unknown as TCore.Project;
}

const VIEW = { x: -50, y: -50, width: 1200, height: 900 };

describe('previewTexts', () => {
	it('should write the words the board shows, in millimetres', () => {
		const texts = previewTexts(projectWith({}), 'c', VIEW, 1, measure);
		const frame = texts.find((text) => text.font === 'frame');
		expect(frame?.text).toBe('Power Storage');
		const name = texts.find((text) => text.font === 'name');
		expect(name?.text).toBe('Battery');
		expect(name?.size).toBe(11);
		expect(name?.y).toBeLessThan(200);
	});

	it('should scale with the zoom, so text keeps its size on screen', () => {
		const texts = previewTexts(projectWith({}), 'c', VIEW, 0.5, measure);
		expect(texts.find((text) => text.font === 'name')?.size).toBe(22);
	});

	it('should wrap a note and hide it where the window hides it', () => {
		const note = { canvasId: 'c', x: 500, y: 300, text: `first line\n${'word '.repeat(60).trim()}` };
		const near = previewTexts(projectWith({ n: note }), 'c', VIEW, 1, measure).filter((text) => text.font === 'note');
		expect(near[0]?.text).toBe('first line');
		expect(near.length).toBeGreaterThan(2);
		expect(previewTexts(projectWith({ n: note }), 'c', VIEW, 0.2, measure).filter((text) => text.font === 'note')).toEqual([]);
	});
});
