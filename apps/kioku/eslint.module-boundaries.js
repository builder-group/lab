import fs from 'node:fs';
import path from 'node:path';

const SRC = path.join(import.meta.dirname, 'src');
const MODULES = path.join(SRC, 'modules');
/** The one file outside the modules that imports one: the entry, which renders the shell */
const ENTRY = path.join(SRC, 'main.tsx');

/**
 * Imports that reach into another module past its `index.ts`, by importing file (relative to `src/`) and the import
 * as written. Each is a boundary still to fix: move what it imports into the module's index, or the code to where it
 * belongs, and remove the entry.
 *
 * @type {Record<string, string[]>}
 */
export const ALLOWED_DEEP_IMPORTS = {};

/**
 * `kioku/module-boundaries`: code outside a module under `src/modules/` imports it only through its `index.ts`,
 * as `../<module>` or `@/modules/<module>`, never a file inside it. Within a module, imports are direct. Modules
 * don't import each other in a cycle: an import of another module is reported when that module already reaches
 * the importing one, counting type-only imports and tests, see `moduleGraph`. What the modules build on,
 * `components`, `lib`, `hooks` and `environment`, imports no module, and only the entry, `main.tsx`, does.
 *
 * @type {import('eslint').Rule.RuleModule}
 */
const moduleBoundaries = {
	meta: {
		type: 'problem',
		messages: {
			deep: "'{{source}}' reaches into the {{module}} module. Import it from the module's index instead.",
			cycle:
				"'{{source}}' makes a cycle: {{cycle}}. Move what both need into the module the others build on.",
			layer:
				"'{{source}}' imports the {{module}} module from code the modules build on. Move what it needs out of the module, or the code into it."
		},
		schema: []
	},
	create(context) {
		const file = context.filename;
		const fromModule = moduleOf(file);
		const allowed = ALLOWED_DEEP_IMPORTS[path.relative(SRC, file)] ?? [];

		/** @param {import('estree').Node | null | undefined} node */
		function check(node) {
			if (node?.type !== 'Literal' || typeof node.value !== 'string') {
				return;
			}
			const source = node.value;
			const target = resolve(file, source);
			if (target == null) {
				return;
			}
			const toModule = moduleOf(target);
			if (toModule == null || toModule === fromModule) {
				return;
			}
			if (fromModule == null && file !== ENTRY) {
				context.report({ node, messageId: 'layer', data: { source, module: toModule } });
				return;
			}
			const back = fromModule == null ? null : pathBetween(moduleGraph(), toModule, fromModule);
			if (back != null) {
				const cycle = [fromModule, ...back].join(' → ');
				context.report({ node, messageId: 'cycle', data: { source, cycle } });
			}
			const inside = path.relative(path.join(MODULES, toModule), target);
			if (inside === '' || inside === 'index' || inside === 'index.ts') {
				return;
			}
			if (allowed.includes(source)) {
				return;
			}
			context.report({ node, messageId: 'deep', data: { source, module: toModule } });
		}

		return {
			ImportDeclaration: (node) => check(node.source),
			ExportAllDeclaration: (node) => check(node.source),
			ExportNamedDeclaration: (node) => check(node.source),
			ImportExpression: (node) => check(node.source)
		};
	}
};

// Read again when older than this, so an editor's lint server sees imports changed in other files
const GRAPH_TTL_MS = 2000;
// An import's or export's source as written: `from '…'`, and `import('…')`
const IMPORT_SOURCE = /\bfrom\s+['"]([^'"]+)['"]|\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g;

/** @type {{ at: number, graph: Map<string, Set<string>> } | null} */
let graphCache = null;

/**
 * Which modules each module imports, read from every file under `src/modules/`, tests and type-only imports
 * included. A lint rule sees one file at a time, so the rule reads the others' imports from disk as text.
 *
 * @returns {Map<string, Set<string>>}
 */
function moduleGraph() {
	const now = Date.now();
	if (graphCache != null && now - graphCache.at < GRAPH_TTL_MS) {
		return graphCache.graph;
	}
	/** @type {Map<string, Set<string>>} */
	const graph = new Map();
	for (const file of sourceFiles(MODULES)) {
		const from = moduleOf(file);
		if (from == null) {
			continue;
		}
		const text = fs.readFileSync(file, 'utf8');
		for (const match of text.matchAll(IMPORT_SOURCE)) {
			const target = resolve(file, match[1] ?? match[2] ?? '');
			const to = target == null ? null : moduleOf(target);
			if (to != null && to !== from) {
				graph.set(from, (graph.get(from) ?? new Set()).add(to));
			}
		}
	}
	graphCache = { at: now, graph };
	return graph;
}

/** The TypeScript files below `folder` */
function sourceFiles(folder) {
	return fs.readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
		const full = path.join(folder, entry.name);
		if (entry.isDirectory()) {
			return sourceFiles(full);
		}
		return /\.tsx?$/.test(entry.name) ? [full] : [];
	});
}

/** The modules from `from` to `to` along imports, both included, `null` when `to` isn't reached */
function pathBetween(graph, from, to) {
	/** @type {Map<string, string | null>} */
	const cameFrom = new Map([[from, null]]);
	const queue = [from];
	while (queue.length > 0) {
		const current = queue.shift() ?? '';
		if (current === to) {
			const steps = [];
			for (let at = current; at != null; at = cameFrom.get(at) ?? null) {
				steps.unshift(at);
			}
			return steps;
		}
		for (const next of graph.get(current) ?? []) {
			if (!cameFrom.has(next)) {
				cameFrom.set(next, current);
				queue.push(next);
			}
		}
	}
	return null;
}

const EDITOR = path.join(MODULES, 'editor');
const BLOCKS = path.join(EDITOR, 'blocks');

/** What every block may import from the app besides the block core: its UI components, their helpers and hooks */
const BLOCK_APP_IMPORTS = [
	path.join(SRC, 'components'),
	path.join(SRC, 'lib'),
	path.join(SRC, 'hooks')
];

/** The packages every block may import */
const BLOCK_PACKAGES = ['react', 'lucide-react'];

/** The render libraries a block folder brings for itself, by folder */
const BLOCK_LIBRARIES = { math: ['katex'], mermaid: ['mermaid'], media: ['yaml'] };

/**
 * `kioku/block-imports`: a block folder under `editor/blocks/` builds only on the block core, `editor/spec`'s
 * `index.ts`. Besides it, a block imports its own folder, the media blocks' shared parts in `blocks/media`,
 * `@/components`, `@/lib` and `@/hooks`, React, Lucide's icons and its own render library from `BLOCK_LIBRARIES`. Never the
 * kernel (`model`, `markdown`, `view`, `ops`, `chrome`, `state`), ProseMirror, another module or `@/environment`,
 * so a block could later come from outside the app. `blocks/index.ts` lists the block folders.
 *
 * @type {import('eslint').Rule.RuleModule}
 */
const blockImports = {
	meta: {
		type: 'problem',
		messages: {
			kernel:
				"'{{source}}' reaches past the block core. Blocks import the editor and the app only through '{{spec}}'.",
			package:
				"'{{source}}' isn't a package blocks may import. Add a block's own render library to BLOCK_LIBRARIES."
		},
		schema: []
	},
	create(context) {
		const file = context.filename;
		const folder = path.relative(BLOCKS, file).split(path.sep);
		// A file in a block's folder, or `blocks/index.ts` when it has no folder
		const own = folder.length > 1 ? path.join(BLOCKS, folder[0] ?? '') : null;
		const libraries = BLOCK_LIBRARIES[folder[0] ?? ''] ?? [];
		const spec = path.relative(path.dirname(file), path.join(EDITOR, 'spec'));

		/** @param {import('estree').Node | null | undefined} node */
		function check(node) {
			if (node?.type !== 'Literal' || typeof node.value !== 'string') {
				return;
			}
			const source = node.value;
			const target = resolve(file, source);
			if (target == null) {
				if (![...BLOCK_PACKAGES, ...libraries].includes(packageOf(source))) {
					context.report({ node, messageId: 'package', data: { source } });
				}
				return;
			}
			const isAllowed =
				isInside(target, own ?? BLOCKS) ||
				isInside(target, path.join(BLOCKS, 'media')) ||
				isIndex(target, path.join(EDITOR, 'spec')) ||
				BLOCK_APP_IMPORTS.some((allowed) => isIndex(target, allowed));
			if (!isAllowed) {
				context.report({ node, messageId: 'kernel', data: { source, spec } });
			}
		}

		return {
			ImportDeclaration: (node) => check(node.source),
			ExportAllDeclaration: (node) => check(node.source),
			ExportNamedDeclaration: (node) => check(node.source),
			ImportExpression: (node) => check(node.source)
		};
	}
};

/** Whether `target` is `folder` or a file under it */
function isInside(target, folder) {
	const relative = path.relative(folder, target);
	return !relative.startsWith('..') && !path.isAbsolute(relative);
}

/** Whether `target` is `folder` imported through its `index.ts` */
function isIndex(target, folder) {
	const inside = path.relative(folder, target);
	return inside === '' || inside === 'index' || inside === 'index.ts';
}

/** The package an import names, such as `katex` for `katex/dist/katex.min.css` */
function packageOf(source) {
	const parts = source.split('/');
	return source.startsWith('@') ? parts.slice(0, 2).join('/') : (parts[0] ?? source);
}

/** The absolute path an app import points at, `null` for a package */
function resolve(file, source) {
	if (source.startsWith('@/')) {
		return path.join(SRC, source.slice(2));
	}
	if (source.startsWith('.')) {
		return path.resolve(path.dirname(file), source);
	}
	return null;
}

/** The module a path is in, `null` outside `src/modules/` */
function moduleOf(file) {
	const relative = path.relative(MODULES, file);
	if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) {
		return null;
	}
	return relative.split(path.sep)[0] ?? null;
}

export const kiokuPlugin = {
	rules: { 'module-boundaries': moduleBoundaries, 'block-imports': blockImports }
};
