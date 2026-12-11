import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

/**
 * Checks that the docs' relative links resolve, so a renamed file, heading or test shows up in `pnpm check`:
 *
 * - every relative link in the app's own Markdown names a file or folder that exists, and its `#anchor` a heading or
 *   an `<a id>` in that file
 * - a link to a test whose text is `suite › title` names a test with that title in the file, inside the `describe` of
 *   that name, or `outer › inner › title` for nested ones, as the test runner shows it
 * - a `docs/….md#anchor` named in code or a comment exists too
 * - a sentence that names a size token doesn't also state its value in px, which a change of the token would leave
 *   wrong: the stylesheet owns the value, and the doc names the token
 *
 * Example workspaces, fixtures and corpora hold Markdown that isn't Kioku's docs, so they're left out. Prints each
 * broken link and exits with 1 when there is one.
 */

const APP = path.join(import.meta.dirname, '..');
const SKIP = [
	/^tests\/playground\//,
	/^tests\/e2e\/fixtures\//,
	/\/tests\/corpus\//,
	/\/golden\//,
	/^src-tauri\/src\/modules\/workspace\/seed\//
];
const CODE = /\.(ts|tsx|js|rs)$/;

const problems: string[] = [];
const anchorCache = new Map<string, Set<string>>();
const testCache = new Map<string, TTest[]>();
const files = appFiles().filter((file) => !SKIP.some((pattern) => pattern.test(file)));

for (const file of files.filter((name) => name.endsWith('.md'))) {
	checkMarkdown(file);
}
for (const file of files.filter((name) => CODE.test(name))) {
	checkCode(file);
}
const tokenValues = pxTokens();
for (const file of files.filter((name) => name.endsWith('.md'))) {
	checkTokenValues(file);
}

if (problems.length > 0) {
	console.error(problems.join('\n'));
	console.error(`\n${problems.length} doc problem${problems.length === 1 ? '' : 's'}`);
	process.exit(1);
}
console.log("Every doc link resolves, and no doc states a token's value");

// MARK: - Checks

/** The tokens whose value is a length in px, by name, from the library's and the app's stylesheets */
function pxTokens(): Map<string, string> {
	const values = new Map<string, string>();
	for (const sheet of [
		'src/components/tokens/macos.css',
		'src/components/tokens/tokens.css',
		'src/styles.css'
	]) {
		const text = readFileSync(path.join(APP, sheet), 'utf8');
		// `--x: 2px;`, or a size that follows Interface size, `--x: round(calc(40px * var(--ui-scale)), 1px);`
		for (const match of text.matchAll(
			/^\s*(--[\w-]+)\s*:\s*(?:round\(calc\()?(\d+(?:\.\d+)?px)(?:\s*\*\s*var\(--ui-scale\)\),\s*1px\))?\s*;/gm
		)) {
			values.set(match[1] ?? '', match[2] ?? '');
		}
	}
	return values;
}

function checkTokenValues(file: string): void {
	const source = readFileSync(path.join(APP, file), 'utf8');
	// A sentence ends at a full stop, a semicolon or a line's end
	for (const sentence of source.matchAll(/[^\n.;]+(?:\.(?=\S)[^\n.;]*)*/g)) {
		const text = sentence[0];
		const stated = new Set(text.match(/(?<![\w.-])\d+(?:\.\d+)?px/g));
		for (const token of new Set(
			[...text.matchAll(/`[^`]*?(--[\w-]+)[^`]*`/g)].map((match) => match[1] ?? '')
		)) {
			const value = tokenValues.get(token);
			if (value != null && stated.has(value)) {
				problems.push(
					`${file}:${lineOf(source, sentence.index)}: names ${token} with its value, ${value}; name the token alone`
				);
			}
		}
	}
}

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
	// [text](target), skipping web and mail targets below. The text may hold brackets of its own, such as a test's
	// `[TX5]`.
	for (const match of text.matchAll(
		/\[((?:[^[\]\\]|\\.|\[(?:[^[\]\\]|\\.)*\])*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g
	)) {
		const label = source.slice(match.index + 1, match.index + 1 + (match[1] ?? '').length);
		const target = match[2] ?? '';
		if (/^[a-z][a-z0-9+.-]*:/i.test(target)) {
			continue;
		}
		const line = lineOf(text, match.index);
		checkTarget(file, line, target);
		const name = testName(label);
		if (name != null && /\.(e2e|test)\.ts$/.test(target.split('#')[0] ?? '')) {
			checkTestName(file, line, target, name);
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

function checkTestName(file: string, line: number, target: string, name: TTestName): void {
	const testFile = path.resolve(path.dirname(path.join(APP, file)), target.split('#')[0] ?? '');
	if (!existsSync(testFile)) {
		return;
	}
	const tests = testsOf(testFile, readFileSync(testFile, 'utf8'));
	// What a template fills in is looked for in the file as the test runner shows it, with its string escapes read
	const source = readFileSync(testFile, 'utf8').replace(/\\(["'`\\])/g, '$1');
	const titled = tests.filter((test) => fits(source, test.title, name.title));
	if (titled.length === 0) {
		problems.push(`${file}:${line}: ${path.basename(testFile)} has no test "${name.title}"`);
		return;
	}
	const isInSuite = titled.some(
		(test) =>
			test.suites.length === name.suites.length &&
			test.suites.every((suite, i) => fits(source, suite, name.suites[i] ?? ''))
	);
	if (!isInSuite) {
		const suites = titled.map((test) => test.suites.map(shown).join(' › ') || '(none)');
		problems.push(
			`${file}:${line}: "${name.title}" is in ${path.basename(testFile)}'s "${suites.join('" or "')}", not "${name.suites.join(' › ')}"`
		);
	}
}

// MARK: - Helpers

interface TTestName {
	suites: string[];
	title: string;
}

/**
 * A name as the source writes it: a string, the literal parts of a template around what it fills in, or `null` for one
 * in a variable
 */
type TWritten = string | string[] | null;

interface TTest {
	/** Its `describe`s, outermost first */
	suites: TWritten[];
	title: TWritten;
}

/** A test's name from a link's text `suite › title`, without the `@smoke` or `@visual` tag the docs leave out */
function testName(label: string): TTestName | null {
	const parts = label.split(' › ').map((part) => part.replace(/\\(.)/g, '$1').trim());
	if (parts.length < 2) {
		return null;
	}
	return { suites: parts.slice(0, -1), title: parts.at(-1) ?? '' };
}

/** The tests a file names, each with the `describe`s around it, read with TypeScript's parser */
function testsOf(file: string, source: string): TTest[] {
	const cached = testCache.get(file);
	if (cached != null) {
		return cached;
	}
	const tests: TTest[] = [];
	const visit = (node: ts.Node, suites: TWritten[]): void => {
		if (ts.isCallExpression(node)) {
			// `it.each(cases)(title, …)` names its tests as `it` does
			const each = ts.isCallExpression(node.expression)
				? node.expression.expression.getText(parsed)
				: '';
			const callee = each.endsWith('.each')
				? each.slice(0, -'.each'.length)
				: node.expression.getText(parsed);
			const name = node.arguments[0];
			if (
				name != null &&
				/^(test\.)?describe(\.(serial|parallel|only|skip|fixme))?$/.test(callee)
			) {
				const inner = [...suites, written(name)];
				node.arguments.slice(1).forEach((argument) => visit(argument, inner));
				return;
			}
			if (name != null && /^(test|it)(\.(only|skip|fixme|fail))?$/.test(callee)) {
				tests.push({ suites, title: written(name) });
			}
		}
		ts.forEachChild(node, (child) => visit(child, suites));
	};
	const parsed = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
	visit(parsed, []);
	testCache.set(file, tests);
	return tests;
}

function written(node: ts.Node): TWritten {
	if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
		return node.text;
	}
	if (ts.isTemplateExpression(node)) {
		return [node.head.text, ...node.templateSpans.map((span) => span.literal.text)];
	}
	return null;
}

function shown(name: TWritten): string {
	if (name == null) {
		return '…';
	}
	return typeof name === 'string' ? name : name.join('${…}');
}

/**
 * Whether `text` is the name as written, also without a trailing `@smoke` or `@visual`. A template fits when the text
 * fits it and every part filled in is itself in the file, or fits a template in turn, such as the keyboard cases'
 * `${caseName(item)} [${item.id}]`.
 */
function fits(source: string, name: TWritten, text: string): boolean {
	// A name in a variable, such as the keyboard cases', fits a string or a template anywhere in the file
	if (name == null) {
		return source.includes(text) || fitsTemplate(source, text, 0);
	}
	// `it.each`'s `%s` and the like are filled in as a template's parts are
	const written = typeof name === 'string' ? name.split(/%[sdifjo]/) : name;
	const parts = written.map((part, i) =>
		i === written.length - 1 ? part.replace(/\s+@(smoke|visual)$/, '') : part
	);
	if (parts.length === 1) {
		return parts[0] === text;
	}
	const pattern = parts.map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('(.+)');
	const filled = new RegExp(`^${pattern}$`).exec(text);
	return filled?.slice(1).every((part) => fitsTemplate(source, part, 1)) === true;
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
