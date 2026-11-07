import type { TCore } from '@/environment/core';
import { layoutBoard, sizesInView } from '@/modules/canvas/board-layout';
import { noteExcerpt, noteScale } from '@/modules/canvas/notes';
import { boxOfPlacement, buildScene, noteForm } from '@/modules/canvas/scene';
import type { TBox } from './mcp-tools';

export type TPreviewFont = 'name' | 'frame' | 'size' | 'note';

export interface TPreviewText {
	text: string;
	x: number;
	/** The text's baseline */
	y: number;
	/** In millimetres, as the rest of the picture */
	size: number;
	font: TPreviewFont;
	anchor: 'start' | 'middle';
}

/** How wide a text is, in the same units as `size` */
export type TPreviewMeasure = (text: string, font: TPreviewFont, size: number) => number;

const FONT_PIXELS: Record<TPreviewFont, number> = { name: 11, frame: 12, size: 10, note: 13 };
const NAME_LINE = 15;
const FRAME_TAG_HEIGHT = 20;
const FRAME_TAG_INSET = 6;
const NOTE_LINE = 16;
const NOTE_WIDTH = 320;
const NOTE_INSET = 6;

/**
 * The words the window shows at this zoom, where it shows them: the board's own layout for names, titles and sizes, and the
 * notes where they sit. `zoom` is pixels per millimetre.
 */
export function previewTexts(project: TCore.Project, canvasId: string, view: TBox, zoom: number, measure: TPreviewMeasure): TPreviewText[] {
	const scene = buildScene(project, canvasId, new Map(), zoom);
	const layout = layoutBoard(scene, zoom, (text, font) => measure(text, font, FONT_PIXELS[font]));
	const texts: TPreviewText[] = [];

	for (const { id, frame } of scene.frames) {
		const tag = layout.frames.get(id);
		if (tag != null) {
			texts.push({ text: fitted(frame.name, 'frame', tag.maxWidth - FRAME_TAG_INSET * 2, measure), x: frame.x + (tag.dx + FRAME_TAG_INSET) / zoom, y: frame.y + (tag.dy + FRAME_TAG_HEIGHT - 6) / zoom, size: FONT_PIXELS.frame / zoom, font: 'frame', anchor: 'start' });
		}
	}

	for (const item of scene.placements) {
		const name = layout.names.get(item.id);
		if (name == null) {
			continue;
		}
		const box = boxOfPlacement(scene, item);
		const lines = name.lines === 2 ? twoLines(name.text, name.width, measure) : [fitted(name.text, 'name', name.width, measure)];
		lines.forEach((line, index) => {
			texts.push({ text: line, x: box.x + (name.dx + name.width / 2) / zoom, y: box.y + (name.dy + NAME_LINE * (index + 1) - 4) / zoom, size: FONT_PIXELS.name / zoom, font: 'name', anchor: 'middle' });
		});
	}

	for (const size of sizesInView(layout, zoom, view)) {
		texts.push({ text: size.text, x: size.x / zoom, y: (size.y + FONT_PIXELS.size / 3) / zoom, size: FONT_PIXELS.size / zoom, font: 'size', anchor: 'middle' });
	}

	const scale = noteScale(zoom) / zoom;
	for (const { note } of scene.notes) {
		const form = noteForm(scene, note);
		if (form === 'full' || form === 'excerpt') {
			const lines = form === 'full' ? wrapped(note.text, NOTE_WIDTH - NOTE_INSET * 2, measure) : [noteExcerpt(note.text)];
			lines.forEach((line, index) => {
				texts.push({ text: line, x: note.x + NOTE_INSET * scale, y: note.y + (NOTE_LINE * (index + 1)) * scale, size: FONT_PIXELS.note * scale, font: 'note', anchor: 'start' });
			});
		}
	}
	return texts;
}

function fitted(text: string, font: TPreviewFont, width: number, measure: TPreviewMeasure): string {
	const size = FONT_PIXELS[font];
	if (measure(text, font, size) <= width) {
		return text;
	}
	let kept = text;
	while (kept.length > 1 && measure(`${kept}…`, font, size) > width) {
		kept = kept.slice(0, -1);
	}
	return `${kept.trimEnd()}…`;
}

function twoLines(text: string, width: number, measure: TPreviewMeasure): string[] {
	const words = text.split(/\s+/);
	let first = words[0] ?? '';
	let used = 1;
	while (used < words.length && measure(`${first} ${words[used] ?? ''}`, 'name', FONT_PIXELS.name) <= width) {
		first = `${first} ${words[used] ?? ''}`;
		used += 1;
	}
	const rest = words.slice(used).join(' ');
	return rest === '' ? [first] : [first, fitted(rest, 'name', width, measure)];
}

function wrapped(text: string, width: number, measure: TPreviewMeasure): string[] {
	const lines: string[] = [];
	for (const paragraph of text.split('\n')) {
		let line = '';
		for (const word of paragraph.split(' ')) {
			const next = line === '' ? word : `${line} ${word}`;
			if (line !== '' && measure(next, 'note', FONT_PIXELS.note) > width) {
				lines.push(line);
				line = word;
			} else {
				line = next;
			}
		}
		lines.push(line);
	}
	return lines;
}
