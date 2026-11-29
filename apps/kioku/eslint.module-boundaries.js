import path from 'node:path';

const SRC = path.join(import.meta.dirname, 'src');
const MODULES = path.join(SRC, 'modules');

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
 * as `../<module>` or `@/modules/<module>`, never a file inside it. Within a module, imports are direct.
 *
 * @type {import('eslint').Rule.RuleModule}
 */
const moduleBoundaries = {
	meta: {
		type: 'problem',
		messages: {
			deep: "'{{source}}' reaches into the {{module}} module. Import it from the module's index instead."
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

const EDITOR = path.join(MODULES, 'editor');
const BLOCKS = path.join(EDITOR, 'blocks');

/** What every block may import from the app besides the block core: its UI components and their helpers */
const BLOCK_APP_IMPORTS = [path.join(SRC, 'components'), path.join(SRC, 'lib')];

/** The packages every block may import */
const BLOCK_PACKAGES = ['react', 'lucide-react'];

/** The render libraries a block folder brings for itself, by folder */
const BLOCK_LIBRARIES = { math: ['katex'], mermaid: ['mermaid'] };

/**
 * `kioku/block-imports`: a block folder under `editor/blocks/` builds only on the block core, `editor/spec`'s
 * `index.ts`. Besides it, a block imports its own folder, the media blocks' shared parts in `blocks/media`,
 * `@/components` and `@/lib`, React, Lucide's icons and its own render library from `BLOCK_LIBRARIES`. Never the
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
