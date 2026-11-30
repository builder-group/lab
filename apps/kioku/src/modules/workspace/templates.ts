import { parse } from 'yaml';
import { TEMPLATE_FOLDER, type Period } from '@/environment';
import { baseName, joinPath } from './page-file';

/** The stretches of time a repeating template makes a page for */
export type TPeriod = Period;

/** A database's templates live in `Templates/<database name>/` */
export function templateFolder(databaseFolder: string): string {
	return joinPath(TEMPLATE_FOLDER, baseName(databaseFolder));
}

/**
 * A template titled @Today, as Notion's daily templates are, with the ` 2` a taken name gets: a page made from it is
 * named and dated by its day, see `templates::is_titled_today` in src-tauri
 */
export function isTodayTemplate(name: string): boolean {
	return /^@today( \d+)?$/i.test(name.trim());
}

/** Files in `Templates/`, which are reached from a database's New menu rather than browsed, like Notion's */
export function isTemplatePath(path: string): boolean {
	return path.startsWith(`${TEMPLATE_FOLDER}/`);
}

export function templatePath(databaseFolder: string, name: string): string {
	return joinPath(templateFolder(databaseFolder), `${name}.md`);
}

/**
 * The database a template page belongs to, by its folder `Templates/<database name>/`, or `null` for a page that
 * isn't a database's template. `databases` are the database folders.
 */
export function templateDatabase(path: string, databases: readonly string[]): string | null {
	const parts = path.split('/');
	if (parts.length !== 3 || parts[0] !== TEMPLATE_FOLDER || !/\.md$/i.test(path)) {
		return null;
	}
	return databases.find((folder) => baseName(folder) === parts[1]) ?? null;
}

/**
 * Whether a ` ```kioku-view ` block in the page's text filters on `this`, the page showing it, as a day's tracking
 * does: such a view finds its rows only once the page is a file. Read from the blocks' YAML, so a comment or a value
 * that only contains the word doesn't count.
 */
export function hasViewOfThis(text: string): boolean {
	return viewBlocks(text).some((yaml) => {
		try {
			const view: unknown = parse(yaml);
			return isRecord(view) && [view, ...listOf(view['tabs'])].some((v) => namesThis(v));
		} catch {
			return false;
		}
	});
}

// The bodies of the page's view blocks, also those inside quotes, callouts or toggles
function viewBlocks(text: string): string[] {
	const blocks: string[] = [];
	let open: { prefix: string; fence: string; lines: string[] } | null = null;
	for (const line of text.split('\n')) {
		if (open == null) {
			const start = /^((?:\s*>)*\s*)(`{3,})kioku-view\s*$/.exec(line);
			if (start != null) {
				open = { prefix: start[1] ?? '', fence: start[2] ?? '```', lines: [] };
			}
			continue;
		}
		const inner = line.startsWith(open.prefix) ? line.slice(open.prefix.length) : line;
		if (inner.trim() === open.fence) {
			blocks.push(open.lines.join('\n'));
			open = null;
		} else {
			open.lines.push(inner);
		}
	}
	return blocks;
}

// A view's or tab's `filter`, at any depth of its groups, has `this` as a value
function namesThis(view: unknown): boolean {
	return isRecord(view) && hasThis(view['filter']);
}

function hasThis(value: unknown): boolean {
	if (typeof value === 'string') {
		return value.trim() === 'this';
	}
	if (Array.isArray(value)) {
		return value.some(hasThis);
	}
	return isRecord(value) && Object.values(value).some(hasThis);
}

function listOf(value: unknown): unknown[] {
	return Array.isArray(value) ? value : [];
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value != null && !Array.isArray(value);
}
