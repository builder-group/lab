import { commands } from '@/environment';
import type { TEditDocument, TMdDocument, TMdOutput } from './ast';

/**
 * What the kernel asks of Kioku's Markdown engine, `crates/kioku-markdown`: read a page's text into its tree, and
 * write the editor's tree back over the text it was read from. The kernel calls nothing else of the app for its
 * text, so tests answer these from fixtures.
 */
export interface TMarkdownHost {
	parse: (text: string) => Promise<TMdDocument>;
	/**
	 * Rejects when the crate can't write the tree or its write guard refuses the result. Asked to write `isPlainly`, it
	 * writes a block that would be refused as plain text instead, which the answer's `is_plain` says.
	 */
	serialize: (edit: TEditDocument, original: string, isPlainly?: boolean) => Promise<TMdOutput>;
}

/** The engine through the app's `parse_page` and `serialize_page` commands, see `src-tauri/src/modules/markdown` */
export const markdownHost: TMarkdownHost = {
	parse: async (text) => JSON.parse(await commands.parsePage(text)) as TMdDocument,
	serialize: async (edit, original, isPlainly = false) =>
		JSON.parse(await commands.serializePage(JSON.stringify(edit), original, isPlainly)) as TMdOutput
};

/**
 * The engine, answering `text` with `parsed`, what `parse_page` answered for it when the page was read, see
 * `read_page`, so opening a page asks Rust once rather than again for its tree
 */
export function readMarkdownHost(text: string, parsed: string): TMarkdownHost {
	return {
		...markdownHost,
		parse: async (asked) =>
			asked === text ? (JSON.parse(parsed) as TMdDocument) : markdownHost.parse(asked)
	};
}
