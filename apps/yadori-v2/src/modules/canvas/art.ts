import type { TCore } from '@/environment/core';
import drawingVocabulary from '../../../crates/core/src/validate/drawing-vocabulary.json';

/**
 * Part drawings have up to a few hundred shapes each, and a project holds hundreds of parts. So a part draws from a raster
 * of its drawing at a size matching the zoom, one per drawing, and only parts large on screen draw the live SVG. Rasters
 * below 40 pixels leave out the `detail` group, as the art guide says. A drawing shows from the moment it's known: its own SVG
 * as an image, which the browser can paint at once, until the first raster takes over. So no part is ever blank while waiting.
 */
export interface TArt {
	key: string;
	/** The inlinable SVG with its IDs scoped, for the live symbol */
	symbolId: string;
	/** The drawing's clean children, to be copied into the page as nodes and never as markup */
	symbolContent: Element;
	viewBox: string;
	width: number;
	height: number;
	fullSvg: string;
	coarseSvg: string;
	rasters: Map<string, string>;
	/** What this drawing's images show now */
	url: string;
	bucket: string | null;
}

/** The longest side of a raster, in device pixels */
const RASTER_SIZES = [64, 128, 256, 512, 1024];

/** On-screen width below which the art guide hides fine details */
export const DETAIL_MIN_PIXELS = 40;
/** On-screen width from which a part draws the live SVG */
export const VECTOR_MIN_PIXELS = 220;

/** How far a colour with no brightness lifts on a dark canvas, and how bright one may be before it's left as it is */
const LIFT = 0.3;
const LIFT_UNTIL = 0.5;

/**
 * Black housings and rubber would melt into a dark canvas, so in dark a drawing's darkest colours rise just enough to keep
 * their edge, in the order they had. Everything from mid grey up is untouched, and in light nothing is.
 */
export function liftNearBlack(svg: string): string {
	return svg.replace(/((?:fill|stroke|stop-color)=")#([0-9a-f]{6})"/gi, (match, attribute: string, hex: string) => {
		const channels = [0, 2, 4].map((start) => parseInt(hex.slice(start, start + 2), 16) / 255);
		const [red = 0, green = 0, blue = 0] = channels.map((channel) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4));
		const lightness = (0.2126 * red + 0.7152 * green + 0.0722 * blue) ** (1 / 2.2);
		if (lightness >= LIFT_UNTIL) {
			return match;
		}
		const amount = LIFT * (1 - lightness / LIFT_UNTIL);
		const lifted = channels.map((channel) => Math.round((channel + (1 - channel) * amount) * 255).toString(16).padStart(2, '0'));
		return `${attribute}#${lifted.join('')}"`;
	});
}

function isDarkScheme(): boolean {
	return document.documentElement.dataset['scheme'] === 'dark';
}

/** A drawing is keyed by pack and path, so all placements of a part share one */
export function artKey(part: TCore.ProjectPart): string | null {
	return part.definition.art != null ? `${part.origin?.packId ?? part.definition.id}/${part.definition.art}` : null;
}

export function findArtSource(part: TCore.ProjectPart | { definition: TCore.PartDefinition; origin: TCore.PartOrigin | null }, packs: TCore.Pack[]): string | null {
	const path = part.definition.art;
	if (path == null) {
		return null;
	}
	const preferred = packs.find((pack) => pack.manifest.id === part.origin?.packId);
	// A part pinned to the project carries its drawing, for when the pack isn't loaded
	const pinned = part.definition.artSvg;
	return preferred?.art[path] ?? pinned ?? packs.find((pack) => pack.art[path] != null)?.art[path] ?? null;
}

export class ArtCache {
	private readonly arts = new Map<string, TArt>();
	private readonly sources = new Map<string, string>();
	private isDark = isDarkScheme();
	private readonly listeners = new Set<(art: TArt) => void>();
	private queue: { art: TArt; size: number; isCoarse: boolean; bucket: string }[] = [];
	private isWorking = false;

	/** Called when a drawing's raster changes, so images in the document follow */
	onChange(listener: (art: TArt) => void): () => void {
		this.listeners.add(listener);
		return () => {
			this.listeners.delete(listener);
		};
	}

	get(key: string): TArt | null {
		return this.arts.get(key) ?? null;
	}

	all(): TArt[] {
		return [...this.arts.values()];
	}

	ensure(key: string, source: string): TArt | null {
		const existing = this.arts.get(key);
		if (existing != null) {
			return existing;
		}
		const art = parseArt(key, this.isDark ? liftNearBlack(source) : source);
		if (art != null) {
			this.arts.set(key, art);
			this.sources.set(key, source);
		}
		return art;
	}

	/** Answers whether light or dark changed. Each drawing then shows what it has until its new raster is ready. */
	followScheme(): boolean {
		const isDark = isDarkScheme();
		if (isDark === this.isDark) {
			return false;
		}
		this.isDark = isDark;
		for (const art of this.arts.values()) {
			const source = this.sources.get(art.key) as string;
			Object.assign(art, parseArt(art.key, isDark ? liftNearBlack(source) : source), { url: art.url });
		}
		return true;
	}

	/**
	 * Gives each drawing in view a raster suiting this zoom, a drawing at a time and only when the app is idle, so it never
	 * interrupts a pan. Until then a drawing keeps the raster it has. A swap happens only once the new one has decoded.
	 */
	update(zoom: number, visibleKeys: Set<string> | null = null): void {
		const pixelRatio = window.devicePixelRatio || 1;
		this.queue = [];
		const inView = visibleKeys != null ? [...this.arts.values()].filter((art) => visibleKeys.has(art.key)) : [...this.arts.values()];
		for (const art of inView) {
			const isCoarse = art.width * zoom < DETAIL_MIN_PIXELS;
			const target = Math.max(art.width, art.height) * zoom * pixelRatio;
			const size = RASTER_SIZES.find((candidate) => candidate >= target) ?? (RASTER_SIZES.at(-1) as number);
			const bucket = `${size}${isCoarse ? 'c' : ''}`;
			if (art.bucket !== bucket) {
				this.queue.push({ art, size, isCoarse, bucket });
			}
		}
		this.pump();
	}

	private pump(): void {
		if (this.isWorking || this.queue.length === 0) {
			return;
		}
		this.isWorking = true;
		whenIdle(() => {
			const job = this.queue.shift();
			if (job == null) {
				this.isWorking = false;
				return;
			}
			void this.raster(job.art, job.size, job.isCoarse, job.bucket).then((url) => {
				if (url != null && job.art.url !== url) {
					job.art.url = url;
					job.art.bucket = job.bucket;
					for (const listener of this.listeners) {
						listener(job.art);
					}
				}
				this.isWorking = false;
				this.pump();
			});
		});
	}

	private raster(art: TArt, size: number, isCoarse: boolean, bucket: string): Promise<string | null> {
		const known = art.rasters.get(bucket);
		if (known != null) {
			return Promise.resolve(known);
		}
		return rasterise(isCoarse ? art.coarseSvg : art.fullSvg, art.width, art.height, size).then((url) => {
			if (url != null) {
				art.rasters.set(bucket, url);
			}
			return url;
		});
	}
}

function whenIdle(work: () => void): void {
	if ('requestIdleCallback' in window) {
		window.requestIdleCallback(work, { timeout: 200 });
	} else {
		setTimeout(work, 16);
	}
}

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
const XLINK_NAMESPACE = 'http://www.w3.org/1999/xlink';
const ELEMENTS = new Set(drawingVocabulary.elements);
const ATTRIBUTES = new Set(drawingVocabulary.attributes);
const TEXT_ELEMENTS = new Set(drawingVocabulary.textElements);

/** A value only reaches inside its own drawing, as the core's check says. Whatever's in the file, nothing else is copied. */
function isSafeValue(name: string, value: string): boolean {
	const lower = value.toLowerCase();
	if (lower.includes('javascript:') || lower.includes('\\')) {
		return false;
	}
	if (name === 'href' && !value.startsWith('#')) {
		return false;
	}
	return [...lower.matchAll(/url\(\s*["']?\s*(.?)/g)].every((match) => match[1] === '#');
}

/**
 * A new tree holding only the elements and attributes on the list, made node by node, so no processing instruction, comment
 * or CDATA comes along and no markup is ever parsed again. The core refuses such a drawing, and this holds even if it misses one.
 */
export function cleanDrawing(source: Element): Element | null {
	const isSvg = source.namespaceURI === SVG_NAMESPACE || source.namespaceURI == null;
	if (!isSvg || !ELEMENTS.has(source.localName)) {
		return null;
	}
	const clean = source.ownerDocument.createElementNS(SVG_NAMESPACE, source.localName);
	for (const attribute of source.attributes) {
		const isPlain = attribute.namespaceURI == null || (attribute.namespaceURI === XLINK_NAMESPACE && attribute.localName === 'href');
		if (isPlain && ATTRIBUTES.has(attribute.localName) && isSafeValue(attribute.localName, attribute.value)) {
			clean.setAttribute(attribute.localName, attribute.value);
		}
	}
	for (const child of source.childNodes) {
		if (child.nodeType === Node.ELEMENT_NODE) {
			const cleanChild = cleanDrawing(child as Element);
			if (cleanChild != null) {
				clean.append(cleanChild);
			}
		} else if (child.nodeType === Node.TEXT_NODE && TEXT_ELEMENTS.has(source.localName)) {
			clean.append(child.textContent ?? '');
		}
	}
	return clean;
}

function parseArt(key: string, source: string): TArt | null {
	const document = new DOMParser().parseFromString(source, 'image/svg+xml');
	const root = document.documentElement.localName === 'svg' ? cleanDrawing(document.documentElement) : null;
	const viewBox = root?.getAttribute('viewBox');
	const [, , width, height] = (viewBox ?? '').split(/[\s,]+/).map(Number);
	if (root == null || viewBox == null || width == null || height == null || !(width > 0) || !(height > 0)) {
		return null;
	}
	const symbolId = `art-${hashKey(key)}`;
	const serializer = new XMLSerializer();
	const fullSvg = serializer.serializeToString(root);
	const coarse = root.cloneNode(true) as Element;
	coarse.querySelector('#detail')?.remove();
	const coarseSvg = serializer.serializeToString(coarse);

	// Layer IDs such as `body` repeat across files, so they become attributes, and every other ID gets a prefix
	const scoped = root.cloneNode(true) as Element;
	const ids = new Set<string>();
	for (const element of scoped.querySelectorAll('[id]')) {
		ids.add(element.id);
	}
	for (const element of scoped.querySelectorAll('[id]')) {
		element.id = `${symbolId}-${element.id}`;
	}
	for (const element of scoped.querySelectorAll('*')) {
		for (const attribute of [...element.attributes]) {
			if (attribute.name === 'id') {
				continue;
			}
			let value = attribute.value;
			if (value.includes('url(#')) {
				value = value.replace(/url\(#([^)]+)\)/g, (match, id: string) => (ids.has(id) ? `url(#${symbolId}-${id})` : match));
			}
			if (attribute.name === 'href' && value.startsWith('#') && ids.has(value.slice(1))) {
				value = `#${symbolId}-${value.slice(1)}`;
			}
			if (value !== attribute.value) {
				element.setAttribute(attribute.name, value);
			}
		}
	}
	return { key, symbolId, symbolContent: scoped, viewBox, width, height, fullSvg, coarseSvg, rasters: new Map(), url: drawingUrl(fullSvg, width, height, 512), bucket: null };
}

function hashKey(key: string): string {
	let hash = 5381;
	for (let index = 0; index < key.length; index++) {
		hash = (hash * 33) ^ key.charCodeAt(index);
	}
	return (hash >>> 0).toString(36);
}

/** A drawing as an image source, with the size the browser should give it */
function drawingUrl(svg: string, width: number, height: number, longest: number): string {
	const scale = longest / Math.max(width, height);
	const sized = svg.replace(/<svg\b/, `<svg width="${Math.max(1, Math.round(width * scale))}" height="${Math.max(1, Math.round(height * scale))}"`);
	return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(sized)}`;
}

async function rasterise(svg: string, width: number, height: number, longest: number): Promise<string | null> {
	const scale = longest / Math.max(width, height);
	const pixelWidth = Math.max(1, Math.round(width * scale));
	const pixelHeight = Math.max(1, Math.round(height * scale));
	const image = new Image();
	image.src = drawingUrl(svg, width, height, longest);
	try {
		await image.decode();
		const canvas = document.createElement('canvas');
		canvas.width = pixelWidth;
		canvas.height = pixelHeight;
		canvas.getContext('2d')?.drawImage(image, 0, 0, pixelWidth, pixelHeight);
		const blob = await new Promise<Blob | null>((resolve) => {
			canvas.toBlob(resolve, 'image/png');
		});
		if (blob == null) {
			return null;
		}
		const url = URL.createObjectURL(blob);
		const loaded = new Image();
		loaded.src = url;
		await loaded.decode();
		return url;
	} catch {
		return null;
	}
}
