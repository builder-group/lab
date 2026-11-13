import { buildDiagramScene } from '@/modules/exports/drawing';
import { sceneToSvg } from '@/modules/exports/svg-writer';
import type { DiagramDoc, Point } from './types';

export const polylinePoints = (points: Point[]): string => points.map((point) => `${point.x},${point.y}`).join(' ');

/** Builds a self-contained SVG of the whole drawing. The drawing itself lives in modules/exports. */
export async function buildDiagramSvg(doc: DiagramDoc): Promise<{ svg: string; width: number; height: number }> {
	const scene = await buildDiagramScene(doc);
	return { svg: sceneToSvg(scene), width: scene.bounds.width, height: scene.bounds.height };
}

export function downloadBlob(blob: Blob, filename: string): void {
	const url = URL.createObjectURL(blob);
	const link = document.createElement('a');
	link.href = url;
	link.download = filename;
	link.rel = 'noopener';
	document.body.appendChild(link);
	link.click();
	link.remove();
	// iOS Safari ignores the download attribute on some files, so they're opened as well.
	if (/iPad|iPhone|iPod/.test(navigator.userAgent)) {
		setTimeout(() => {
			try {
				window.open(url, '_blank');
			} catch {
				// Popup refused: the link above is all there is.
			}
		}, 100);
	}
	setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/** A diagram's name as a file name. Every file exported from a diagram starts with this. */
export const fileBaseName = (name: string): string => name.trim().replace(/[^\p{L}\p{N}_-]+/gu, '-') || 'diagram';

