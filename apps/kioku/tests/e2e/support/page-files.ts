import { expect } from '@playwright/test';
import { parse as parseYaml } from 'yaml';
import type { TWorkspace } from './workspace';

/** A page's text with `title:` as its one property, as Kioku writes a new page */
export function titled(title: string, text: string): string {
	return `---\ntitle: ${title}\n---\n${text}`;
}

/** A block of a linked view of `database` named `name`, with the view's other keys as YAML lines */
export function linkedView(name: string, database: string, ...keys: string[]): string {
	const lines = [
		`- name: ${name}`,
		...[`database: ${database}`, ...keys].map((line) => `  ${line}`)
	];
	return `\`\`\`kioku.view@1\nviews:\n${lines.map((line) => `  ${line}\n`).join('')}\`\`\`\n`;
}

/** A page's file as a reader of the format reads it: its title, its other properties and its body */
export interface TPageRead {
	title?: string;
	properties: Record<string, unknown>;
	body: string;
}

/**
 * Waits until the page `file` reads as `expected`, comparing values rather than bytes: how frontmatter is written,
 * its quoting, key order and list layout, is `kioku-format`'s to test. A test whose subject is the bytes, such as a
 * page left untouched or another app's edit kept, compares the file instead.
 */
export async function expectPage(
	workspace: TWorkspace,
	file: string,
	expected: { title?: string; properties?: Record<string, unknown>; body: string }
): Promise<void> {
	const wanted: TPageRead = { properties: expected.properties ?? {}, body: expected.body };
	if (expected.title != null) {
		wanted.title = expected.title;
	}
	await expect.poll(() => readPage(workspace, file).catch(() => null)).toEqual(wanted);
}

/** The page `file` read as `expectPage` compares it */
export async function readPage(workspace: TWorkspace, file: string): Promise<TPageRead> {
	return pageOf(await workspace.read(file));
}

/** A page's text read as `expectPage` compares it, such as a page as a version saved it */
export function pageOf(text: string): TPageRead {
	const front = /^---\n([\s\S]*?)^---(?:\n|$)/m.exec(text);
	if (front == null) {
		return { properties: {}, body: text };
	}
	const { title, ...properties } = (parseYaml(front[1] ?? '') ?? {}) as Record<string, unknown>;
	const read: TPageRead = { properties, body: text.slice(front[0].length) };
	if (title != null) {
		read.title = String(title);
	}
	return read;
}
