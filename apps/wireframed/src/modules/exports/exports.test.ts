import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { DiagramDoc, DiagramNode, Rect } from '@/modules/diagram/types';
import { ANNOTATION_DRAWERS } from './annotations';
import { buildDiagramScene, drawingBounds, wireSizeTag } from './drawing';
import { clipPolyline, dxfLayerName, nearestAci, sceneToDxf } from './dxf';
import { defaultFrame, fitView, reshapeFrame, resizeFrame, zoomAbout } from './frame';
import { largestPrintableSheet, orientedSize, PAPER_SHAPES, SHEETS, shapeAspect, sheetsOfShape } from './paper';
import { DESKTOP_LIMITS, estimatedSize, MOBILE_LIMITS, rasterPlan, sheetFitsAtPrintDensity, tileGrid } from './raster';
import { withSheetFurniture } from './render';
import { applyMatrix, itemBounds, LAYERS, multiply, parseColor, rotation, translation, type Scene, type SceneItem } from './scene';
import { sceneToSvg } from './svg-writer';
import { flattenPathData, traceShape } from './svg-trace';
import { titleBlockBox, titleBlockItems, titleBlockRows, titleBlockShare, type TitleBlockInput } from './title-block';
import reference from './export-cases.json';

const shapesDir = path.resolve(import.meta.dirname, '../../../public/shapes');
const loadArtwork = (shape: string): Promise<string> => Promise.resolve(fs.readFileSync(path.join(shapesDir, `${shape}.svg`), 'utf8'));

const annotation = (type: string, overrides: Partial<DiagramNode> = {}): DiagramNode => ({
	id: type,
	componentId: type,
	type,
	label: type,
	brand: '',
	hasModels: false,
	shape: null,
	ports: [],
	data: {},
	x: 100,
	y: 200,
	width: 80,
	height: 40,
	...overrides
});

const docOf = (nodes: DiagramNode[], extra: Partial<DiagramDoc> = {}): DiagramDoc => ({ version: 1, nodes, wires: [], ...extra });

async function sceneOf(nodes: DiagramNode[], bounds?: Rect): Promise<Scene> {
	return buildDiagramScene(docOf(nodes), { loadArtwork, ...(bounds ? { bounds } : {}) });
}

const layerItems = (scene: Scene, layer: string): SceneItem[] => scene.items.filter((item) => item.layer === layer);

describe('annotations', () => {
	it('has a drawer for every annotation type', () => {
		expect(Object.keys(ANNOTATION_DRAWERS).sort()).toEqual(['area', 'circle', 'image', 'line', 'rect', 'text', 'triangle']);
	});

	it('draws each one as its own shape, not a rounded rectangle', async () => {
		const svg = (node: DiagramNode): Promise<string> => sceneOf([node]).then(sceneToSvg);
		expect(await svg(annotation('circle'))).toContain('<ellipse cx="140" cy="220" rx="40" ry="20"');
		expect(await svg(annotation('triangle'))).toMatch(/M\d+(\.\d+)? \d+(\.\d+)? L.* Z/);
		expect(await svg(annotation('triangle'))).not.toContain('M140 200 L180 240 L100 240 Z');
		expect(await svg(annotation('line'))).toContain('d="M100 220 L180 220"');
		// A rectangle has corners of radius 6, and a dashed outline runs square around that fill.
		const rect = await svg(annotation('rect'));
		expect(rect).toContain('M174 200');
		expect(rect).not.toContain('M100 200 L180 200 L180 240 L100 240 Z');
		expect(await svg(annotation('rect', { data: { strokeStyle: 'dashed' } }))).toContain('M100 200 L180 200 L180 240 L100 240 Z');
		const area = await svg(annotation('area'));
		expect(area).toContain('stroke-dasharray="6 4"');
		expect(area).toContain('fill="hsl(214 20% 88% / 0.25)"');
		expect(await svg(annotation('image'))).toContain('stroke-dasharray="6 4"');
	});

	it('draws text as text at the size it was set to, without a label under it', async () => {
		const scene = await sceneOf([annotation('text', { label: 'Mind the gap', width: 200, data: { fontSize: 20 } })]);
		const texts = scene.items.filter((item) => item.kind === 'text');
		expect(texts).toHaveLength(1);
		// Padded and centred in the box (see text-layout-cases.json).
		expect(texts[0]).toMatchObject({ text: 'Mind the gap', size: 20, x: 108, layer: LAYERS.text });
		expect((texts[0] as { y: number }).y).toBeCloseTo(226.9, 5);
	});

	it('wraps text to the box in exports', async () => {
		const scene = await sceneOf([annotation('text', { label: 'Mind the gap', data: { fontSize: 20 } })]);
		expect(scene.items.filter((item) => item.kind === 'text').map((item) => (item as { text: string }).text)).toEqual(['Mind', 'the', 'gap']);
	});

	it('lays rich text out in monospace, side by side, keeping the spaces between runs', async () => {
		const scene = await sceneOf([annotation('text', { label: 'One <b>two</b> three', width: 200, data: { fontSize: 10 } })]);
		const texts = scene.items.filter((item) => item.kind === 'text');
		expect(texts.map((item) => [item.text, item.x, item.mono])).toEqual([
			['One ', 108, true],
			['two', 132, true],
			[' three', 150, true]
		]);
		expect(sceneToSvg(scene)).toContain('xml:space="preserve"');
	});

	it('draws a custom image on a component in its place', async () => {
		const href = 'data:image/png;base64,AA==';
		const scene = await sceneOf([annotation('custom-component', { data: { customImage: href } })]);
		expect(scene.items.filter((item) => item.kind === 'image')).toMatchObject([{ href, fit: 'meet' }]);
	});

	it('shows a chosen picture, fitted without stretching', async () => {
		const scene = await sceneOf([annotation('image', { data: { imageData: 'data:image/png;base64,AA==' } })]);
		expect(layerItems(scene, LAYERS.images)[0]).toMatchObject({ kind: 'image', href: 'data:image/png;base64,AA==', fit: 'meet' });
		expect(sceneToSvg(scene)).toContain('preserveAspectRatio="xMidYMid meet"');
	});

	it('turns shapes with the node', async () => {
		const scene = await sceneOf([annotation('line', { data: { rotation: 90 } })]);
		const [line] = layerItems(scene, LAYERS.shapes);
		expect(line?.transform).toBeDefined();
		const start = applyMatrix(line?.transform as never, { x: 100, y: 220 });
		expect(start.x).toBeCloseTo(140);
		expect(start.y).toBeCloseTo(180);
	});

	it('keeps zones on their own layers', async () => {
		const scene = await sceneOf([annotation('area', { label: 'Garage' })]);
		expect(layerItems(scene, LAYERS.zones)).toHaveLength(1);
		expect(layerItems(scene, LAYERS.zoneLabels)[0]).toMatchObject({ text: 'Garage' });
	});
});

describe('drawing', () => {
	const part = (overrides: Partial<DiagramNode> = {}): DiagramNode =>
		annotation('component', { componentId: 'x', label: 'Battery bank main', shape: null, ...overrides });

	it('draws a part without artwork as a box with its name, as the canvas does', async () => {
		const scene = await sceneOf([part({ width: 60 })]);
		const texts = scene.items.flatMap((item) => (item.kind === 'text' ? [item.text] : []));
		expect(texts).toEqual(['Battery', 'bank', 'main', 'Battery bank main']);
	});

	it('uses a clear error when artwork is missing, instead of a blank part', async () => {
		const missing = docOf([part({ shape: 'nope' })]);
		await expect(buildDiagramScene(missing, { loadArtwork: () => Promise.reject(new Error('404')) })).rejects.toThrow(/nope/);
	});

	it('names cable layers by size', () => {
		expect(wireSizeTag(2.5, 'mm2')).toBe('2_5mm2');
		expect(wireSizeTag(16, 'mm2')).toBe('16mm2');
		expect(wireSizeTag(10, 'AWG')).toBe('10AWG');
		expect(wireSizeTag(undefined, undefined)).toBeNull();
		expect(LAYERS.wire(null)).toBe('WF-WIRE');
	});

	it('includes the grid and canvas colour only when asked', async () => {
		const plain = await buildDiagramScene(docOf([part()]), { loadArtwork });
		const gridded = await buildDiagramScene(docOf([part()]), { loadArtwork, includeGrid: true });
		expect(plain.items.some((item) => item.kind === 'grid')).toBe(false);
		expect(gridded.items.some((item) => item.kind === 'grid')).toBe(true);
		expect(sceneToSvg(gridded)).toContain('<pattern id="grid"');
		expect(sceneToSvg(plain)).not.toContain('pattern');
	});

	it('leaves CAD-only outlines out of what is drawn', async () => {
		const [shape] = fs.readdirSync(shapesDir);
		const scene = await sceneOf([part({ shape: (shape as string).replace('.svg', '') })]);
		expect(layerItems(scene, LAYERS.componentOutline)).toHaveLength(1);
		expect(sceneToSvg(scene).match(/<image /g)).toHaveLength(1);
	});

	it('sizes the file to the frame it was given', async () => {
		const scene = await sceneOf([part()], { x: 0, y: 0, width: 500, height: 250 });
		expect(sceneToSvg(scene)).toContain('viewBox="0 0 500 250"');
		expect(sceneToSvg(scene)).toContain('width="500" height="250"');
		expect(sceneToSvg(scene, { displaySize: { width: '297mm', height: '210mm' } })).toContain('width="297mm"');
	});
});

describe('raster plan', () => {
	const budgets = { desktop: DESKTOP_LIMITS, mobile: MOBILE_LIMITS };

	it.each(reference.rasterCases.map((entry, index) => [index, entry] as const))('gives the expected size for case %i', (_, entry) => {
		const plan = rasterPlan({
			bounds: entry.bounds,
			format: entry.format as 'pdf' | 'png',
			limits: budgets[entry.limits as keyof typeof budgets],
			...('pageWmm' in entry ? { pageWidthMm: entry.pageWmm as number } : {}),
			...('targetLongPx' in entry ? { targetLongPx: entry.targetLongPx as number } : {})
		});
		expect({ width: plan.width, height: plan.height, clamped: plan.clamped, cols: plan.cols, rows: plan.rows }).toEqual(entry.expected);
	});

	it('reaches A0 at 300 DPI in tiles no browser would refuse', () => {
		const a0 = SHEETS.find((sheet) => sheet.id === 'a0');
		const plan = rasterPlan({ bounds: { width: 1189, height: 841 }, format: 'pdf', pageWidthMm: orientedSize(a0 as never, 'landscape').widthMm, limits: DESKTOP_LIMITS });
		expect(plan.clamped).toBe(false);
		expect(plan.width).toBe(14043);
		expect(plan.tiles.length).toBeGreaterThan(1);
		for (const tile of plan.tiles) {
			expect(tile.w * tile.h).toBeLessThanOrEqual(DESKTOP_LIMITS.tileMaxPixels);
			expect(Math.max(tile.w, tile.h)).toBeLessThanOrEqual(8192);
		}
		expect(plan.tiles.reduce((sum, tile) => sum + tile.w * tile.h, 0)).toBe(plan.width * plan.height);
	});

	it('steps down on a small device, and says so', () => {
		const plan = rasterPlan({ bounds: { width: 1189, height: 841 }, format: 'png', pageWidthMm: 1189, limits: MOBILE_LIMITS });
		expect(plan.clamped).toBe(true);
		expect(Math.max(plan.width, plan.height)).toBeLessThanOrEqual(MOBILE_LIMITS.maxPngEdge);
		expect(plan.width * plan.height).toBeLessThanOrEqual(MOBILE_LIMITS.maxPngPixels);
	});

	it('splits tiles without gaps or overlaps', () => {
		const { cols, rows, tiles } = tileGrid(20000, 9000, 8192, 24_000_000);
		expect(tiles).toHaveLength(cols * rows);
		expect(tiles.reduce((sum, tile) => sum + tile.w * tile.h, 0)).toBe(20000 * 9000);
	});

	it('gives a size estimate in the unit that reads best', () => {
		expect(estimatedSize({ width: 1000, height: 1000 })).toBe('~220 KB');
		expect(estimatedSize({ width: 4000, height: 3000 })).toBe('~2.6 MB');
	});
});

describe('paper', () => {
	it('has every sheet', () => {
		expect(sheetsOfShape('iso-a').map((sheet) => sheet.id)).toEqual(['a5', 'a4', 'a3', 'a2', 'a1', 'a0']);
		expect(sheetsOfShape('letter').map((sheet) => sheet.id)).toEqual(['letter', 'ansi-c', 'ansi-e']);
		expect(sheetsOfShape('tabloid').map((sheet) => sheet.id)).toEqual(['tabloid', 'ansi-d']);
		expect(sheetsOfShape('legal').map((sheet) => sheet.id)).toEqual(['legal']);
		expect(PAPER_SHAPES.map((shape) => shape.id)).toContain('square');
	});

	it('turns a shape for orientation', () => {
		expect(shapeAspect('iso-a', 'landscape')).toBeCloseTo(Math.SQRT2);
		expect(shapeAspect('iso-a', 'portrait')).toBeCloseTo(1 / Math.SQRT2);
		expect(orientedSize({ widthMm: 297, heightMm: 420 }, 'landscape')).toEqual({ widthMm: 420, heightMm: 297 });
	});

	it('knows the largest sheet a device can print at full density', () => {
		expect(sheetFitsAtPrintDensity(841 - 20, 841 / 1189, 'pdf', DESKTOP_LIMITS)).toBe(true);
		expect(largestPrintableSheet('iso-a', 'pdf', DESKTOP_LIMITS)?.id).toBe('a0');
		expect(largestPrintableSheet('iso-a', 'pdf', MOBILE_LIMITS)?.id).toBe('a3');
		expect(largestPrintableSheet('iso-a', 'png', MOBILE_LIMITS)?.id).toBe('a4');
	});
});

describe('title block', () => {
	const frame: Rect = { x: 0, y: 0, width: 1000, height: 700 };
	const input = (titleBlock: TitleBlockInput['titleBlock'], company: TitleBlockInput['company'] = null): TitleBlockInput => ({
		name: 'Van',
		titleBlock,
		company,
		date: new Date(2026, 10, 5)
	});
	const words = (items: SceneItem[]): string[] => items.flatMap((item) => (item.kind === 'text' ? [item.text] : []));

	it('lists client, approver and custom fields', () => {
		const rows = titleBlockRows(
			{ name: 'Van', titleBlock: { client: 'Smith', approvedBy: 'CD', customFields: [{ label: 'Site', value: 'Bristol' }, { label: '', value: ' ' }] } },
			new Date(2026, 10, 5)
		);
		expect(rows).toEqual([
			['Client', 'Smith'],
			['Drawing', 'Van'],
			['Date', '5 Nov 2026'],
			['Approved by', 'CD'],
			['Site', 'Bristol']
		]);
	});

	it('places the block where asked', () => {
		const bottomRight = titleBlockBox(input({ position: 'bottom-right', heightFraction: 0.2, widthFraction: 0.5 }), frame);
		expect(bottomRight).toEqual({ x: 500, y: 560, width: 500, height: 140 });
		const bottomCentre = titleBlockBox(input({ position: 'bottom-center', heightFraction: 0.2, widthFraction: 0.5 }), frame);
		expect(bottomCentre.x).toBe(250);
		const topCentre = titleBlockBox(input({ position: 'top-center', heightFraction: 0.2, widthFraction: 0.5 }), frame);
		expect(topCentre.y).toBe(0);
	});

	it('keeps resizing within its limits', () => {
		expect(titleBlockBox(input({ position: 'bottom-right', heightFraction: 0.9, widthFraction: 1 }), frame).height).toBe(350);
		const small = titleBlockBox(input({ position: 'bottom-right', heightFraction: 0.01, widthFraction: 0.01 }), frame);
		expect(small.height).toBeCloseTo(56);
		expect(small.width).toBeCloseTo(200);
	});

	it('runs a strip the full width of the sheet, along the bottom', () => {
		const box = titleBlockBox(input({ project: 'P', drawnBy: 'A', checkedBy: 'B', drawingNumber: 'C', revision: 'D' }), frame);
		expect(box.width).toBe(1000);
		expect(box.y + box.height).toBe(700);
		expect(box.height).toBeCloseTo(52);
	});

	it('draws the block with every field, upper-casing labels', () => {
		const items = titleBlockItems(
			input(
				{
					position: 'bottom-right',
					heightFraction: 0.3,
					client: 'Smith',
					project: 'Camper',
					jobReference: 'J-1',
					drawingNumber: 'DN-1',
					drawnBy: 'AB',
					checkedBy: 'CD',
					approvedBy: 'EF',
					revision: 'C',
					notes: '48 V DC',
					customFields: [{ label: 'Site', value: 'Bristol' }]
				},
				{ name: 'Sparks Ltd', email: 'hi@sparks.test', logo: 'data:image/png;base64,AA==' }
			),
			frame
		);
		const text = words(items);
		for (const expected of ['DRAWN BY', 'CHECKED BY', 'DATE', 'REV', 'CLIENT', 'PROJECT', 'REF', 'DRAWING NO.', 'NOTES / SYSTEM', 'SITE', 'Smith', 'Camper', 'J-1', 'DN-1', 'AB', 'CD', 'C', '48 V DC', 'Bristol', 'Sparks Ltd', 'hi@sparks.test', 'APPROVED: EF', '5 Nov 2026', 'Van']) {
			expect(text).toContain(expected);
		}
		expect(items.some((item) => item.kind === 'image')).toBe(true);
		for (const item of items) expect(item.layer).toBe(LAYERS.titleBlock);
	});

	it('takes up to eight custom fields, two to a row', () => {
		const customFields = Array.from({ length: 8 }, (_, index) => ({ label: `F${index}`, value: `V${index}` }));
		const text = words(titleBlockItems(input({ position: 'bottom-center', customFields }), frame));
		for (let index = 0; index < 8; index++) expect(text).toContain(`V${index}`);
	});

	it('reports how much of the sheet it takes, so a frame can leave it room', () => {
		expect(titleBlockShare(input({ position: 'bottom-right', heightFraction: 0.2 }), 1.4)).toBe(0.2);
		const share = titleBlockShare(input({}), 1.4);
		expect(share).toBeGreaterThan(0);
		expect(share).toBeLessThan(0.2);
	});

	it('adds the logo behind the drawing and the block over it', async () => {
		const scene = await sceneOf([annotation('rect')]);
		const titled = withSheetFurniture(scene, {
			name: 'Van',
			titleBlock: { logoWatermark: true, watermarkOpacity: 0.2 },
			company: { logo: 'data:image/png;base64,AA==' }
		});
		const layers = titled.items.map((item) => item.layer);
		expect(layers.indexOf(LAYERS.watermark)).toBeLessThan(layers.indexOf(LAYERS.shapes));
		expect(layers.lastIndexOf(LAYERS.titleBlock)).toBeGreaterThan(layers.indexOf(LAYERS.shapes));
		expect(titled.items.find((item) => item.layer === LAYERS.watermark)).toMatchObject({ opacity: 0.2, fit: 'meet' });
	});

	it('prints the watermark only when asked', async () => {
		const scene = await sceneOf([annotation('rect')]);
		const texts = (titleBlock: Record<string, unknown>) => withSheetFurniture(scene, { name: 'Van', titleBlock, company: null }).items.filter((item) => item.kind === 'text' && item.text === 'Built with Wireframed');
		expect(texts({})).toHaveLength(0);
		expect(texts({ showWatermark: true })).toHaveLength(1);
	});

	it('adds nothing when there is no title block', async () => {
		const scene = await sceneOf([annotation('rect')]);
		expect(withSheetFurniture(scene, { name: 'Van', titleBlock: null, company: null })).toBe(scene);
	});
});

describe('shape tracing', () => {
	it('flattens every path command to points', () => {
		const paths = flattenPathData('M0 0 L10 0 H20 V10 C20 20 10 20 10 10 S0 0 0 5 Q0 8 2 8 T4 8 A2 2 0 0 1 8 8 Z m5 5 l1 1');
		expect(paths).toHaveLength(2);
		expect(paths[0]?.closed).toBe(true);
		const end = paths[0]?.points[paths[0].points.length - 1];
		expect(end?.x).toBeCloseTo(8);
		expect(end?.y).toBeCloseTo(8);
		expect(paths[1]?.points).toEqual([
			{ x: 5, y: 5 },
			{ x: 6, y: 6 }
		]);
	});

	it('stretches a shape to its box, through nested groups', () => {
		const source = '<svg viewBox="0 0 100 50"><g transform="scale(2)"><g transform="translate(1,1)"><rect x="0" y="0" width="10" height="10" fill="#111"/></g></g><defs><clipPath><rect x="0" y="0" width="1" height="1"/></clipPath></defs></svg>';
		const items = traceShape(source, { x: 10, y: 20, width: 200, height: 100 }, LAYERS.componentArt);
		expect(items).toHaveLength(1);
		const [item] = items;
		if (item?.kind !== 'path') throw new Error('expected a path');
		expect(item.subpaths[0]?.points[0]).toEqual({ x: 14, y: 24 });
		expect(item.subpaths[0]?.points[2]).toEqual({ x: 54, y: 64 });
	});

	it('reads text and every other element in the real catalogue', () => {
		for (const file of fs.readdirSync(shapesDir).slice(0, 200)) {
			const source = fs.readFileSync(path.join(shapesDir, file), 'utf8');
			const items = traceShape(source, { x: 0, y: 0, width: 100, height: 100 }, LAYERS.componentArt);
			expect(items.length, file).toBeGreaterThan(0);
			for (const item of items) {
				const box = itemBounds(item);
				expect(Number.isFinite(box?.x), file).toBe(true);
				expect(Number.isFinite(box?.width), file).toBe(true);
			}
		}
	});
});

describe('DXF', () => {
	const fileOf = (nodes: DiagramNode[], bounds?: Rect) => sceneOf(nodes, bounds).then((scene) => sceneToDxf(scene));
	const pairsOf = (dxf: string): [number, string][] => {
		const lines = dxf.split('\r\n');
		const pairs: [number, string][] = [];
		for (let index = 0; index + 1 < lines.length; index += 2) pairs.push([Number(lines[index]), lines[index + 1] as string]);
		return pairs;
	};
	const count = (dxf: string, entity: string): number => pairsOf(dxf).filter(([code, value]) => code === 0 && value === entity).length;

	it('is a complete R12 file in ASCII', async () => {
		const { dxf } = await fileOf([annotation('rect'), annotation('text', { label: 'Pièce ↔ 2.5mm²', width: 200 })]);
		expect(dxf.startsWith('  0\r\nSECTION\r\n  2\r\nHEADER\r\n  9\r\n$ACADVER\r\n  1\r\nAC1009')).toBe(true);
		expect(dxf.endsWith('  0\r\nEOF\r\n')).toBe(true);
		for (const name of ['TABLES', 'BLOCKS', 'ENTITIES']) expect(dxf).toContain(`${name}\r\n`);
		expect([...dxf].every((char) => (char.codePointAt(0) as number) < 128)).toBe(true);
		expect(dxf).toContain('Pi\\U+00E8ce \\U+2194 2.5mm\\U+00B2');
	});

	it('writes each shape as its own entity, on its own layer', async () => {
		const { dxf, layers } = await fileOf([annotation('rect'), annotation('line'), annotation('circle', { width: 40, height: 40 }), annotation('circle', { id: 'oval' }), annotation('text')]);
		expect(count(dxf, 'CIRCLE')).toBe(1);
		expect(count(dxf, 'POLYLINE')).toBe(3);
		expect(count(dxf, 'TEXT')).toBeGreaterThan(0);
		expect(count(dxf, 'VERTEX')).toBeGreaterThan(70);
		expect(count(dxf, 'SEQEND')).toBe(3);
		expect(layers).toContain('WF-SHAPES');
		expect(layers).toContain('WF-TEXT');
	});

	it('flips y so the drawing stands the right way up, starting at the origin', async () => {
		const { dxf } = await fileOf([annotation('line')], { x: 100, y: 200, width: 100, height: 40 });
		const vertices = pairsOf(dxf);
		const start = vertices.findIndex(([code, value]) => code === 0 && value === 'VERTEX');
		expect(vertices[start + 2]).toEqual([10, '0']);
		expect(vertices[start + 3]).toEqual([20, '20']);
	});

	it('leaves the white page out, and the outline layer off', async () => {
		const [shape] = fs.readdirSync(shapesDir);
		const { dxf, layers } = await fileOf([annotation('component', { shape: (shape as string).replace('.svg', '') })]);
		expect(dxf).not.toContain('WF-BACKGROUND');
		expect(layers).toContain('WF-COMPONENT-ART');
		const pairs = pairsOf(dxf);
		const entry = pairs.findIndex(([code, value]) => code === 2 && value === 'WF-COMPONENT-OUTLINE');
		expect(pairs[entry + 2]?.[0]).toBe(62);
		expect(Number(pairs[entry + 2]?.[1])).toBeLessThan(0);
	});

	it('marks a picture with a frame and cross, since R12 has no images', async () => {
		const { dxf } = await fileOf([annotation('image', { data: { imageData: 'data:image/png;base64,AA==' } })]);
		expect(count(dxf, 'POLYLINE')).toBe(3);
		expect(dxf).not.toContain('base64');
	});

	it('scales to millimetres on a sheet', async () => {
		const scene = await sceneOf([annotation('line')], { x: 100, y: 200, width: 100, height: 40 });
		const { dxf } = sceneToDxf(scene, { unitScale: 2 });
		const pairs = pairsOf(dxf);
		const start = pairs.findIndex(([code, value]) => code === 0 && value === 'VERTEX');
		expect(pairs[start + 3]).toEqual([20, '40']);
		expect(pairs.find(([code, value]) => code === 9 && value === '$EXTMAX')).toBeDefined();
	});

	it('uses names and colours R12 accepts', () => {
		expect(dxfLayerName('WF-WIRE-2_5mm2')).toBe('WF-WIRE-2_5MM2');
		expect(nearestAci('#ff0000')).toBe(1);
		expect(nearestAci('hsl(120 100% 50%)')).toBe(3);
		expect(nearestAci('#000000')).toBe(7);
		expect(nearestAci('white')).toBe(7);
	});

	it('clips lines to the frame', () => {
		const box = { x: 0, y: 0, width: 10, height: 10 };
		expect(
			clipPolyline(
				[
					{ x: -5, y: 5 },
					{ x: 5, y: 5 },
					{ x: 5, y: 20 }
				],
				false,
				box
			)
		).toEqual([
			{
				closed: false,
				points: [
					{ x: 0, y: 5 },
					{ x: 5, y: 5 },
					{ x: 5, y: 10 }
				]
			}
		]);
		expect(clipPolyline([{ x: 20, y: 20 }, { x: 30, y: 30 }], false, box)).toEqual([]);
	});

	it('leaves out what falls outside the region', async () => {
		const inside = annotation('text', { id: 'a', label: 'Inside' });
		const outside = annotation('text', { id: 'b', label: 'Outside', x: 5000, y: 5000 });
		const { dxf } = await fileOf([inside, outside], { x: 0, y: 0, width: 400, height: 400 });
		expect(dxf).toContain('Inside');
		expect(dxf).not.toContain('Outside');
	});

	it('draws a free line to its end point', async () => {
		const scene = await sceneOf([annotation('line', { data: { lineEndX: 50, lineEndY: 30 } })]);
		expect(sceneToSvg(scene)).toContain('d="M100 200 L150 230"');
	});

	it('frames a whole drawing by default', async () => {
		const doc = docOf([annotation('rect')]);
		const bounds = drawingBounds(doc);
		expect(bounds).toEqual({ x: 60, y: 160, width: 160, height: 120 });
	});
});

describe('region frame', () => {
	const drawing: Rect = { x: 100, y: 50, width: 1000, height: 500 };

	it('takes in the whole drawing at the paper shape', () => {
		const frame = defaultFrame(drawing, Math.SQRT2);
		expect(frame.width / frame.height).toBeCloseTo(Math.SQRT2);
		expect(frame.x).toBeLessThanOrEqual(drawing.x);
		expect(frame.x + frame.width).toBeGreaterThanOrEqual(drawing.x + drawing.width);
		expect(frame.y).toBeLessThanOrEqual(drawing.y);
		expect(frame.y + frame.height).toBeGreaterThanOrEqual(drawing.y + drawing.height);
	});

	it('leaves the title block room, so it covers nothing', () => {
		for (const ratio of [Math.SQRT2, 1 / Math.SQRT2, 1, null]) {
			const frame = defaultFrame(drawing, ratio, 0.2);
			expect(frame.y + frame.height * 0.8).toBeGreaterThanOrEqual(drawing.y + drawing.height - 1e-6);
			const onTop = defaultFrame(drawing, ratio, 0.2, true);
			expect(onTop.y + onTop.height * 0.2).toBeLessThanOrEqual(drawing.y + 1e-6);
		}
	});

	it('keeps the far corner still and holds the shape when resized', () => {
		const frame = { x: 0, y: 0, width: 300, height: 200 };
		const dragged = resizeFrame(frame, 'se', { x: 150, y: 0 }, 1.5);
		expect(dragged).toEqual({ x: 0, y: 0, width: 450, height: 300 });
		const fromTopLeft = resizeFrame(frame, 'nw', { x: -150, y: -100 }, 1.5);
		expect(fromTopLeft.x + fromTopLeft.width).toBe(300);
		expect(fromTopLeft.y + fromTopLeft.height).toBe(200);
		expect(fromTopLeft.width / fromTopLeft.height).toBeCloseTo(1.5);
	});

	it('moves one edge when there is no paper shape', () => {
		const frame = { x: 0, y: 0, width: 300, height: 200 };
		expect(resizeFrame(frame, 'e', { x: 50, y: 99 }, null)).toEqual({ x: 0, y: 0, width: 350, height: 200 });
		expect(resizeFrame(frame, 'n', { x: 99, y: 50 }, null)).toEqual({ x: 0, y: 50, width: 300, height: 150 });
		expect(resizeFrame(frame, 'w', { x: 1000, y: 0 }, null).width).toBe(40);
	});

	it('changes shape about its centre without losing anything', () => {
		const next = reshapeFrame({ x: 0, y: 0, width: 400, height: 200 }, 1);
		expect(next).toEqual({ x: 0, y: -100, width: 400, height: 400 });
	});

	it('fits a box in the view, and zooms about the pointer', () => {
		const view = fitView({ x: 100, y: 100, width: 1000, height: 500 }, { width: 564, height: 564 }, 32);
		expect(view.zoom).toBeCloseTo(0.5);
		expect(view.x + 100 * view.zoom).toBeCloseTo(32);
		const zoomed = zoomAbout({ x: 0, y: 0, zoom: 1 }, 2, { x: 100, y: 100 });
		expect(zoomed).toEqual({ x: -100, y: -100, zoom: 2 });
	});
});

describe('colour and matrices', () => {
	it('reads the colour forms the drawing uses', () => {
		expect(parseColor('#fff')).toEqual({ r: 255, g: 255, b: 255, a: 1 });
		expect(parseColor('hsl(0 100% 50%)')).toMatchObject({ r: 255, g: 0, b: 0 });
		expect(parseColor('hsl(214 20% 88% / 0.25)')?.a).toBeCloseTo(0.25);
		expect(parseColor('rgb(1, 2, 3)')).toEqual({ r: 1, g: 2, b: 3, a: 1 });
		expect(parseColor('nonsense')).toBeNull();
	});

	it('composes transforms in order', () => {
		const matrix = multiply(translation(10, 0), rotation(90));
		const point = applyMatrix(matrix, { x: 1, y: 0 });
		expect(point.x).toBeCloseTo(10);
		expect(point.y).toBeCloseTo(1);
	});
});
