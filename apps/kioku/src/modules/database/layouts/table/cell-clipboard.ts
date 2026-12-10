import { foldText, isoDay, type TDateRange } from '@/lib';
import { isDateType, listItems, type TProperty } from '../../database';
import { formatNumber, formatValue, readDate } from '../../properties/format';

/*
 * Table cells on the clipboard as spreadsheets put them there: rows on lines, cells split by tabs, with an HTML table
 * beside them for apps that read one. A paste reads the text back into each target cell's type, so cells copied in
 * Kioku, Numbers or Google Sheets land as the values they show.
 */

/** A cell's value as text: what it shows, a date as `YYYY-MM-DD`, which spreadsheets and the paste read back */
export function cellText(value: unknown, property: TProperty | null): string {
	if (property == null) {
		return typeof value === 'string' ? value : '';
	}
	if (isDateType(property.type)) {
		const date = readDate(value);
		if (date != null) {
			return date.end == null ? date.start : `${date.start} → ${date.end}`;
		}
	}
	if (property.type === 'checkbox') {
		return value === true ? 'Yes' : 'No';
	}
	if (typeof value === 'number') {
		return formatNumber(value, property);
	}
	return formatValue(value, property);
}

/** Cells as tab-separated text, a cell's tabs and line breaks turned into spaces */
export function toTsv(cells: readonly (readonly string[])[]): string {
	return cells
		.map((row) => row.map((cell) => cell.replace(/[\t\r\n]+/g, ' ')).join('\t'))
		.join('\n');
}

/** Cells as an HTML table, for apps that paste tables */
export function toHtmlTable(cells: readonly (readonly string[])[]): string {
	const escape = (text: string): string =>
		text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
	const rows = cells.map(
		(row) => `<tr>${row.map((cell) => `<td>${escape(cell)}</td>`).join('')}</tr>`
	);
	return `<table>${rows.join('')}</table>`;
}

/**
 * Pasted text as rows of cells; a trailing line break, as spreadsheets add, makes no empty row, and a cell in quotes,
 * as they write one holding line breaks or tabs, is one cell
 */
export function fromTsv(text: string): string[][] {
	const rest = text.replace(/\r\n?/g, '\n').replace(/\n$/, '');
	const rows: string[][] = [[]];
	for (const [, quoted, plain = '', end] of rest.matchAll(CELL)) {
		rows.at(-1)?.push(quoted?.replace(/""/g, '"') ?? plain);
		if (end === '') {
			break;
		}
		if (end === '\n') {
			rows.push([]);
		}
	}
	return rows;
}

// One cell, in quotes or not, and the tab or line break after it, or the text's end
const CELL = /(?:"((?:[^"]|"")*[\t\n](?:[^"]|"")*)"|([^\t\n]*))([\t\n]|$)/g;

/**
 * The value pasted text gives a cell of `property`, as its editor would take it, `null` to clear it. Options match by
 * name without case or accents, several split by commas; dates read as `YYYY-MM-DD` or a date in words; checkboxes
 * as yes, true, ✓ or 1. A relation's stays text, which names its rows once they are read, see `rowsNamed`.
 */
export function pastedValue(text: string, property: TProperty): unknown {
	const trimmed = text.trim();
	if (trimmed === '') {
		return property.type === 'checkbox' ? false : null;
	}
	switch (property.type) {
		case 'number':
			return pastedNumber(trimmed, property);
		case 'checkbox':
			return /^(yes|true|✓|✔|x|1|checked)$/i.test(trimmed);
		case 'select':
		case 'status':
			return optionName(trimmed, property);
		case 'multi_select':
			return listItems(trimmed).map((item) => optionName(item, property));
		case 'files':
			return listItems(trimmed);
		case 'date':
			return pastedDate(trimmed);
		default:
			return trimmed;
	}
}

function optionName(text: string, property: TProperty): string {
	const needle = foldText(text);
	return property.options?.find((option) => foldText(option) === needle) ?? text;
}

function pastedNumber(text: string, property: TProperty): number | null {
	const number = Number(text.replace(/[^\d.eE+-]/g, ''));
	if (!Number.isFinite(number) || /^[^\d]*$/.test(text)) {
		return null;
	}
	return property.format === 'percent' && text.includes('%') ? number / 100 : number;
}

/** The day or range pasted text names, which Rust writes as the format stores dates */
function pastedDate(text: string): TDateRange | null {
	const [start = '', end] = text.split(/\s*→\s*/);
	const day = (part: string): string | null => {
		if (/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(part)) {
			return part;
		}
		const parsed = new Date(part);
		if (Number.isNaN(parsed.getTime())) {
			return null;
		}
		return isoDay(parsed);
	};
	const first = day(start);
	const last = end == null ? null : day(end);
	if (first == null) {
		return null;
	}
	return { start: first, end: last };
}
