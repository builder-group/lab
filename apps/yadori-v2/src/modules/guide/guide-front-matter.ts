import { CORE_SCHEMA, load } from 'js-yaml';
import { Err, Ok, type TResult } from 'tuple-result';
import { z } from 'zod';

const SGuideSource = z.strictObject({
	title: z.string().min(1),
	publisher: z.string().min(1),
	link: z.url({ protocol: /^https$/ }).nullable(),
	date: z
		.string()
		.regex(/^\d{4}(-\d{2}(-\d{2})?)?$/)
		.nullable(),
	access: z.enum(['public', 'registration', 'paid', 'private']),
	reading: z.enum(['read', 'read-part', 'second-hand', 'not-read'])
});

const SGuidePlaceholder = z.strictObject({
	label: z.string().min(1),
	value: z.union([z.number(), z.string().min(1)]),
	unit: z.string().min(1).nullable(),
	/** The name of the `Working` value that holds this project's number, when a check reports one */
	working: z.string().min(1).optional()
});

const SGuideFrontMatter = z.strictObject({
	id: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
	title: z.string().min(1),
	summary: z.string().min(1),
	group: z.string().min(1),
	related: z.array(z.string().min(1)),
	placeholders: z.record(z.string().regex(/^[a-z][a-zA-Z0-9]*$/), SGuidePlaceholder).default({}),
	sources: z.array(SGuideSource)
});

export type TGuideFrontMatter = z.infer<typeof SGuideFrontMatter>;
export type TGuidePlaceholder = z.infer<typeof SGuidePlaceholder>;

/** A value from a check's working, as `Working.inputs` and `Working.numbers` report it */
export interface TGuideWorkingValue {
	name: string;
	value: unknown;
	unit: string | null;
}

const PLACEHOLDER = /\{\{\s*([^{}\s]+)\s*\}\}/g;

/** Splits an article into its front matter and body, and validates the front matter */
export function parseGuideArticle(text: string): TResult<{ frontMatter: TGuideFrontMatter; body: string }, string> {
	const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
	if (match == null) {
		return Err('The article has no front matter');
	}
	let raw: unknown;
	try {
		// Note: The core schema keeps dates as text, so `2026-08` and `2026-08-11` read the same way
		raw = load(match[1] ?? '', { schema: CORE_SCHEMA });
	} catch (error) {
		return Err(`The front matter isn't valid YAML: ${String(error)}`);
	}
	const parsed = SGuideFrontMatter.safeParse(raw);
	if (!parsed.success) {
		return Err(parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; '));
	}
	return Ok({ frontMatter: parsed.data, body: text.slice(match[0].length) });
}

/** The placeholder names a piece of text uses, without repeats */
export function placeholderNames(text: string): string[] {
	return [...new Set([...text.matchAll(PLACEHOLDER)].map((match) => match[1] ?? ''))];
}

/**
 * Replaces `{{name}}` with this project's numbers, or with the article's example values. It's all or nothing: an
 * example with one real number and the rest made up would read as a real result, so a single missing value keeps the
 * whole article on its example values.
 */
export function fillPlaceholders(body: string, placeholders: Record<string, TGuidePlaceholder>, working: TGuideWorkingValue[] = []): { text: string; isProject: boolean } {
	const projectValues = new Map<string, string>();
	for (const name of placeholderNames(body)) {
		const value = working.find((candidate) => candidate.name === placeholders[name]?.working);
		if (value != null && (typeof value.value === 'number' || typeof value.value === 'string')) {
			projectValues.set(name, formatPlaceholder(value.value, value.unit));
		}
	}
	const isProject = placeholderNames(body).length > 0 && projectValues.size === placeholderNames(body).length;
	const text = body.replace(PLACEHOLDER, (whole, name: string) => {
		const placeholder = placeholders[name];
		if (placeholder == null) {
			return whole;
		}
		return (isProject ? projectValues.get(name) : null) ?? formatPlaceholder(placeholder.value, placeholder.unit);
	});
	return { text, isProject };
}

function formatPlaceholder(value: number | string, unit: string | null): string {
	const text = typeof value === 'number' ? String(Math.round(value * 1000) / 1000) : value;
	if (unit == null) {
		return text;
	}
	const shown = { mm2: 'mm²', degC: '°C', mOhm: 'mΩ', 'L/min': 'l/min', percent: '%' }[unit] ?? unit;
	return `${text} ${shown}`;
}
