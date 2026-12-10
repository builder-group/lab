import type { TitleInput } from '@/environment';

/** A page's title as a field has it typed, which a `TLineEdit` of the editor's line is */
export interface TTypedTitle {
	/** The title while it is only text, `null` with a date mention or a page link in it */
	text: string | null;
	/** The editor's inline nodes, JSON, of a title with one */
	content?: string;
}

/** The title typed, as Rust takes one */
export function titleInput(title: TTypedTitle): TitleInput {
	return title.text != null ? { text: title.text } : { content: title.content ?? '[]' };
}

/** Whether nothing but spaces is typed, which names no page */
export function isBlankTitle(title: TTypedTitle): boolean {
	return title.text?.trim() === '';
}
