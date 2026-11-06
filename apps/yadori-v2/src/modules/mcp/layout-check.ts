import type { TCore } from '@/environment/core';
import { layoutBoard, type TMeasure } from '@/modules/canvas/board-layout';
import type { TBox, TPoint } from '@/modules/canvas/camera';
import { boxOfNote, boxOfPlacement, buildScene } from '@/modules/canvas/scene';

const MOST_LISTED = 40;
const CHARACTER_WIDTH = 0.55;
const FONT_PIXELS = { name: 11, frame: 12, size: 10 };

/** What reads badly at a zoom, by the board's own boxes, so an agent needn't look for it in a picture */
export interface TLayoutCheck {
	zoom: number;
	total: number;
	partsOverlapping: string[];
	notesOverParts: string[];
	notesOverlapping: string[];
	framesOverlapping: string[];
	outsideTheirFrame: string[];
	connectionsOverParts: string[];
	connectionsOverNotes: string[];
	/** Names with no room, or small parts whose name already shows close by, as on a map */
	partsWithNoName: string[];
}

export const estimateText: TMeasure = (text, font) => text.length * FONT_PIXELS[font] * CHARACTER_WIDTH;

function touching(a: TBox, b: TBox): boolean {
	return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

function inside(inner: TBox, outer: TBox): boolean {
	return inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.width <= outer.x + outer.width && inner.y + inner.height <= outer.y + outer.height;
}

function segmentInto(a: TPoint, b: TPoint, box: TBox): boolean {
	return Math.max(a.x, b.x) > box.x && Math.min(a.x, b.x) < box.x + box.width && Math.max(a.y, b.y) > box.y && Math.min(a.y, b.y) < box.y + box.height;
}

export function checkLayout(project: TCore.Project, canvasId: string, zoom: number, measure: TMeasure = estimateText): TLayoutCheck {
	const scene = buildScene(project, canvasId, new Map(), zoom);
	const parts = scene.placements.map((item) => ({ id: item.id, frameId: item.placement.frameId, box: boxOfPlacement(scene, item) }));
	const notes = scene.notes.map(({ id, note }) => ({ id, box: boxOfNote(scene, note) }));
	const frames = scene.frames.map(({ id, frame }) => ({ id, frame }));
	const everywhere = unionOf([...parts.map((part) => part.box), ...notes.map((note) => note.box), ...frames.map(({ frame }) => frame), ...scene.runs.map((run) => run.box)]);
	const { names } = layoutBoard(scene, zoom, everywhere, measure);

	const pairs = <T>(list: T[], visit: (a: T, b: T) => void): void => {
		list.forEach((a, index) => {
			for (const b of list.slice(index + 1)) {
				visit(a, b);
			}
		});
	};
	const partsOverlapping: string[] = [];
	pairs(parts, (a, b) => {
		if (touching(a.box, b.box)) {
			partsOverlapping.push(`${a.id} and ${b.id}`);
		}
	});
	const notesOverlapping: string[] = [];
	pairs(notes, (a, b) => {
		if (touching(a.box, b.box)) {
			notesOverlapping.push(`${a.id} and ${b.id}`);
		}
	});
	const notesOverParts = notes.flatMap((note) => parts.filter((part) => touching(note.box, part.box)).map((part) => `${note.id} on ${part.id}`));

	const framesOverlapping: string[] = [];
	const outsideTheirFrame: string[] = [];
	pairs(frames, (a, b) => {
		const isNested = a.frame.parentId === b.id || b.frame.parentId === a.id;
		if (!isNested && touching(a.frame, b.frame)) {
			framesOverlapping.push(`${a.id} and ${b.id}`);
		}
	});
	for (const { id, frame } of frames) {
		const parent = frame.parentId != null ? project.frames[frame.parentId] : null;
		if (parent != null && !inside(frame, parent)) {
			outsideTheirFrame.push(`frame ${id} of ${frame.parentId ?? ''}`);
		}
	}
	for (const part of parts) {
		const frame = part.frameId != null ? project.frames[part.frameId] : null;
		if (frame != null && !inside(part.box, frame)) {
			outsideTheirFrame.push(`${part.id} of ${part.frameId ?? ''}`);
		}
	}

	const connectionsOverParts = new Set<string>();
	const connectionsOverNotes = new Set<string>();
	for (const run of scene.runs) {
		const ends = new Set(run.run.conductors.flatMap((conductor) => [conductor.a.placementId, conductor.b.placementId]));
		run.drawn.slice(1).forEach((point, index) => {
			const from = run.drawn[index] as TPoint;
			for (const part of parts) {
				if (!ends.has(part.id) && segmentInto(from, point, part.box)) {
					connectionsOverParts.add(`${run.id} over ${part.id}`);
				}
			}
			for (const note of notes) {
				if (segmentInto(from, point, note.box)) {
					connectionsOverNotes.add(`${run.id} over ${note.id}`);
				}
			}
		});
	}

	const partsWithNoName = parts.filter((part) => !names.has(part.id)).map((part) => part.id);
	const found = { partsOverlapping, notesOverParts, notesOverlapping, framesOverlapping, outsideTheirFrame, connectionsOverParts: [...connectionsOverParts], connectionsOverNotes: [...connectionsOverNotes], partsWithNoName };
	const listed = Object.fromEntries(Object.entries(found).map(([key, list]) => [key, list.slice(0, MOST_LISTED)])) as typeof found;
	return { zoom, total: Object.values(found).reduce((sum, list) => sum + list.length, 0), ...listed };
}

function unionOf(boxes: TBox[]): TBox {
	const left = Math.min(0, ...boxes.map((box) => box.x));
	const top = Math.min(0, ...boxes.map((box) => box.y));
	const right = Math.max(0, ...boxes.map((box) => box.x + box.width));
	const bottom = Math.max(0, ...boxes.map((box) => box.y + box.height));
	return { x: left, y: top, width: right - left, height: bottom - top };
}
