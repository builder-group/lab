import type { CatalogModel, ComponentLibrary } from '@/modules/catalog';

/** "Your own specs" on the model picker, with the checks run on them. */

export type SpecField =
	| { id: string; name: string; kind: 'choice'; options: string[] }
	| { id: string; name: string; kind: 'number'; unit: string; spaced: boolean; libraryMax: number | null };

export interface SpecCheck {
	fieldId?: string;
	tone: 'danger' | 'warn';
	message: string;
}

const CHOICE_VOLTAGES = new Set(['system-voltage', 'dc-input-voltage', 'dc-output-voltage', 'ac-input-voltage', 'ac-output-voltage']);
const NUMBER_WITH_UNIT = /^(-?\d+(?:\.\d+)?)(\s*)([^\d]*)$/;

function parseFigure(value: unknown): { num: number; unit: string; spaced: boolean } | null {
	const match = NUMBER_WITH_UNIT.exec(String(value ?? '').trim());
	if (!match) return null;
	const num = Number.parseFloat(match[1] as string);
	if (!Number.isFinite(num)) return null;
	const unit = (match[3] as string).trim();
	return /[/\-–,]/.test(unit) ? null : { num, unit, spaced: (match[2] as string).length > 0 };
}

const normalise = (text: string): string => text.replace(',', '.');

export function specFields(library: ComponentLibrary, model: CatalogModel): SpecField[] {
	const fields: SpecField[] = [];
	const seen = new Set<string>();
	for (const property of model.properties) {
		if (seen.has(property.id)) continue;
		seen.add(property.id);
		const figure = parseFigure(property.value);
		const values = library.models
			.map((other) => other.properties.find((candidate) => candidate.id === property.id)?.value)
			.filter((value): value is string => typeof value === 'string' && value.trim() !== '');
		if (figure && CHOICE_VOLTAGES.has(property.id)) {
			const options = [...new Set(values.map((value) => value.trim()))]
				.filter((value) => parseFigure(value)?.unit === figure.unit)
				.sort((a, b) => (parseFigure(a)?.num ?? 0) - (parseFigure(b)?.num ?? 0));
			if (options.length >= 2) {
				fields.push({ id: property.id, name: property.name, kind: 'choice', options });
				continue;
			}
		}
		if (figure) {
			const nums = values.flatMap((value) => {
				const parsed = parseFigure(value);
				return parsed && parsed.unit === figure.unit ? [parsed.num] : [];
			});
			fields.push({ id: property.id, name: property.name, kind: 'number', unit: figure.unit, spaced: figure.spaced, libraryMax: nums.length > 0 ? Math.max(...nums) : null });
			continue;
		}
		const options = [...new Set(values.filter((value) => !parseFigure(value)).map((value) => value.trim()))];
		if (options.length >= 2) fields.push({ id: property.id, name: property.name, kind: 'choice', options });
	}
	return fields;
}

export function specDraft(fields: SpecField[], model: CatalogModel): Record<string, string> {
	return Object.fromEntries(
		fields.map((field) => {
			const value = model.properties.find((property) => property.id === field.id)?.value ?? '';
			return [field.id, field.kind === 'number' ? String(parseFigure(value)?.num ?? '') : String(value)];
		})
	);
}

export const specValue = (field: SpecField, value: string): string => {
	if (field.kind !== 'number') return value.trim();
	const text = normalise(value).trim();
	return field.unit ? (field.spaced ? `${text} ${field.unit}` : `${text}${field.unit}`) : text;
};

export function checkOwnSpecs(fields: SpecField[], draft: Record<string, string>): SpecCheck[] {
	const checks: SpecCheck[] = [];
	const number = (id: string): number | null => {
		const field = fields.find((candidate) => candidate.id === id);
		if (!field || field.kind !== 'number') return null;
		const parsed = Number.parseFloat(normalise(String(draft[id] ?? '')));
		return Number.isFinite(parsed) ? parsed : null;
	};
	for (const field of fields) {
		if (field.kind !== 'number') continue;
		const text = normalise(String(draft[field.id] ?? '')).trim();
		const parsed = Number.parseFloat(text);
		if (text === '' || !Number.isFinite(parsed) || !/^-?\d+(\.\d+)?$/.test(text)) {
			checks.push({ fieldId: field.id, tone: 'danger', message: `${field.name} needs a number.` });
			continue;
		}
		if (parsed <= 0 && field.unit !== '°C' && field.unit !== '°F') {
			checks.push({ fieldId: field.id, tone: 'danger', message: `${field.name} must be more than 0.` });
			continue;
		}
		if (field.libraryMax && field.libraryMax > 0 && parsed > field.libraryMax * 3) {
			checks.push({ fieldId: field.id, tone: 'warn', message: `${field.name} is over three times the largest in this range (${field.libraryMax} ${field.unit}). Check it isn't a typo.` });
		}
	}
	const voc = number('voc');
	const vmp = number('vmp');
	if (voc !== null && vmp !== null && vmp >= voc) checks.push({ fieldId: 'vmp', tone: 'danger', message: 'Vmp must be lower than Voc. Voc is the open-circuit figure on the datasheet.' });
	const isc = number('isc');
	const imp = number('imp');
	if (isc !== null && imp !== null && imp >= isc) checks.push({ fieldId: 'imp', tone: 'danger', message: 'Imp must be lower than Isc.' });
	const power = number('rated-power');
	if (power && vmp && imp && Math.abs(vmp * imp - power) / power > 0.05) {
		checks.push({ tone: 'warn', message: `Vmp × Imp is ${Math.round(vmp * imp)} W, more than 5% off the ${power} W rating. One of them may be mistyped.` });
	}
	return checks;
}
