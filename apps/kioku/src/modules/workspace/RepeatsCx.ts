import { createState } from 'feature-state';
import { parseDocument } from 'yaml';
import { baseName, fileNameFromTitle, joinPath, parentPath, serializePageFile } from './page-file';
import { dueOccurrence, occurrence, type TOccurrence } from './repeat';
import { readTemplateSettings, type TRepeat } from './template-settings';
import { instantiateTemplate, isoDate, TEMPLATE_FOLDER, templatePath } from './templates';
import { DATABASE_FILE } from './tree';
// Note: a type only, the workspace owns this like its versions and tabs
import type { WorkspaceCx } from './WorkspaceCx';

/**
 * Repeating templates, like Notion's: makes the page of every repeat that is due and isn't there yet, when the
 * workspace opens and every minute while it is open. Only the current day's or period's page is made, never
 * missed ones. Each device remembers the occurrences it handled, so a page deleted after it was made doesn't
 * come back.
 */
export class RepeatsCx {
	/** Every database's repeats, read from the `templates:` in their database.yaml */
	readonly $repeats = createState<TDatabaseRepeat[]>([]);

	private readonly workspace: WorkspaceCx;
	private readonly storageKey: string;
	private running: Promise<void> | null = null;

	constructor(workspace: WorkspaceCx) {
		this.workspace = workspace;
		this.storageKey = `kioku:repeats:${workspace.root}`;
	}

	mount(): () => void {
		const timer = window.setInterval(() => void this.run(), 60_000);
		return () => window.clearInterval(timer);
	}

	/** Reads the repeats again and makes the pages due at `now`, one run at a time */
	run(now = new Date()): Promise<void> {
		this.running ??= this.makeDue(now).finally(() => {
			this.running = null;
		});
		return this.running;
	}

	/** The repeat that makes a page every day, which ⌘J opens; the first one when several do */
	daily(): TDatabaseRepeat | null {
		return this.$repeats.get().find((r) => r.repeat.every === 'day') ?? null;
	}

	/** Where a repeat's page for `date` goes and what it starts with */
	async page(entry: TDatabaseRepeat, date: Date): Promise<{ path: string; content: string }> {
		return this.pageFor(entry, occurrence(entry.repeat, date));
	}

	private async makeDue(now: Date): Promise<void> {
		await this.load();
		const handled = this.readHandled();
		for (const entry of this.$repeats.get()) {
			const due = dueOccurrence(entry.repeat, now);
			const id = `${entry.folder}/${entry.repeat.template}`;
			const key = due == null ? null : isoDate(due.date);
			if (due == null || key == null || handled[id] === key) {
				continue;
			}
			const hasTemplate = this.workspace.exists(templatePath(entry.folder, entry.repeat.template));
			if (!hasTemplate) {
				continue;
			}
			// Such as a template whose frontmatter can't be read: tried again next time
			try {
				const { path, content } = await this.pageFor(entry, due);
				await this.workspace.writeNew(path, content);
				handled[id] = key;
				this.writeHandled(handled);
			} catch (error) {
				console.error(error);
			}
		}
	}

	// Reads only databases that have a folder of templates, so a workspace with hundreds of databases reads a few
	private async load(): Promise<void> {
		const files = this.workspace.$files.get();
		const templateFolders = new Set(
			files
				.filter((f) => f.isDir && parentPath(f.path) === TEMPLATE_FOLDER)
				.map((f) => baseName(f.path))
		);
		const schemas = files.filter(
			(f) =>
				!f.isDir &&
				f.path.endsWith(`/${DATABASE_FILE}`) &&
				templateFolders.has(baseName(parentPath(f.path)))
		);
		const loaded = await Promise.all(
			schemas.map(async (f) => {
				const text = await this.workspace.read(f.path).catch(() => '');
				const folder = parentPath(f.path);
				const dateProperty = firstDateProperty(text);
				return readTemplateSettings(text).repeats.map((repeat) => ({
					folder,
					repeat,
					dateProperty
				}));
			})
		);
		const repeats = loaded.flat();
		if (JSON.stringify(repeats) !== JSON.stringify(this.$repeats.get())) {
			this.$repeats.set(repeats);
		}
	}

	// The template with its variables for the occurrence's day, and the database's date property set to the day or
	// the period
	private async pageFor(
		entry: TDatabaseRepeat,
		due: TOccurrence
	): Promise<{ path: string; content: string }> {
		const path = joinPath(entry.folder, `${fileNameFromTitle(due.title)}.md`);
		const text = await this.workspace.read(templatePath(entry.folder, entry.repeat.template));
		const page = instantiateTemplate(text, due.date, baseName(path));
		const properties =
			entry.dateProperty == null
				? page.properties
				: { ...page.properties, [entry.dateProperty]: due.value };
		const content = serializePageFile({
			properties,
			rawFrontmatter: null,
			isUnreadable: false,
			body: page.body
		});
		return { path, content };
	}

	private readHandled(): Record<string, string> {
		try {
			const parsed: unknown = JSON.parse(localStorage.getItem(this.storageKey) ?? '{}');
			return parsed != null && typeof parsed === 'object' ? (parsed as Record<string, string>) : {};
		} catch {
			return {};
		}
	}

	private writeHandled(handled: Record<string, string>): void {
		try {
			localStorage.setItem(this.storageKey, JSON.stringify(handled));
		} catch {
			// Storage can be full or blocked; a page deleted after it was made may then come back
		}
	}
}

/** A repeat with the database it makes pages in */
export interface TDatabaseRepeat {
	folder: string;
	repeat: TRepeat;
	/** The database's first date property, set to the day or the period */
	dateProperty: string | null;
}

function firstDateProperty(text: string): string | null {
	const loaded = parseDocument(text).toJS() as { properties?: unknown } | null;
	const list: unknown[] = Array.isArray(loaded?.properties) ? loaded.properties : [];
	const found = list.find(
		(p): p is { name: string } =>
			p != null &&
			typeof p === 'object' &&
			(p as Record<string, unknown>)['type'] === 'date' &&
			typeof (p as Record<string, unknown>)['name'] === 'string'
	);
	return found?.name ?? null;
}
