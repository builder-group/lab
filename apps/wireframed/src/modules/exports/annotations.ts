import { annotationStyle, layoutText, lineArrows, lineEnds, trianglePoints, withAlpha, zoneChip } from '@/modules/diagram/nodeText';
import type { DiagramNode } from '@/modules/diagram/types';
import { LAYERS, rectPath, type Matrix, type SceneItem, type Stroke } from './scene';

// How each annotation type draws. Matches NodeBody in DiagramCanvas.tsx.
//
// To extend one: read the new field in `shapeStyle` (fill, opacity, stroke, dash) so every shape
// gets it, or change that type's drawer (line endpoints and arrows, rich text as several text
// items, zones). A drawer returns primitives in world units and never knows the output format,
// so what it draws reaches SVG, PNG, PDF and DXF alike.

const MUTED = 'hsl(215 15% 45%)';
const RECT_RADIUS = 6;

export interface DrawContext {
	/** The node's turn and flip, for drawers to pass on to their items. */
	transform?: Matrix;
}

function placed<Item extends SceneItem>(item: Item, context: DrawContext): Item {
	return {
		...item,
		...(context.transform ? { transform: context.transform } : {})
	};
}

export type AnnotationDrawer = (node: DiagramNode, context: DrawContext) => SceneItem[];

function drawnStyle(node: DiagramNode): { fill?: string; stroke?: Stroke; opacity?: number } {
	const style = annotationStyle(node);
	return {
		...(style.fill ? { fill: style.fill } : {}),
		...(style.stroke ? { stroke: { color: style.stroke, width: style.strokeWidth, ...(style.dash ? { dash: style.dash } : {}) } } : {}),
		...(style.opacity < 1 ? { opacity: style.opacity } : {})
	};
}

export const ANNOTATION_DRAWERS: Record<string, AnnotationDrawer> = {
	rect(node, context) {
		const { fill, stroke, opacity } = drawnStyle(node);
		const shared = opacity === undefined ? {} : { opacity };
		// The corners are rounded, except that a dashed outline runs square around the fill.
		if (stroke?.dash) {
			return [
				placed(rectPath(LAYERS.shapes, node, { ...(fill ? { fill } : {}), radius: RECT_RADIUS, ...shared }), context),
				placed(rectPath(LAYERS.shapes, node, { stroke, ...shared }), context)
			];
		}
		return [placed(rectPath(LAYERS.shapes, node, { ...(fill ? { fill } : {}), ...(stroke ? { stroke } : {}), radius: RECT_RADIUS, ...shared }), context)];
	},
	area(node, context) {
		const style = annotationStyle(node);
		const items: SceneItem[] = [
			placed(
				rectPath(LAYERS.zones, node, {
					...(style.fill ? { fill: withAlpha(style.fill, style.fillOpacity) } : {}),
					...(style.stroke ? { stroke: { color: style.stroke, width: style.strokeWidth, ...(style.dash ? { dash: style.dash } : {}) } } : {}),
					radius: 6
				}),
				context
			)
		];
		const chip = zoneChip(node);
		if (chip) {
			// Its backing goes with the shapes, so a CAD user freezing zone labels keeps only the words.
			items.push(placed(rectPath(LAYERS.shapes, chip, { fill: chip.color, radius: 3, opacity: 0.92 }), context));
			items.push(placed({ kind: 'text', layer: LAYERS.zoneLabels, x: chip.x + 6, y: chip.y + chip.height / 2 + chip.size * 0.35, text: chip.text, size: chip.size, weight: 600, color: '#ffffff' }, context));
		}
		return items;
	},
	circle(node, context) {
		const { fill, stroke, opacity } = drawnStyle(node);
		return [
			placed(
				{
					kind: 'ellipse',
					layer: LAYERS.shapes,
					cx: node.x + node.width / 2,
					cy: node.y + node.height / 2,
					rx: node.width / 2,
					ry: node.height / 2,
					...(fill ? { fill } : {}),
					...(stroke ? { stroke } : {}),
					...(opacity === undefined ? {} : { opacity })
				},
				context
			)
		];
	},
	triangle(node, context) {
		const { fill, stroke, opacity } = drawnStyle(node);
		const { x, y, width, height } = node;
		return [
			placed(
				{
					kind: 'path',
					layer: LAYERS.shapes,
					subpaths: [
						{
							points: trianglePoints(x, y, width, height),
							closed: true
						}
					],
					...(fill ? { fill } : {}),
					...(stroke ? { stroke } : {}),
					...(opacity === undefined ? {} : { opacity })
				},
				context
			)
		];
	},
	line(node, context) {
		const { stroke, opacity } = drawnStyle(node);
		const { start, end } = lineEnds(node);
		const shared = opacity === undefined ? {} : { opacity };
		return [
			placed({ kind: 'path', layer: LAYERS.shapes, subpaths: [{ points: [start, end], closed: false }], ...(stroke ? { stroke } : {}), ...shared }, context),
			...lineArrows(node).map((points) => placed({ kind: 'path' as const, layer: LAYERS.shapes, subpaths: [{ points, closed: true }], ...(stroke ? { fill: stroke.color } : {}), ...shared }, context))
		];
	},
	text(node, context) {
		const { runs, size, color } = layoutText(node);
		return runs.map((run) =>
			placed(
				{
					kind: 'text' as const,
					layer: LAYERS.text,
					x: run.x,
					y: run.y,
					text: run.text,
					size,
					color,
					mono: true,
					...(run.bold ? { weight: 700 } : {}),
					...(run.italic ? { italic: true } : {}),
					...(run.underline ? { underline: true } : {})
				},
				context
			)
		);
	},
	// The canvas also prompts "Choose a picture" here. That's for the person editing, not the page.
	image(node, context) {
		return [
			placed(
				rectPath(LAYERS.images, node, {
					fill: 'hsl(210 15% 96%)',
					stroke: { color: MUTED, width: 1.5, dash: [6, 4] }
				}),
				context
			)
		];
	}
};

export const isAnnotation = (node: DiagramNode): boolean => Object.hasOwn(ANNOTATION_DRAWERS, node.type);

