import { MONO_FONT_STACK } from '@/modules/diagram/nodeText';
import { drawnItems } from './drawing';
import { parseColor, type Matrix, type Scene, type SceneItem, type Stroke, type Subpath } from './scene';

export const FONT_STACK = '"IBM Plex Sans", system-ui, -apple-system, "Helvetica Neue", Arial, sans-serif';

const escapeXml = (value: string): string =>
	value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

const round = (value: number): number => Math.round(value * 1000) / 1000;

const pathData = (subpaths: Subpath[]): string =>
	subpaths
		.map(({ points, closed }) => {
			const steps = points.map((point, index) => `${index === 0 ? 'M' : 'L'}${round(point.x)} ${round(point.y)}`);
			return steps.join(' ') + (closed ? ' Z' : '');
		})
		.join(' ');

function strokeAttributes(stroke: Stroke | undefined): string {
	if (!stroke) return ' stroke="none"';
	const { color, width, dash, cap, join } = stroke;
	return [
		` stroke="${escapeXml(color)}" stroke-width="${round(width)}"`,
		dash?.length ? ` stroke-dasharray="${dash.join(' ')}"` : '',
		cap ? ` stroke-linecap="${cap}"` : '',
		join ? ` stroke-linejoin="${join}"` : ''
	].join('');
}

const transformAttribute = (matrix: Matrix | undefined): string =>
	matrix ? ` transform="matrix(${matrix.map(round).join(' ')})"` : '';

const opacityAttribute = (opacity: number | undefined): string => (opacity === undefined ? '' : ` opacity="${round(opacity)}"`);

function itemSvg(item: SceneItem, gridId: string): string {
	const common = transformAttribute(item.transform) + opacityAttribute(item.opacity);
	switch (item.kind) {
		case 'path':
			return `<path d="${pathData(item.subpaths)}" fill="${escapeXml(item.fill ?? 'none')}"${strokeAttributes(item.stroke)}${common}/>`;
		case 'ellipse':
			return `<ellipse cx="${round(item.cx)}" cy="${round(item.cy)}" rx="${round(item.rx)}" ry="${round(item.ry)}" fill="${escapeXml(item.fill ?? 'none')}"${strokeAttributes(item.stroke)}${common}/>`;
		case 'text': {
			const halo = item.halo
				? ` stroke="${escapeXml(item.halo.color)}" stroke-width="${item.halo.width}" paint-order="stroke"`
				: '';
			const weight = `${item.weight ? ` font-weight="${item.weight}"` : ''}${item.italic ? ' font-style="italic"' : ''}${item.underline ? ' text-decoration="underline"' : ''}`;
			const anchor = item.anchor && item.anchor !== 'start' ? ` text-anchor="${item.anchor}"` : '';
			return `<text x="${round(item.x)}" y="${round(item.y)}"${item.mono ? ' xml:space="preserve"' : ''} font-family="${escapeXml(item.mono ? MONO_FONT_STACK : FONT_STACK)}" font-size="${round(item.size)}"${weight}${anchor} fill="${escapeXml(item.color)}"${halo}${common}>${escapeXml(item.text)}</text>`;
		}
		case 'image': {
			const aspect = item.fit === 'meet' ? 'xMidYMid meet' : 'none';
			return `<image href="${escapeXml(item.href)}" x="${round(item.x)}" y="${round(item.y)}" width="${round(item.width)}" height="${round(item.height)}" preserveAspectRatio="${aspect}"${common}/>`;
		}
		case 'grid':
			return `<rect x="-100000" y="-100000" width="200000" height="200000" fill="url(#${gridId})"/>`;
	}
}

export const sceneItemsSvg = (items: SceneItem[], gridId = 'grid'): string => items.map((item) => itemSvg(item, gridId)).join('');

export interface SceneSvgOptions {
	/** How big the file says it is, in px or mm, when it isn't its own size in units. */
	displaySize?: { width: string; height: string };
}

/** A self-contained file, with artwork inlined so it opens anywhere. */
const OPACITY_ATTRIBUTES: Record<string, string> = { fill: 'fill-opacity', stroke: 'stroke-opacity', 'stop-color': 'stop-opacity' };
const hexPair = (value: number): string => Math.round(value).toString(16).padStart(2, '0');

/** Hex colours for a file others will open. Older Inkscape and Illustrator don't read `hsl(0 0% 20% / 0.5)`. */
export function withPlainColours(svg: string): string {
	return svg.replace(/<[^>]+>/g, (tag) =>
		tag.replace(/([\w-]+)="(hsla?\([^"]*\))"/g, (whole, attribute: string, value: string) => {
			const colour = parseColor(value);
			if (!colour) return whole;
			const hex = `#${hexPair(colour.r)}${hexPair(colour.g)}${hexPair(colour.b)}`;
			const opacity = OPACITY_ATTRIBUTES[attribute];
			return colour.a < 1 && opacity && !tag.includes(`${opacity}=`) ? `${attribute}="${hex}" ${opacity}="${colour.a}"` : `${attribute}="${hex}"`;
		})
	);
}

export function sceneToSvg(scene: Scene, options: SceneSvgOptions = {}): string {
	const { x, y, width, height } = scene.bounds;
	const items = drawnItems(scene);
	const grid = items.find((item) => item.kind === 'grid');
	const defs =
		grid?.kind === 'grid'
			? `<defs><pattern id="grid" width="${grid.spacing}" height="${grid.spacing}" patternUnits="userSpaceOnUse"><circle cx="${grid.radius}" cy="${grid.radius}" r="${grid.radius}" fill="${escapeXml(grid.color)}"/></pattern></defs>`
			: '';
	const shownWidth = options.displaySize?.width ?? String(Math.ceil(width));
	const shownHeight = options.displaySize?.height ?? String(Math.ceil(height));
	return `<svg xmlns="http://www.w3.org/2000/svg" width="${shownWidth}" height="${shownHeight}" viewBox="${round(x)} ${round(y)} ${round(width)} ${round(height)}">${defs}${sceneItemsSvg(items)}</svg>`;
}
