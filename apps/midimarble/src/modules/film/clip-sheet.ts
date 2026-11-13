import { convertFileSrc } from '@tauri-apps/api/core';
import { Err, Ok, type TResult } from 'tuple-result';
import { formatTime } from '@/modules/project';
import type { TFilmRange } from '@/modules/scene';
import { frameIndexAt } from './live-preview';

/** Most frames a clip holds: a contact sheet of 30 stays readable as one image */
export const CLIP_MAX_FRAMES = 30;
/** Longest side of a contact sheet in pixels: what an agent's image reader keeps without scaling it down */
const SHEET_LONG_SIDE = 1600;
/** Height of the time under each frame, and the gap between frames, in sheet pixels */
const LABEL_HEIGHT = 22;
const GAP = 4;
const SHEET_BACKGROUND = '#1d1d1f';
const SHEET_QUALITY = 0.88;
const LABEL_COLOR = '#f5f5f7';

/** The background frames a clip shows, at what rate, and whether the rate asked for was lowered to fit the sheet */
export interface TClipPlan {
	indices: number[];
	/** Seconds of each frame, in the film's timeline */
	times: number[];
	/** Frames per second the clip shows */
	fps: number;
	isLowered: boolean;
}

/**
 * Frames of Film's background render from `from` up to `to`, the last at most one step before it: every frame the asked rate takes, or with
 * no rate asked, as many as the sheet holds, up to every frame there is. A rate that would take more than
 * `CLIP_MAX_FRAMES` is lowered until they fit
 */
export function clipPlan(range: TFilmRange, timeline: { fps: number; startTime: number; total: number }, askedFps?: number): TClipPlan {
	const first = Math.max(0, Math.min(timeline.total - 1, frameIndexAt(range.from, timeline.fps, timeline.startTime)));
	const last = Math.max(first, Math.min(timeline.total - 1, frameIndexAt(range.to, timeline.fps, timeline.startTime)));
	const asked = askedFps != null ? Math.max(1, Math.round(timeline.fps / askedFps)) : 1;
	const fitting = Math.max(1, Math.ceil((last - first) / (CLIP_MAX_FRAMES - 1)));
	const step = Math.max(asked, fitting);
	const indices: number[] = [];
	for (let index = first; index <= last; index += step) indices.push(index);
	return { indices, times: indices.map((index) => timeline.startTime + index / timeline.fps), fps: timeline.fps / step, isLowered: askedFps != null && step > asked };
}

export interface TSheetLayout {
	columns: number;
	rows: number;
	cellWidth: number;
	cellHeight: number;
	width: number;
	height: number;
}

/** A grid for `count` frames of a size, near square so it reads as one image, its long side at most `SHEET_LONG_SIDE` */
export function sheetLayout(count: number, frame: { width: number; height: number }): TSheetLayout {
	const total = Math.max(1, count);
	const columns = Math.max(1, Math.min(total, Math.round(Math.sqrt((total * (frame.height + LABEL_HEIGHT)) / frame.width))));
	const rows = Math.ceil(total / columns);
	// Frames scale; the times under them and the gaps keep their size
	const scale = Math.min(1, (SHEET_LONG_SIDE - (columns + 1) * GAP) / (columns * frame.width), (SHEET_LONG_SIDE - (rows + 1) * GAP - rows * LABEL_HEIGHT) / (rows * frame.height));
	const cellWidth = Math.floor(frame.width * scale);
	const cellHeight = Math.floor(frame.height * scale);
	return { columns, rows, cellWidth, cellHeight, width: columns * cellWidth + (columns + 1) * GAP, height: rows * (cellHeight + LABEL_HEIGHT) + (rows + 1) * GAP };
}

/** A contact sheet of frames in time order, each with its time under it, as JPEG bytes: a PNG of 30 rendered frames runs to megabytes */
export async function renderContactSheet(frames: readonly { path: string; time: number }[]): Promise<TResult<Uint8Array, Error>> {
	try {
		// Drawing an asset-protocol image would taint the canvas, so each frame comes in as a fetched blob
		const bitmaps = await Promise.all(frames.map(async (frame) => createImageBitmap(await (await fetch(convertFileSrc(frame.path))).blob())));
		const first = bitmaps[0];
		if (first == null) return Err(new Error('The clip has no frames'));
		const layout = sheetLayout(bitmaps.length, { width: first.width, height: first.height });
		const canvas = document.createElement('canvas');
		canvas.width = layout.width;
		canvas.height = layout.height;
		const context = canvas.getContext('2d');
		if (context == null) return Err(new Error("The contact sheet couldn't be drawn"));
		context.fillStyle = SHEET_BACKGROUND;
		context.fillRect(0, 0, layout.width, layout.height);
		context.font = '600 14px -apple-system, system-ui, sans-serif';
		context.textAlign = 'center';
		context.textBaseline = 'middle';
		context.fillStyle = LABEL_COLOR;
		bitmaps.forEach((bitmap, index) => {
			const x = GAP + (index % layout.columns) * (layout.cellWidth + GAP);
			const y = GAP + Math.floor(index / layout.columns) * (layout.cellHeight + LABEL_HEIGHT + GAP);
			context.drawImage(bitmap, x, y, layout.cellWidth, layout.cellHeight);
			context.fillText(formatTime(frames[index]?.time ?? 0), x + layout.cellWidth / 2, y + layout.cellHeight + LABEL_HEIGHT / 2);
			bitmap.close();
		});
		const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', SHEET_QUALITY));
		if (blob == null) return Err(new Error("The contact sheet couldn't be saved"));
		return Ok(new Uint8Array(await blob.arrayBuffer()));
	} catch (error) {
		return Err(error instanceof Error ? error : new Error(String(error)));
	}
}
