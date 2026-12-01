/**
 * A search snippet on one line, its blocks, such as a callout's title and body, joined with " · " instead of
 * running together. The index holds plain text (`kioku_markdown::search_text`), so every other character stays,
 * `snake_case` and the match marks (`\u0002`, `\u0003`) included.
 */
export function snippetText(text: string): string {
	return text
		.split('\n')
		.map((line) => line.replace(/\s+/g, ' ').trim())
		.filter((line) => line !== '')
		.join(' · ');
}
