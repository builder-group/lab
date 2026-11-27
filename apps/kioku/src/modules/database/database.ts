import yaml from 'js-yaml';
import { baseName, parsePageFile } from '../workspace/page-file';

export type TPropertyType = 'text' | 'number' | 'select' | 'date' | 'checkbox';

export interface TProperty {
	name: string;
	type: TPropertyType;
	options?: string[];
}

export interface TDatabaseSchema {
	properties: TProperty[];
}

export interface TRow {
	path: string;
	title: string;
	properties: Record<string, unknown>;
}

const TYPES = new Set<TPropertyType>(['text', 'number', 'select', 'date', 'checkbox']);

export function parseSchema(text: string): TDatabaseSchema {
	const loaded = yaml.load(text) as { properties?: unknown } | null;
	const raw = Array.isArray(loaded?.properties) ? loaded.properties : [];
	const properties = raw.flatMap((item): TProperty[] => {
		if (item == null || typeof item !== 'object' || typeof item.name !== 'string') {
			return [];
		}
		const type: TPropertyType = TYPES.has(item.type) ? item.type : 'text';
		const options = Array.isArray(item.options) ? item.options.map(String) : undefined;
		return [{ name: item.name, type, options }];
	});
	return { properties };
}

export function serializeSchema(schema: TDatabaseSchema): string {
	return yaml.dump(schema, { lineWidth: -1 });
}

export function parseRow(path: string, text: string): TRow {
	return { path, title: baseName(path), properties: parsePageFile(text).properties };
}

/** Text shown in a table cell for a property value */
export function formatValue(value: unknown): string {
	if (value == null) {
		return '';
	}
	if (value instanceof Date) {
		return value.toISOString().slice(0, 10);
	}
	return String(value);
}

/** Converts what someone typed into the value stored for the property type */
export function parseInput(type: TPropertyType, input: string): unknown {
	const trimmed = input.trim();
	if (trimmed === '') {
		return null;
	}
	if (type === 'number') {
		const n = Number(trimmed);
		return Number.isFinite(n) ? n : trimmed;
	}
	return trimmed;
}
