import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

/**
 * Checks that the docs' relative links resolve, so a renamed file, heading or test shows up in `pnpm check`:
 *
 * - every relative link in the app's own Markdown names a file or folder that exists, and its `#anchor` a heading or
 *   an `<a id>` in that file
 * - a link to a test whose text is `suite › title` names a test with that title in the file
 * - a `docs/….md#anchor` named in code or a comment exists too
 *
 * Example workspaces, fixtures, corpora and the vendored crate hold Markdown that isn't Kioku's docs, so they're left
 * out. Prints each broken link and exits with 1 when there is one.
 */

const APP = path.join(import.meta.dirname, '..');
const SKIP = [
	/^playground\//,
	/^vendor\//,
	/^e2e\/fixtures\//,
	/\/tests\/corpus\//,
	/\/golden\//,
	/^src-tauri\/src\/modules\/workspace\/seed\//
];
const CODE = /\.(ts|tsx|js|rs)$/;

const problems: string[] = [];
const anchorCache = new Map<string, Set<string>>();
const files = appFiles().filter((file) => !SKIP.some((pattern) => pattern.test(file)));

for (const file of files.filter((name) => name.endsWith('.md'))) {
	checkMarkdown(file);
}
for (const file of files.filter((name) => CODE.test(name))) {
	checkCode(file);
}

if (problems.length > 0) {
	console.error(problems.join('\n'));
	console.error(`\n${problems.length} broken doc link${problems.length === 1 ? '' : 's'}`);
	process.exit(1);
}
console.log('Every doc link resolves');

// MARK: - Checks

/**
 * The app's files that git doesn't ignore. Outside a git checkout, such as an unpacked source download, every file
 * except the dependencies and build output.
 */
function appFiles(): string[] {
	try {
		return execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {
			cwd: APP,
			encoding: 'utf8',
			stdio: ['ignore', 'pipe', 'ignore']
		})
			.split('\n')
			.filter((file) => file !== '');
	} catch {
		const ignored = /(^|\/)(node_modules|target|dist|\.local|\.git)(\/|$)/;
		return readdirSync(APP, { recursive: true, encoding: 'utf8' })
			.map((file) => file.split(path.sep).join('/'))
			.filter((file) => !ignored.test(file) && statSync(path.join(APP, file)).isFile());
	}
}

function checkMarkdown(file: string): void {
	const source = readFileSync(path.join(APP, file), 'utf8');
	// Code is blanked to find only the links outside it, keeping every offset, and a label is read from the source
	const text = withoutCode(source);
	// [text](target), skipping web and mail targets below
	for (const match of text.matchAll(/\[((?:[^\]\\]|\\.)*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
		const label = source.slice(match.index + 1, match.index + 1 + (match[1] ?? '').length);
		const target = match[2] ?? '';
		if (/^[a-z][a-z0-9+.-]*:/i.test(target)) {
			continue;
		}
		const line = lineOf(text, match.index);
		checkTarget(file, line, target);
		const title = testTitle(label);
		if (title != null && /\.(e2e|test)\.ts$/.test(target.split('#')[0] ?? '')) {
			checkTestTitle(file, line, target, title);
		}
	}
}

function checkCode(file: string): void {
	const text = readFileSync(path.join(APP, file), 'utf8');
	for (const match of text.matchAll(/(?<![\w/.-])docs\/[\w./-]+\.md(#[\w-]+)?/g)) {
		checkTarget(file, lineOf(text, match.index), match[0], APP);
	}
}

function checkTarget(file: string, line: number, target: string, base?: string): void {
	const [rawPath = '', anchor] = target.split('#');
	const resolved =
		rawPath === ''
			? path.join(APP, file)
			: path.resolve(base ?? path.dirname(path.join(APP, file)), decodeURIComponent(rawPath));
	if (!existsSync(resolved)) {
		problems.push(`${file}:${line}: ${target} names no file`);
		return;
	}
	if (anchor != null && anchor !== '' && statSync(resolved).isFile() && resolved.endsWith('.md')) {
		if (!anchorsOf(resolved).has(anchor)) {
			problems.push(`${file}:${line}: ${target} names no heading`);
		}
	}
}

function checkTestTitle(file: string, line: number, target: string, title: string): void {
	const testFile = path.resolve(path.dirname(path.join(APP, file)), target.split('#')[0] ?? '');
	if (!existsSync(testFile)) {
		return;
	}
	// Titles are compared as the test runner shows them, with the source's string escapes read
	const source = readFileSync(testFile, 'utf8').replace(/\\(["'`\\])/g, '$1');
	if (!namesTest(source, title)) {
		problems.push(`${file}:${line}: ${path.basename(testFile)} has no test "${title}"`);
	}
}

// MARK: - Helpers

/** A test's title from a link's text `suite › title`, without the `@smoke` tag the docs leave out */
function testTitle(label: string): string | null {
	const parts = label.split(' › ');
	if (parts.length < 2) {
		return null;
	}
	return (parts.at(-1) ?? '').replace(/\\(.)/g, '$1').trim();
}

/** Whether a test file names a test with this title, as a string or through a template literal */
function namesTest(source: string, title: string): boolean {
	if (source.includes(title)) {
		return true;
	}
	// A title built from data, such as the keyboard cases' `${caseName(item)} [${item.id}]`: it counts when the title
	// fits a template literal and every part filled in is itself in the file, or fits one in turn
	return fitsTemplate(source, title, 0);
}

function fitsTemplate(source: string, text: string, depth: number): boolean {
	if (depth > 0 && source.includes(text)) {
		return true;
	}
	if (depth > 2) {
		return false;
	}
	for (const literal of source.matchAll(/`((?:[^`\\]|\\.)*?\$\{(?:[^`\\]|\\.)*?)`/g)) {
		const parts = (literal[1] ?? '').split(/\$\{[^}]*\}/);
		if (parts.join('').trim() === '') {
			continue;
		}
		const pattern = parts.map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('(.+)');
		const filled = new RegExp(`^${pattern}$`).exec(text);
		if (filled?.slice(1).every((part) => fitsTemplate(source, part, depth + 1)) === true) {
			return true;
		}
	}
	return false;
}

/** The anchors a Markdown file has: its headings as GitHub slugs them, and its `<a id>`s */
function anchorsOf(file: string): Set<string> {
	const cached = anchorCache.get(file);
	if (cached != null) {
		return cached;
	}
	const text = withoutCode(readFileSync(file, 'utf8'));
	const anchors = new Set<string>();
	const counts = new Map<string, number>();
	for (const match of text.matchAll(/^#{1,6}\s+(.+?)\s*#*$/gm)) {
		const slug = slugOf(match[1] ?? '');
		const count = counts.get(slug) ?? 0;
		counts.set(slug, count + 1);
		anchors.add(count === 0 ? slug : `${slug}-${count}`);
	}
	for (const match of text.matchAll(/<a\s+(?:id|name)="([^"]+)"/g)) {
		anchors.add(match[1] ?? '');
	}
	anchorCache.set(file, anchors);
	return anchors;
}

function slugOf(heading: string): string {
	return heading
		.replace(/`/g, '')
		.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
		.toLowerCase()
		.replace(/[^\p{L}\p{M}\p{N}\s_-]/gu, '')
		.replace(/\s/g, '-');
}

/** The text with code blanked out, keeping its lines, so examples aren't read as links or headings */
function withoutCode(text: string): string {
	const blank = (code: string): string => code.replace(/[^\n]/g, ' ');
	return text
		.replace(/^(\s*)(`{3,}|~{3,})[^\n]*\n[\s\S]*?^\s*\2[`~]*\s*$/gm, blank)
		.replace(/(`+)(?!`)[\s\S]*?[^`]\1(?!`)/g, blank);
}

function lineOf(text: string, index: number): number {
	return text.slice(0, index).split('\n').length;
}
