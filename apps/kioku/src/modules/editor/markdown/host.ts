import { commands } from '@/environment';
import type { TEditDocument, TMdDocument, TMdOutput } from './ast';

/**
 * What the kernel asks of Kioku's Markdown engine, `crates/kioku-markdown`: read a page's text into its tree, and
 * write the editor's tree back over the text it was read from. The kernel calls nothing else of the app for its
 * text, so tests answer these from fixtures.
 */
export interface TMarkdownHost {
	parse: (text: string) => Promise<TMdDocument>;
	/** Rejects when the crate can't write the tree or its write guard refuses the result */
	serialize: (edit: TEditDocument, original: string) => Promise<TMdOutput>;
}

/** The engine through the app's `parse_page` and `serialize_page` commands, see `src-tauri/src/modules/markdown` */
export const markdownHost: TMarkdownHost = {
	parse: async (text) => JSON.parse(await commands.parsePage(text)) as TMdDocument,
	serialize: async (edit, original) =>
		JSON.parse(await commands.serializePage(JSON.stringify(edit), original)) as TMdOutput
};
