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

export const kiokuPlugin = { rules: { 'module-boundaries': moduleBoundaries } };
