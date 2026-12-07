/**
 * The languages the code block's picker offers, by the name it shows and the fence name it writes. Any other
 * fence name is kept as written and highlighted when Shiki knows it.
 */
export const CODE_LANGUAGES: readonly TCodeLanguage[] = [
	{ label: 'Plain text', id: '' },
	{ label: 'Bash', id: 'bash' },
	{ label: 'C', id: 'c' },
	{ label: 'C#', id: 'csharp', aliases: ['cs'] },
	{ label: 'C++', id: 'cpp', aliases: ['c++'] },
	{ label: 'CSS', id: 'css' },
	{ label: 'Dart', id: 'dart' },
	{ label: 'Diff', id: 'diff' },
	{ label: 'Docker', id: 'dockerfile', aliases: ['docker'] },
	{ label: 'Elixir', id: 'elixir' },
	{ label: 'Go', id: 'go', aliases: ['golang'] },
	{ label: 'GraphQL', id: 'graphql' },
	{ label: 'Haskell', id: 'haskell', aliases: ['hs'] },
	{ label: 'HTML', id: 'html' },
	{ label: 'Java', id: 'java' },
	{ label: 'JavaScript', id: 'js', aliases: ['javascript'] },
	{ label: 'JSON', id: 'json' },
	{ label: 'JSX', id: 'jsx' },
	{ label: 'Kotlin', id: 'kotlin', aliases: ['kt'] },
	{ label: 'LaTeX', id: 'latex', aliases: ['tex'] },
	{ label: 'Lua', id: 'lua' },
	{ label: 'Makefile', id: 'makefile' },
	{ label: 'Markdown', id: 'markdown', aliases: ['md'] },
	// A diagram block of its own, see the Mermaid block
	{ label: 'Mermaid', id: 'mermaid' },
	{ label: 'Objective-C', id: 'objective-c', aliases: ['objc'] },
	{ label: 'PHP', id: 'php' },
	{ label: 'PowerShell', id: 'powershell', aliases: ['ps1'] },
	{ label: 'Python', id: 'python', aliases: ['py'] },
	{ label: 'R', id: 'r' },
	{ label: 'Ruby', id: 'ruby', aliases: ['rb'] },
	{ label: 'Rust', id: 'rust', aliases: ['rs'] },
	{ label: 'Scala', id: 'scala' },
	{ label: 'Shell', id: 'sh', aliases: ['shell'] },
	{ label: 'SQL', id: 'sql' },
	{ label: 'Swift', id: 'swift' },
	{ label: 'TOML', id: 'toml' },
	{ label: 'TSX', id: 'tsx' },
	{ label: 'TypeScript', id: 'ts', aliases: ['typescript'] },
	{ label: 'XML', id: 'xml' },
	{ label: 'YAML', id: 'yaml', aliases: ['yml'] },
	{ label: 'Zig', id: 'zig' }
];

export interface TCodeLanguage {
	label: string;
	/** The fence name, empty for plain text */
	id: string;
	/** Other names a fence may be written with, shown by the label too, such as `javascript` for `js` */
	aliases?: readonly string[];
}
