import type { TCore } from '@/environment/core';
import type { TAgentRenderer, TBox } from './mcp-tools';
import { previewTexts, type TPreviewFont, type TPreviewText } from './preview-text';

const WORLD_SELECTOR = '[data-testid="canvas-world"]';
const MAX_HEIGHT_PX = 4096;
const INLINED_STYLES = ['fill', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-opacity', 'stroke-dasharray', 'stroke-linecap', 'stroke-linejoin', 'opacity', 'visibility', 'display', 'font-family', 'font-size', 'font-weight', 'text-anchor', 'dominant-baseline'];

/** The app's own rendering: the browser engine draws the same SVG the canvas shows */
export function createDomRenderer(): TAgentRenderer {
	return {
		rasterize,
		canvasSvg,
		measure: (text, font) => measureText(text, font, FONT_PIXELS[font])
	};
}

async function rasterize(svg: string, width: number): Promise<{ data: string; width: number; height: number }> {
	const document_ = new DOMParser().parseFromString(svg, 'image/svg+xml');
	const root = document_.documentElement;
	if (root.nodeName !== 'svg' || document_.querySelector('parsererror') != null) {
		throw new Error('It is not valid SVG');
	}
	const numbers = (root.getAttribute('viewBox') ?? '').split(/[\s,]+/).map(Number);
	const [, , viewWidth = 0, viewHeight = 0] = numbers;
	if (numbers.length !== 4 || !(viewWidth > 0) || !(viewHeight > 0)) {
		throw new Error('It has no usable viewBox');
	}
	const height = Math.min(Math.round((width * viewHeight) / viewWidth), MAX_HEIGHT_PX);
	// An image needs a size of its own to draw at this one, and a namespace to be read as SVG at all
	root.setAttribute('width', String(width));
	root.setAttribute('height', String(height));
	root.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
	const text = new XMLSerializer().serializeToString(root);

	const image = new Image();
	image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`;
	await image.decode();

	const canvas = document.createElement('canvas');
	canvas.width = width;
	canvas.height = height;
	const context = canvas.getContext('2d');
	if (context == null) {
		throw new Error('The window has no 2D canvas');
	}
	context.fillStyle = backgroundOf(root);
	context.fillRect(0, 0, width, height);
	context.drawImage(image, 0, 0, width, height);
	return { data: canvas.toDataURL('image/png').replace(/^data:image\/png;base64,/, ''), width, height };
}

function backgroundOf(root: Element): string {
	return root.getAttribute('data-preview-background') ?? canvasToken();
}

/** Clones the canvas with its styles written out, as an image has no stylesheet, and frames the world without the camera */
function canvasSvg(canvasId: string, frame: TBox | null, project: TCore.Project, pixelWidth: number): string | null {
	const world = document.querySelector<SVGGElement>(WORLD_SELECTOR);
	const shown = world?.ownerSVGElement;
	if (shown == null || world == null) {
		return null;
	}
	const shownCanvas = shown.getAttribute('data-canvas-id');
	if (shownCanvas != null && shownCanvas !== canvasId) {
		return null;
	}

	const clone = shown.cloneNode(true) as SVGSVGElement;
	inlineStyles(shown, clone);
	copyMissingReferences(clone);
	clone.querySelector(WORLD_SELECTOR)?.removeAttribute('transform');
	embedDrawings(clone, project);
	for (const flash of clone.querySelectorAll('[data-agent-flash]')) {
		flash.remove();
	}

	const box = frame ?? { x: 0, y: 0, width: 1000, height: 600 };
	clone.setAttribute('viewBox', `${box.x} ${box.y} ${box.width} ${box.height}`);
	clone.removeAttribute('class');
	clone.removeAttribute('style');
	clone.setAttribute('data-preview-background', canvasBackground(shown));
	clone.setAttribute('data-preview-parts', String(Object.keys(project.placements).length));
	appendTexts(clone, previewTexts(project, canvasId, box, pixelWidth / box.width, measureText));
	return new XMLSerializer().serializeToString(clone);
}

const FONT_PIXELS = { name: 11, frame: 12, size: 10 };

const FONT_CSS: Record<TPreviewFont, { weight: string; family: string }> = {
	name: { weight: '500', family: '--font-ui' },
	frame: { weight: '600', family: '--font-ui' },
	size: { weight: '400', family: '--font-mono' },
	note: { weight: '400', family: '--font-ui' }
};

let measuring: CanvasRenderingContext2D | null = null;

/** How wide a text is at one pixel per unit of its font size */
function measureText(text: string, font: TPreviewFont, size: number): number {
	measuring ??= document.createElement('canvas').getContext('2d');
	if (measuring == null) {
		return text.length * size * 0.55;
	}
	measuring.font = `${FONT_CSS[font].weight} ${String(size)}px ${tokenOf(FONT_CSS[font].family)}`;
	return measuring.measureText(text).width;
}

/** Names, titles, sizes and notes are HTML over the canvas, which an image of its SVG leaves out, so they're written in */
function appendTexts(clone: SVGSVGElement, texts: TPreviewText[]): void {
	const group = document.createElementNS('http://www.w3.org/2000/svg', 'g');
	const ink = tokenOf('--color-ink');
	const ground = canvasToken();
	for (const text of texts) {
		const element = document.createElementNS('http://www.w3.org/2000/svg', 'text');
		element.setAttribute('x', String(text.x));
		element.setAttribute('y', String(text.y));
		element.setAttribute('text-anchor', text.anchor);
		element.setAttribute('style', `font-family:${tokenOf(FONT_CSS[text.font].family)};font-weight:${FONT_CSS[text.font].weight};font-size:${String(text.size)}px;fill:${ink};stroke:${ground};stroke-width:${String(text.size / 3.5)}px;paint-order:stroke`);
		element.textContent = text.text;
		group.append(element);
	}
	clone.append(group);
}

function tokenOf(name: string): string {
	return getComputedStyle(document.documentElement).getPropertyValue(name);
}

/** The canvas draws from rasters at a blob address, which a standalone image can't load, so it takes each part's own drawing */
function embedDrawings(clone: SVGSVGElement, project: TCore.Project): void {
	for (const group of clone.querySelectorAll('[data-placement]')) {
		const placement = project.placements[group.getAttribute('data-placement') ?? ''];
		const drawing = placement != null ? project.parts[placement.partId]?.definition.artSvg : null;
		for (const image of group.querySelectorAll('image')) {
			if (drawing != null) {
				image.setAttribute('href', `data:image/svg+xml;charset=utf-8,${encodeURIComponent(drawing)}`);
			} else {
				image.remove();
			}
		}
	}
}

function inlineStyles(source: Element, target: Element): void {
	const computed = getComputedStyle(source);
	const written = INLINED_STYLES.map((name) => `${name}:${computed.getPropertyValue(name)}`).join(';');
	target.setAttribute('style', written);
	target.removeAttribute('class');
	const sourceChildren = source.children;
	const targetChildren = target.children;
	for (let index = 0; index < sourceChildren.length; index++) {
		const sourceChild = sourceChildren[index];
		const targetChild = targetChildren[index];
		if (sourceChild != null && targetChild != null) {
			inlineStyles(sourceChild, targetChild);
		}
	}
}

/** A sprite sheet can live in another SVG in the page, which a standalone image can't see */
function copyMissingReferences(clone: SVGSVGElement): void {
	const defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
	for (const use of clone.querySelectorAll('use')) {
		const id = use.getAttribute('href')?.replace(/^#/, '');
		if (id == null || clone.querySelector(`[id="${CSS.escape(id)}"]`) != null) {
			continue;
		}
		const found = document.getElementById(id);
		if (found != null) {
			defs.append(found.cloneNode(true));
		}
	}
	if (defs.children.length > 0) {
		clone.prepend(defs);
	}
}

function canvasBackground(shown: Element): string {
	let element: Element | null = shown;
	while (element != null) {
		const color = getComputedStyle(element).backgroundColor;
		if (color !== '' && color !== 'transparent' && color !== 'rgba(0, 0, 0, 0)') {
			return color;
		}
		element = element.parentElement;
	}
	return canvasToken();
}

function canvasToken(): string {
	return getComputedStyle(document.documentElement).getPropertyValue('--color-canvas');
}
