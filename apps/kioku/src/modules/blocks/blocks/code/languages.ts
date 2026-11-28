/**
 * The languages the code block's picker offers, by the name it shows and the fence name it writes. Any other
 * fence name is kept as written and highlighted when Shiki knows it.
 */
export const CODE_LANGUAGES: readonly TCodeLanguage[] = [
	{ label: 'Plain text', id: '' },
	{ label: 'Bash', id: 'bash' },
	{ label: 'C', id: 'c' },
	{ label: 'C#', id: 'csharp' },
	{ label: 'C++', id: 'cpp' },
	{ label: 'CSS', id: 'css' },
	{ label: 'Dart', id: 'dart' },
	{ label: 'Diff', id: 'diff' },
	{ label: 'Docker', id: 'dockerfile' },
	{ label: 'Elixir', id: 'elixir' },
	{ label: 'Go', id: 'go' },
	{ label: 'GraphQL', id: 'graphql' },
	{ label: 'Haskell', id: 'haskell' },
	{ label: 'HTML', id: 'html' },
	{ label: 'Java', id: 'java' },
	{ label: 'JavaScript', id: 'js' },
	{ label: 'JSON', id: 'json' },
	{ label: 'JSX', id: 'jsx' },
	{ label: 'Kotlin', id: 'kotlin' },
	{ label: 'LaTeX', id: 'latex' },
	{ label: 'Lua', id: 'lua' },
	{ label: 'Makefile', id: 'makefile' },
	{ label: 'Markdown', id: 'markdown' },
	// A diagram block of its own, see the Mermaid block
	{ label: 'Mermaid', id: 'mermaid' },
	{ label: 'Objective-C', id: 'objective-c' },
	{ label: 'PHP', id: 'php' },
	{ label: 'PowerShell', id: 'powershell' },
	{ label: 'Python', id: 'python' },
	{ label: 'R', id: 'r' },
	{ label: 'Ruby', id: 'ruby' },
	{ label: 'Rust', id: 'rust' },
	{ label: 'Scala', id: 'scala' },
	{ label: 'Shell', id: 'sh' },
	{ label: 'SQL', id: 'sql' },
	{ label: 'Swift', id: 'swift' },
	{ label: 'TOML', id: 'toml' },
	{ label: 'TSX', id: 'tsx' },
	{ label: 'TypeScript', id: 'ts' },
	{ label: 'XML', id: 'xml' },
	{ label: 'YAML', id: 'yaml' },
	{ label: 'Zig', id: 'zig' }
];

export interface TCodeLanguage {
	label: string;
	/** The fence name, empty for plain text */
	id: string;
}
