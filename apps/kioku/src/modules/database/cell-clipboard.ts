import { foldText } from '@/lib';
import { isDateType, type TProperty } from './database';
import { formatNumber, formatValue, readDate } from './format';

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

/** Pasted text as rows of cells; a trailing line break, as spreadsheets add, makes no empty row */
export function fromTsv(text: string): string[][] {
	const lines = text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n');
	return lines.map((line) => line.split('\t'));
}

/**
 * The value pasted text gives a cell of `property`, as its editor would take it, `null` to clear it. Options match by
 * name without case or accents, several split by commas; dates read as `YYYY-MM-DD` or a date in words; checkboxes
 * as yes, true, ✓ or 1.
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
			return items(trimmed).map((item) => optionName(item, property));
		case 'relation':
			return items(trimmed).map((title) => `[[${title}]]`);
		case 'files':
			return items(trimmed);
		case 'date':
			return pastedDate(trimmed);
		default:
			return trimmed;
	}
}

function items(text: string): string[] {
	return text
		.split(',')
		.map((item) => item.trim())
		.filter((item) => item !== '');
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

function pastedDate(text: string): unknown {
	const [start = '', end] = text.split(/\s*→\s*/);
	const day = (part: string): string | null => {
		if (/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(part)) {
			return part;
		}
		const parsed = new Date(part);
		if (Number.isNaN(parsed.getTime())) {
			return null;
		}
		const pad = (n: number): string => String(n).padStart(2, '0');
		return `${parsed.getFullYear()}-${pad(parsed.getMonth() + 1)}-${pad(parsed.getDate())}`;
	};
	const first = day(start);
	const last = end == null ? null : day(end);
	if (first == null) {
		return null;
	}
	return last == null || last === first ? first : { start: first, end: last };
}
