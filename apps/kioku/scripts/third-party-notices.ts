import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/**
 * Writes THIRD_PARTY_NOTICES.md: every Rust crate the app's binary is built from and every JavaScript package the
 * window ships, the bundled fonts among them, with their licenses and the license texts they come with.
 *
 * - The crates are the normal dependencies of the `kioku` crate on macOS, read from `cargo metadata`, so build and
 *   test dependencies are left out. Kioku's own crates are under its own license and aren't listed.
 * - The packages are the production dependencies in `package.json` and theirs, read from `pnpm licenses`. That is a
 *   little more than the bundle holds, never less.
 * - Texts are read from each crate's or package's own license files, and a text several of them share is printed once.
 *
 * `pnpm notices` writes the file; `pnpm notices --check` fails when it is stale, which `pnpm check:full` runs. It reads
 * what is installed and downloads nothing.
 */

const APP = path.join(import.meta.dirname, '..');
const OUT = path.join(APP, 'THIRD_PARTY_NOTICES.md');
const PLATFORMS = ['aarch64-apple-darwin', 'x86_64-apple-darwin'];
const LICENSE_FILE = /^(licen[cs]e|copying|notice|copyright|unlicense|ofl)([-._].*)?$/i;

interface TDependency {
	name: string;
	version: string;
	license: string;
	/** Where its source is published, for one without license files */
	url: string | null;
	dir: string;
	/** Set for a crate built from a git repository rather than its registry: the repository and the commit */
	git?: { url: string; commit: string };
}

const isCheck = process.argv.includes('--check');
const crates = rustCrates();
const packages = jsPackages();
const text = render(crates, packages);

if (isCheck) {
	const current = existsSync(OUT) ? readFileSync(OUT, 'utf8') : '';
	if (current !== text) {
		console.error('THIRD_PARTY_NOTICES.md is stale: run `pnpm notices` and commit it');
		process.exit(1);
	}
	console.log('THIRD_PARTY_NOTICES.md is current');
} else {
	writeFileSync(OUT, text);
	console.log(
		`Wrote THIRD_PARTY_NOTICES.md: ${crates.length} crates and ${packages.length} packages`
	);
}

// MARK: - Rust

interface TCargoPackage {
	id: string;
	name: string;
	version: string;
	license: string | null;
	license_file: string | null;
	repository: string | null;
	source: string | null;
	manifest_path: string;
}

interface TCargoMetadata {
	packages: TCargoPackage[];
	workspace_members: string[];
	resolve: {
		nodes: {
			id: string;
			deps: { pkg: string; dep_kinds: { kind: string | null }[] }[];
		}[];
	};
}

function rustCrates(): TDependency[] {
	const metadata = JSON.parse(
		execFileSync(
			'cargo',
			[
				'metadata',
				'--format-version',
				'1',
				'--locked',
				'--offline',
				...PLATFORMS.flatMap((platform) => ['--filter-platform', platform])
			],
			{ cwd: APP, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }
		)
	) as TCargoMetadata;
	const byId = new Map(metadata.packages.map((cargoPackage) => [cargoPackage.id, cargoPackage]));
	const nodes = new Map(metadata.resolve.nodes.map((node) => [node.id, node]));
	const own = new Set(metadata.workspace_members);
	const app = metadata.packages.find(
		(cargoPackage) => cargoPackage.name === 'kioku' && own.has(cargoPackage.id)
	);
	if (app == null) {
		throw new Error('cargo metadata has no `kioku` crate');
	}

	// What the binary links: normal dependencies, followed through Kioku's own crates
	const reached = new Set<string>([app.id]);
	const queue = [app.id];
	while (queue.length > 0) {
		const node = nodes.get(queue.pop() ?? '');
		for (const dep of node?.deps ?? []) {
			if (!reached.has(dep.pkg) && dep.dep_kinds.some((kind) => kind.kind == null)) {
				reached.add(dep.pkg);
				queue.push(dep.pkg);
			}
		}
	}

	return [...reached]
		.filter((id) => !own.has(id))
		.map((id) => {
			const cargoPackage = byId.get(id);
			if (cargoPackage == null) {
				throw new Error(`cargo metadata lists no package ${id}`);
			}
			const dir = path.dirname(cargoPackage.manifest_path);
			return {
				name: cargoPackage.name,
				version: cargoPackage.version,
				license: cargoPackage.license ?? 'see its license file',
				url:
					cargoPackage.repository ??
					`https://crates.io/crates/${cargoPackage.name}/${cargoPackage.version}`,
				dir,
				git: gitSource(cargoPackage.source)
			};
		})
		.sort(byNameAndVersion);
}

/** A `git+<url>?rev=…#<commit>` source as its repository and commit */
function gitSource(source: string | null): TDependency['git'] {
	const match = source?.match(/^git\+([^?#]+)(?:\?[^#]*)?#([0-9a-f]+)$/);
	return match?.[1] != null && match[2] != null ? { url: match[1], commit: match[2] } : undefined;
}

// MARK: - JavaScript

interface TPnpmLicense {
	name: string;
	versions: string[];
	paths: string[];
	license: string;
	homepage?: string;
}

function jsPackages(): TDependency[] {
	const groups = JSON.parse(
		execFileSync('pnpm', ['licenses', 'list', '--prod', '--json'], {
			cwd: APP,
			encoding: 'utf8',
			maxBuffer: 64 * 1024 * 1024
		})
	) as Record<string, TPnpmLicense[]>;
	return Object.values(groups)
		.flat()
		.flatMap((entry) =>
			entry.versions.map((version, index) => ({
				name: entry.name,
				version,
				license: entry.license,
				url: entry.homepage ?? `https://www.npmjs.com/package/${entry.name}/v/${version}`,
				dir: entry.paths[index] ?? entry.paths[0] ?? ''
			}))
		)
		.sort(byNameAndVersion);
}

// MARK: - Rendering

function render(rustList: TDependency[], jsList: TDependency[]): string {
	// Each distinct text once, numbered in the order the lists first use it
	const texts: { text: string; users: string[] }[] = [];
	const textIndex = new Map<string, number>();
	const standard = standardTexts([...rustList, ...jsList]);
	const textsOf = (dependency: TDependency): number[] =>
		withStandard(licenseTexts(dependency.dir), dependency.license, standard).map((text) => {
			const key = text.replace(/\s+/g, ' ').trim();
			let index = textIndex.get(key);
			if (index == null) {
				index = texts.length;
				textIndex.set(key, index);
				texts.push({ text, users: [] });
			}
			texts[index]?.users.push(`${dependency.name} ${dependency.version}`);
			return index + 1;
		});

	const table = (list: TDependency[]): string[] => [
		'| Name | Version | License | Text |',
		'| --- | --- | --- | --- |',
		...list.map((dependency) => {
			const numbers = textsOf(dependency);
			const where =
				numbers.length > 0
					? numbers.map((number) => `[${number}](#text-${number})`).join(', ')
					: `not in its release, see [its source](${dependency.url})`;
			return `| ${cell(dependency.name)} | ${dependency.version} | ${cell(dependency.license)} | ${where} |`;
		})
	];

	const fromGit = rustList.filter((dependency) => dependency.git != null);
	const lines = [
		'# Third-party notices',
		'',
		'Kioku is licensed under the GNU Affero General Public License v3.0, see [LICENSE](LICENSE). It is built from the',
		'third-party software below, each under its own license, whose text follows the lists.',
		'',
		'This file is generated by `pnpm notices` from `Cargo.lock` and the installed packages. Run it again after a',
		'dependency changes, rather than editing this file.',
		'',
		'## Rust crates',
		'',
		'The crates the `kioku` binary is built from, on macOS.',
		'',
		...fromGit.flatMap((dependency) => [
			`${dependency.name} ${dependency.version} is built from the git repository ${dependency.git?.url} at commit \`${dependency.git?.commit}\`, not from crates.io. Its license applies to that source.`,
			''
		]),
		...table(rustList),
		'',
		'## JavaScript packages',
		'',
		"The packages in the window's bundle, with the Inter and Geist Mono fonts, and what they depend on.",
		'',
		...table(jsList),
		'',
		'## License texts',
		''
	];
	texts.forEach(({ text, users }, index) => {
		const fence = '`'.repeat(Math.max(3, longestRun(text, '`') + 1));
		lines.push(
			`### <a id="text-${index + 1}"></a>Text ${index + 1}`,
			'',
			`Used by ${users.join(', ')}.`,
			'',
			fence,
			text.trimEnd(),
			fence,
			''
		);
	});
	return lines.join('\n');
}

/**
 * The Apache 2.0 and MPL 2.0 texts, which name no copyright holder and so read the same for every user, from the
 * first dependency that ships each
 */
function standardTexts(list: TDependency[]): Map<string, string> {
	const found = new Map<string, string>();
	for (const dependency of list) {
		for (const text of licenseTexts(dependency.dir)) {
			if (
				!found.has('Apache-2.0') &&
				/^\s*Apache License\s+Version 2\.0, January 2004/.test(text)
			) {
				found.set('Apache-2.0', text);
			}
			if (!found.has('MPL-2.0') && /^\s*Mozilla Public License,? Version 2\.0/.test(text)) {
				found.set('MPL-2.0', text);
			}
		}
	}
	return found;
}

/**
 * A dependency's own texts, or for one that ships none, the standard text of a license it offers that names no
 * copyright holder
 */
function withStandard(texts: string[], license: string, standard: Map<string, string>): string[] {
	if (texts.length > 0) {
		return texts;
	}
	const offered = license.replace(/[()]/g, ' ').split(/\s+OR\s+/);
	for (const id of ['Apache-2.0', 'MPL-2.0']) {
		const text = standard.get(id);
		if (text != null && offered.some((option) => option.trim() === id)) {
			return [text];
		}
	}
	return [];
}

/** The license files at the top of a crate or package, in name order */
function licenseTexts(dir: string): string[] {
	if (dir === '' || !existsSync(dir)) {
		return [];
	}
	return readdirSync(dir)
		.filter((name) => LICENSE_FILE.test(name) && statSync(path.join(dir, name)).isFile())
		.sort()
		.map((name) => readFileSync(path.join(dir, name), 'utf8').replace(/\r\n?/g, '\n'))
		.filter((text) => text.trim() !== '');
}

function byNameAndVersion(a: TDependency, b: TDependency): number {
	return a.name.localeCompare(b.name, 'en') || a.version.localeCompare(b.version, 'en');
}

function cell(text: string): string {
	return text.replace(/\|/g, '\\|');
}

function longestRun(text: string, char: string): number {
	let longest = 0;
	let run = 0;
	for (const c of text) {
		run = c === char ? run + 1 : 0;
		longest = Math.max(longest, run);
	}
	return longest;
}
