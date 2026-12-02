/**
 * A toggle's Markdown with its blocks, each one line, as a writer writes a new one: `:::toggle Title`, a blank line,
 * the blocks, a blank line and `:::`. Shared by the editor's unit tests and the e2e tests.
 */
export function toggle(title: string, ...blocks: string[]): string {
	const inside = blocks.length > 0 ? ['', blocks.join('\n\n'), ''] : [];
	return [`:::toggle ${title}`, ...inside, ':::'].join('\n');
}
