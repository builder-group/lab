import tanstack from '@blgc/config/eslint/tanstack';
import { globalIgnores } from 'eslint/config';

/**
 * @see https://eslint.org/docs/latest/use/configure/configuration-files
 * @type {import("eslint").Linter.Config[]}
 */
export default [
	...tanstack,
	globalIgnores(
		['src-tauri/', 'crates/', 'target/', 'dist/', '.local/', 'src/environment/core/wasm/', '**/*.gen.ts'],
		'Ignore Rust files and generated output'
	)
];
