import yaml from 'js-yaml';

export interface TPageFile {
	/** Properties from the YAML frontmatter, empty when there is none */
	properties: Record<string, unknown>;
	/** The frontmatter exactly as written, kept so untouched files stay byte-identical */
	rawFrontmatter: string | null;
	body: string;
}

const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/;

export function parsePageFile(text: string): TPageFile {
	const match = FRONTMATTER.exec(text);
	if (match == null) {
		return { properties: {}, rawFrontmatter: null, body: text };
	}
	let properties: Record<string, unknown> = {};
	try {
		// Core schema keeps dates as plain strings, so they are written back unchanged
		const loaded = yaml.load(match[1] ?? '', { schema: yaml.CORE_SCHEMA });
		if (loaded != null && typeof loaded === 'object' && !Array.isArray(loaded)) {
			properties = loaded as Record<string, unknown>;
		}
	} catch {
		// Malformed frontmatter stays as raw text so nothing is lost
	}
	return { properties, rawFrontmatter: match[0], body: text.slice(match[0].length) };
}

export function serializePageFile(file: TPageFile): string {
	if (file.rawFrontmatter != null) {
		return file.rawFrontmatter + file.body;
	}
	if (!Object.keys(file.properties).length) {
		return file.body;
	}
	return `---\n${yaml.dump(file.properties, { lineWidth: -1, schema: yaml.CORE_SCHEMA })}---\n${file.body}`;
}

/** Returns the file with one property changed, rewriting the frontmatter */
export function withProperty(file: TPageFile, name: string, value: unknown): TPageFile {
	const { [name]: _previous, ...rest } = file.properties;
	const properties = value == null || value === '' ? rest : { ...file.properties, [name]: value };
	return { properties, rawFrontmatter: null, body: file.body };
}

export function baseName(path: string): string {
	const name = path.split('/').pop() ?? path;
	return name.replace(/\.md$/i, '');
}

export function parentPath(path: string): string {
	const parts = path.split('/');
	parts.pop();
	return parts.join('/');
}

export function joinPath(...parts: string[]): string {
	return parts.filter((p) => p !== '').join('/');
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_WEEK = /^(\d{4})-W(\d{2})$/;

/** Title shown for a page, turning journal file names like `2026-11-27` into readable dates */
export function pageTitle(path: string): string {
	const name = baseName(path);
	const date = ISO_DATE.exec(name);
	if (date != null) {
		const day = new Date(Number(date[1]), Number(date[2]) - 1, Number(date[3]));
		return day.toLocaleDateString('en-GB', {
			weekday: 'long',
			day: 'numeric',
			month: 'long',
			year: 'numeric'
		});
	}
	const week = ISO_WEEK.exec(name);
	if (week != null) {
		return `Week ${Number(week[2])}, ${week[1]}`;
	}
	return name;
}

/** Turns a title into a file name that works on macOS, Windows and Linux */
export function fileNameFromTitle(title: string): string {
	const cleaned = title
		.replace(/[\\/:*?"<>|#^[\]]/g, ' ')
		.replace(/\s+/g, ' ')
		.trim()
		.replace(/^\.+/, '');
	return cleaned === '' ? 'Untitled' : cleaned;
}
