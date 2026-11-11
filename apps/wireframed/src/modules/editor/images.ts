import type { PaletteEntry } from '@/modules/catalog';
import { createNode, snapToGrid, type DiagramNode, type Point } from '@/modules/diagram';

const MAX_IMAGE_SIZE = 400;

export function scaledImageSize(width: number, height: number, limit = MAX_IMAGE_SIZE): { width: number; height: number } {
	if (width <= limit && height <= limit) return { width, height };
	const ratio = limit / Math.max(width, height);
	return { width: Math.round(width * ratio), height: Math.round(height * ratio) };
}

function loadImage(dataUrl: string): Promise<HTMLImageElement> {
	return new Promise((resolve, reject) => {
		const image = new Image();
		image.onload = () => resolve(image);
		image.onerror = () => reject(new Error("That image couldn't be read."));
		image.src = dataUrl;
	});
}

/** A picture node centred on a point, at its own size up to 400 across. */
export async function imageNode(entry: PaletteEntry, dataUrl: string, center: Point): Promise<DiagramNode> {
	const image = await loadImage(dataUrl);
	const { width, height } = scaledImageSize(image.naturalWidth, image.naturalHeight);
	return {
		...createNode(entry, center),
		label: '',
		x: snapToGrid(center.x - width / 2),
		y: snapToGrid(center.y - height / 2),
		width,
		height,
		data: { ...entry.data, imageData: dataUrl }
	};
}

const IMAGE_URL = /^https?:\/\/.+\.(png|jpg|jpeg|gif|webp|svg)/i;

/** A web address of a picture on the clipboard, fetched. Sites often refuse this, and it needs a network. */
export function imageFromUrlText(text: string): Promise<string> | null {
	const url = text.trim();
	if (!IMAGE_URL.test(url)) return null;
	return fetch(url)
		.then((response) => {
			if (!response.ok) throw new Error(`The site answered ${response.status}`);
			return response.blob();
		})
		.then(
			(blob) =>
				new Promise<string>((resolve, reject) => {
					const reader = new FileReader();
					reader.onload = () => resolve(String(reader.result));
					reader.onerror = () => reject(new Error('unreadable'));
					reader.readAsDataURL(blob);
				})
		)
		.catch(() => {
			throw new Error("Couldn't fetch that image. The site may not allow it, or you may be offline. Save the image and drop it on the canvas instead.");
		});
}

/** Reads a picture from a paste, if it holds one. */
export function imageFromClipboard(data: DataTransfer): Promise<string> | null {
	for (const item of data.items) {
		if (!item.type.startsWith('image/')) continue;
		const file = item.getAsFile();
		if (file) return compressImageFile(file).then((image) => image.dataUrl);
	}
	const embedded = /<img[^>]+src=["'](data:image\/[^"']+)["']/i.exec(data.getData('text/html'))?.[1];
	if (!embedded) return null;
	return fetch(embedded)
		.then((response) => response.blob())
		.then(compressImageFile)
		.then((image) => image.dataUrl)
		.catch(() => embedded);
}

export function readAsDataUrl(file: Blob): Promise<string> {
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => (typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Nothing to read.')));
		reader.onerror = () => reject(new Error("That image couldn't be read."));
		reader.readAsDataURL(file);
	});
}

const COMPRESS_ABOVE_BYTES = 256 * 1024;
const COMPRESS_QUALITY = 0.82;

/**
 * A picture from a file, at most 400 across. Large ones are re-encoded so a diagram stays small
 * enough to keep in this browser. SVG and pictures already small enough pass through untouched.
 */
export async function compressImageFile(file: Blob): Promise<{ dataUrl: string; width: number; height: number }> {
	const dataUrl = await readAsDataUrl(file);
	const image = await loadImage(dataUrl);
	const { width, height } = scaledImageSize(image.naturalWidth || 200, image.naturalHeight || 200);
	const isSmall = file.size <= COMPRESS_ABOVE_BYTES && width === image.naturalWidth;
	if (file.type === 'image/svg+xml' || isSmall) return { dataUrl, width, height };
	const canvas = document.createElement('canvas');
	canvas.width = width;
	canvas.height = height;
	const context = canvas.getContext('2d');
	if (!context) return { dataUrl, width, height };
	context.drawImage(image, 0, 0, width, height);
	const smaller = canvas.toDataURL('image/webp', COMPRESS_QUALITY);
	return { dataUrl: smaller.length < dataUrl.length ? smaller : dataUrl, width, height };
}
