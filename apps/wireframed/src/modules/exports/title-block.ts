import type { Rect, TitleBlock, TitleBlockPosition } from '@/modules/diagram/types';
import { ellipsize, LAYERS, multiply, rectPath, scaling, translation, type Matrix, type SceneItem } from './scene';

// The title block, plus the compact strip printed by default.

const BLOCK_UNITS_TALL = 400;
const ROW_UNITS_FOR_TEXT = 39.5;
const MIN_WIDTH_PER_HEIGHT = 1.3;
export const MAX_CUSTOM_FIELDS = 8;

export const DEFAULT_POSITION: TitleBlockPosition = 'strip';
export const DEFAULT_HEIGHT_FRACTION = 0.12;
export const DEFAULT_WIDTH_FRACTION = 0.6;
const STRIP_COLUMNS = 4;
const STRIP_ROW_FRACTION = 0.026;

export const clampHeightFraction = (value: number): number =>
	Number.isFinite(value) ? Math.max(0.08, Math.min(0.5, value)) : DEFAULT_HEIGHT_FRACTION;
export const clampWidthFraction = (value: number): number =>
	Number.isFinite(value) ? Math.max(0.2, Math.min(1, value)) : DEFAULT_WIDTH_FRACTION;
export const clampTextScale = (value: number): number => (Number.isFinite(value) ? Math.max(0.5, Math.min(2, value)) : 1);

/** Details from the organisation store, which aren't saved with the diagram. */
export interface TitleBlockCompany {
	name?: string;
	contactName?: string;
	email?: string;
	phone?: string;
	website?: string;
	address?: string;
	registrationNumber?: string;
	logo?: string;
}

export function titleBlockRows(options: { name: string; titleBlock: TitleBlock }, date: Date): [string, string][] {
	const { name, titleBlock } = options;
	const rows: [string, string | undefined][] = [
		['Client', titleBlock.client],
		['Project', titleBlock.project],
		['Drawing', titleBlock.diagramTitle?.trim() || name],
		['Drawing no.', titleBlock.drawingNumber],
		['Job reference', titleBlock.jobReference],
		['Revision', titleBlock.revision],
		['Date', formatDate(date)],
		['Drawn by', titleBlock.drawnBy],
		['Checked by', titleBlock.checkedBy],
		['Approved by', titleBlock.approvedBy],
		['Notes', titleBlock.notes],
		['Project info', titleBlock.projectInfo],
		...(titleBlock.customFields ?? []).map((field): [string, string] => [field.label, field.value])
	];
	return rows.flatMap(([label, value]) => (value?.trim() ? [[label, value.trim()] as [string, string]] : []));
}

export const formatDate = (date: Date): string => date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

export interface TitleBlockInput {
	name: string;
	titleBlock: TitleBlock;
	company?: TitleBlockCompany | null;
	date: Date;
}

export const stripRowHeight = (frame: Pick<Rect, 'width' | 'height'>, textScale = 1): number =>
	Math.max(frame.width, frame.height) * STRIP_ROW_FRACTION * clampTextScale(textScale);

const stripRows = (input: TitleBlockInput): number => {
	const rows = titleBlockRows(input, input.date).length;
	return Math.ceil((rows + (input.company?.name ? 1 : 0)) / STRIP_COLUMNS);
};

/** How much of the frame's height the block covers, as a fraction. Used to leave it room. */
export function titleBlockShare(input: TitleBlockInput, aspect: number): number {
	const { titleBlock } = input;
	const position = titleBlock.position ?? DEFAULT_POSITION;
	if (position !== 'strip') return clampHeightFraction(titleBlock.heightFraction ?? DEFAULT_HEIGHT_FRACTION);
	return stripRows(input) * STRIP_ROW_FRACTION * clampTextScale(titleBlock.textScale ?? 1) * Math.max(aspect, 1);
}

export function titleBlockBox(input: TitleBlockInput, frame: Rect): Rect {
	const { titleBlock } = input;
	const position = titleBlock.position ?? DEFAULT_POSITION;
	if (position === 'strip') {
		const height = stripRows(input) * stripRowHeight(frame, titleBlock.textScale);
		return { x: frame.x, y: frame.y + frame.height - height, width: frame.width, height };
	}
	const height = frame.height * clampHeightFraction(titleBlock.heightFraction ?? DEFAULT_HEIGHT_FRACTION);
	const fraction = clampWidthFraction(titleBlock.widthFraction ?? DEFAULT_WIDTH_FRACTION);
	const width = Math.min(frame.width, Math.max(height * MIN_WIDTH_PER_HEIGHT, frame.width * fraction));
	const y = position === 'top-center' ? frame.y : frame.y + frame.height - height;
	const x = position === 'bottom-right' ? frame.x + frame.width - width : frame.x + (frame.width - width) / 2;
	return { x, y, width, height };
}

function stripItems(input: TitleBlockInput, frame: Rect): SceneItem[] {
	const box = titleBlockBox(input, frame);
	const rows = titleBlockRows(input, input.date);
	const fields: [string, string][] = input.company?.name ? [['Company', input.company.name], ...rows] : rows;
	const rowHeight = stripRowHeight(frame, input.titleBlock.textScale);
	const stroke = { color: '#787878', width: rowHeight * 0.03 };
	const items: SceneItem[] = [];
	fields.forEach(([label, value], index) => {
		// A row that isn't full shares out the sheet's width, so the strip still runs edge to edge.
		const rowStart = index - (index % STRIP_COLUMNS);
		const cellWidth = box.width / Math.min(STRIP_COLUMNS, fields.length - rowStart);
		const x = box.x + (index % STRIP_COLUMNS) * cellWidth;
		const y = box.y + Math.floor(index / STRIP_COLUMNS) * rowHeight;
		items.push(rectPath(LAYERS.titleBlock, { x, y, width: cellWidth, height: rowHeight }, { fill: 'white', stroke }));
		items.push({
			kind: 'text',
			layer: LAYERS.titleBlock,
			x: x + rowHeight * 0.19,
			y: y + rowHeight * 0.34,
			text: label,
			size: rowHeight * 0.235,
			color: '#6e6e6e'
		});
		const size = rowHeight * 0.3;
		items.push({
			kind: 'text',
			layer: LAYERS.titleBlock,
			x: x + rowHeight * 0.19,
			y: y + rowHeight * 0.76,
			text: ellipsize(value, cellWidth - rowHeight * 0.38, size),
			size,
			color: '#141414'
		});
	});
	return items;
}

interface Cell {
	label?: string;
	value?: string;
	valueLines?: string[];
	emphasize?: boolean;
	align?: 'start' | 'middle' | 'end';
	maxValueSize?: number;
}

const wrapLines = (text: string, width: number, size: number, maxLines: number): string[] => {
	if (!text) return [];
	if (maxLines <= 1) return [ellipsize(text, width, size)];
	const room = Math.max(1, Math.floor(width / (size * 0.55)));
	if (text.length <= room) return [text];
	const words = text.split(/\s+/).filter(Boolean);
	const lines: string[] = [];
	let line = '';
	let index = 0;
	for (; index < words.length && lines.length !== maxLines - 1; index++) {
		const next = line ? `${line} ${words[index]}` : (words[index] as string);
		if (next.length <= room || !line) {
			line = next;
		} else {
			lines.push(line);
			line = words[index] as string;
		}
	}
	lines.push(ellipsize([line, ...words.slice(index)].filter(Boolean).join(' '), width, size));
	return lines;
};

function blockItems(input: TitleBlockInput, frame: Rect): SceneItem[] {
	const { titleBlock, company, name, date } = input;
	const box = titleBlockBox(input, frame);
	const unit = box.height / BLOCK_UNITS_TALL;
	const width = box.width / unit;
	const custom = (titleBlock.customFields ?? []).filter((field) => field.label.trim() || field.value.trim());
	const customRows = Math.ceil(custom.length / 2);
	const weights = [2.4, 1, 1, 1.4, ...Array.from({ length: customRows }, () => 1)];
	const total = weights.reduce((sum, value) => sum + value, 0);
	const heights = weights.map((value) => (value / total) * BLOCK_UNITS_TALL);
	// Scaling text to the block alone would leave values smaller than their labels once custom rows
	// make the cells shorter, so it follows the height a row actually has.
	const scale = Math.min(2, (heights[1] as number) / ROW_UNITS_FOR_TEXT) * clampTextScale(titleBlock.textScale ?? 1);
	const transform: Matrix = multiply(translation(box.x, box.y), scaling(unit, unit));
	const items: SceneItem[] = [];
	const addCell = (x: number, y: number, w: number, h: number, stroke: { color: string; width: number }): void => {
		items.push(rectPath(LAYERS.titleBlock, { x, y, width: w, height: h }, { fill: '#ffffff', stroke, transform }));
	};
	const addText = (text: string, x: number, y: number, size: number, weight: number, color: string, anchor: 'start' | 'middle' | 'end'): void => {
		items.push({ kind: 'text', layer: LAYERS.titleBlock, x, y, text, size, weight, color, anchor, transform });
	};
	const grid = { color: '#9ca3af', width: Math.max(0.5, 0.75 * scale) };
	addCell(0, 0, width, BLOCK_UNITS_TALL, { color: '#1f2937', width: Math.max(1, 1.5 * scale) });

	const cell = (data: Cell, x: number, y: number, w: number, h: number): void => {
		addCell(x, y, w, h, grid);
		const sidePad = Math.max(3, 6 * scale);
		const topPad = Math.max(4, 7 * scale);
		const labelSize = Math.max(5, 5.5 * scale);
		let size = data.emphasize ? Math.max(12, 18 * scale) : Math.max(9, 11.5 * scale);
		if (!data.emphasize && data.maxValueSize) size = Math.min(size, data.maxValueSize);
		if (data.label) {
			addText(ellipsize(data.label, w - sidePad * 2, labelSize).toUpperCase(), x + sidePad, y + topPad + labelSize, labelSize, 600, '#6b7280', 'start');
		}
		const lines = data.valueLines ?? (data.value ? [data.value] : []);
		if (lines.length === 0) return;
		const labelRoom = data.label && !data.emphasize ? labelSize + Math.max(2, 4 * scale) : 0;
		const room = Math.max(8, h - topPad * 2 - labelRoom);
		const fit = room / (lines.length * 1.15 + 0.25);
		if (size > fit) size = Math.max(6, fit);
		const lineHeight = size * 1.15;
		const first = data.emphasize ? y + (h - lines.length * lineHeight) / 2 + size : y + topPad + labelRoom + size;
		const align = data.align ?? (data.emphasize ? 'middle' : 'start');
		const textX = align === 'middle' ? x + w / 2 : align === 'end' ? x + w - sidePad : x + sidePad;
		lines.forEach((line, index) => {
			addText(ellipsize(line, w - sidePad * 2, size), textX, first + index * lineHeight, size, data.emphasize ? 700 : 500, data.emphasize ? '#0f172a' : '#111827', align);
		});
	};

	const row = (index: number): number => heights[index] as number;
	const maxValueSize = Math.max(8, row(1) - Math.max(4, 7 * scale) * 2 - (Math.max(5, 5.5 * scale) + Math.max(2, 4 * scale))) / 1.4;
	let y = 0;

	// Company details beside the drawing title.
	{
		const height = row(0);
		const left = width * 0.42;
		addCell(0, y, left, height, grid);
		const pad = Math.max(4, 8 * scale);
		let textX = pad;
		if (company?.logo) {
			const side = Math.min(height - pad * 2, left * 0.32);
			items.push({
				kind: 'image',
				layer: LAYERS.titleBlock,
				href: company.logo,
				x: pad,
				y: y + (height - side) / 2,
				width: side,
				height: side,
				fit: 'meet',
				transform
			});
			textX = pad + side + pad;
		}
		const room = left - textX - pad;
		const entries: { text: string; size: number; weight: number; color: string; maxLines?: number }[] = [
			{ text: company?.name ?? '', size: Math.max(11, 14 * scale), weight: 700, color: '#0f172a' },
			{ text: company?.contactName ?? '', size: Math.max(8, 10 * scale), weight: 500, color: '#374151' },
			{ text: company?.email ?? '', size: Math.max(8, 9.5 * scale), weight: 400, color: '#4b5563' },
			{ text: company?.phone ?? '', size: Math.max(8, 9.5 * scale), weight: 400, color: '#4b5563' },
			{ text: company?.website ?? '', size: Math.max(8, 9.5 * scale), weight: 400, color: '#4b5563' },
			{ text: company?.address ?? '', size: Math.max(8, 9 * scale), weight: 400, color: '#6b7280', maxLines: 3 },
			{ text: company?.registrationNumber ?? '', size: Math.max(7, 8.5 * scale), weight: 400, color: '#9ca3af' }
		].filter((entry) => entry.text);
		const layout = (factor: number) =>
			entries.flatMap((entry) => {
				const size = Math.max(6, entry.size * factor);
				return wrapLines(entry.text, room, size, entry.maxLines ?? 1).map((text) => ({ text, size, weight: entry.weight, color: entry.color }));
			});
		const heightOf = (lines: { size: number }[]): number =>
			lines.reduce((sum, line) => sum + line.size + 4, 0) - 4 + (lines[lines.length - 1]?.size ?? 0) * 0.25;
		let lines = layout(1);
		const roomTall = Math.max(8, height - pad * 2);
		if (heightOf(lines) > roomTall) lines = layout(Math.max(0.5, roomTall / heightOf(lines)));
		let textY = y + (height - heightOf(lines)) / 2 + (lines[0]?.size ?? 0);
		for (const line of lines) {
			addText(line.text, textX, textY, line.size, line.weight, line.color, 'start');
			textY += line.size + 4;
		}
		cell({ label: 'Drawing Title', value: titleBlock.diagramTitle || name || '—', emphasize: true, align: 'middle' }, left, y, width - left, height);
		y += height;
	}

	const rowOf = (cells: Cell[], fractions: number[], height: number): void => {
		let x = 0;
		cells.forEach((data, index) => {
			const w = width * (fractions[index] as number);
			cell(data, x, y, w, height);
			x += w;
		});
		y += height;
	};
	rowOf(
		[
			{ label: 'Drawn by', value: titleBlock.drawnBy || company?.contactName || '' },
			{ label: 'Checked by', value: titleBlock.checkedBy || '' },
			{ label: 'Date', value: formatDate(date) },
			{ label: 'Rev', value: titleBlock.revision || '', align: 'middle' }
		],
		[0.3, 0.3, 0.25, 0.15],
		row(1)
	);
	rowOf(
		[
			{ label: 'Client', value: titleBlock.client || '' },
			{ label: 'Project', value: titleBlock.project || '' },
			{ label: 'Ref', value: titleBlock.jobReference || '' },
			{ label: 'Drawing No.', value: titleBlock.drawingNumber || '', align: 'middle' }
		],
		[0.28, 0.28, 0.22, 0.22],
		row(2)
	);
	const noteLines = [titleBlock.notes, titleBlock.projectInfo].flatMap((line) => (line?.trim() ? [line] : []));
	cell({ label: 'Notes / System', valueLines: noteLines.length ? noteLines : [''], maxValueSize }, 0, y, width, row(3));
	y += row(3);
	for (let index = 0; index < customRows; index++) {
		const first = custom[index * 2];
		const second = custom[index * 2 + 1];
		const height = row(4 + index);
		if (first) cell({ label: first.label, value: first.value, maxValueSize }, 0, y, second ? width / 2 : width, height);
		if (second) cell({ label: second.label, value: second.value, maxValueSize }, width / 2, y, width / 2, height);
		y += height;
	}
	if (titleBlock.approvedBy?.trim()) {
		const size = Math.max(7, 8.5 * scale);
		addText(`APPROVED: ${titleBlock.approvedBy.trim()}`, width - Math.max(4, 6 * scale), Math.max(4, 6 * scale) + size, size, 600, '#6b7280', 'end');
	}
	return items;
}

export function titleBlockItems(input: TitleBlockInput, frame: Rect): SceneItem[] {
	return (input.titleBlock.position ?? DEFAULT_POSITION) === 'strip' ? stripItems(input, frame) : blockItems(input, frame);
}

const WATERMARK_SHARE = 0.84;
export const DEFAULT_WATERMARK_OPACITY = 0.1;

/** The logo large and faded across the frame. */
export function watermarkItem(logo: string, frame: Rect, opacity: number): SceneItem {
	const width = frame.width * WATERMARK_SHARE;
	const height = frame.height * WATERMARK_SHARE;
	return {
		kind: 'image',
		layer: LAYERS.watermark,
		href: logo,
		x: frame.x + (frame.width - width) / 2,
		y: frame.y + (frame.height - height) / 2,
		width,
		height,
		fit: 'meet',
		opacity
	};
}
