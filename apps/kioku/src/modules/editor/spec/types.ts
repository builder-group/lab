import type { LucideIcon } from 'lucide-react';

/**
 * One kind of block, declared as data: how it is written in Markdown, what it holds, its attributes, how it shows
 * and how menus and keys make it. The kernel derives the ProseMirror schema, reading and writing Markdown, the input
 * rules, keys, placeholders and the nesting rules from these, so a spec never sees ProseMirror and a block brings no
 * parser code. See `docs/blocks.md`.
 */
export interface TBlockDefinition {
	/** Stable id, such as `toggle`; written into nothing, files carry the Markdown form */
	id: string;
	/** The name menus show */
	label: string;
	icon: LucideIcon;
	markdown: TBlockMarkdown;
	content: TBlockContent;
	/**
	 * Attributes beyond the Markdown form's own fields. Native fields (a heading's level, a to-do's check, an item's
	 * number, a callout's kind, a code block's info) come from the form; every other attribute is read from and
	 * written to `{key=value}` ending the block's first line. Unknown keys are kept as written.
	 */
	attrs?: Record<string, TAttrSpec>;
	/** Takes Notion's text colour and background, `{color=…}` and `{background=…}` */
	colors?: boolean;
	/** Entries in the `/` menu and Turn into, each with the attributes it presets */
	slash?: TSlashEntry[];
	/** Typed at the start of a line, then a space; and keys that turn the caret's block into it */
	shortcuts?: TShortcut[];
	/** What an empty line of this block says; text says it only while it has the caret */
	placeholder?: string | ((attrs: TBlockAttrs) => string);
	/** Muted text in an open block that holds no blocks yet, which a click or a drop fills */
	emptyHint?: string;
	/** View state the kernel keeps outside the file for this block, see `state/view-state.ts` */
	viewState?: { open: { whenNew: boolean } };
	/** How the block shows around its content; host-defined, see `view/block-view.ts` */
	view?: TBlockView;
}

/**
 * Which node of the Markdown tree the block is. `native` names a CommonMark or GFM form, `directive` a
 * `:::name Title {attrs}` … `:::` container, `fence` a ```` ```kioku-name ```` settings block, `code` a code fence by its
 * language, `*` for any language not claimed by another block.
 */
export type TBlockMarkdown =
	| { native: 'paragraph' | 'heading' | 'quote' | 'callout' | 'rule' }
	| { native: 'item'; list: 'bullet' | 'ordered' | 'todo' }
	| { directive: string }
	| { fence: string }
	| { code: string };

/**
 * What a block holds: nothing but its view (`none`), a line of rich text, a line and nested blocks, or code.
 * Only forms Markdown can nest under may hold blocks: list items, to-dos, toggles, callouts and quotes.
 */
export type TBlockContent = 'none' | { line: 'richText'; holds?: 'blocks' } | { code: true };

export interface TAttrSpec {
	type: 'string' | 'number' | 'boolean';
	default?: string | number | boolean;
}

export type TBlockAttrs = Record<string, unknown>;

export interface TSlashEntry {
	/** The id menus and recent blocks know it by, such as `h2` */
	id: string;
	label: string;
	attrs?: TBlockAttrs;
	/** The Markdown shortcut shown on the right */
	hint?: string;
	keywords?: string[];
}

export interface TShortcut {
	/** Typed at the start of a line: `- ` makes a bulleted item */
	typed?: string[];
	/** A key, in ProseMirror's notation, that turns the caret's or the selected blocks into it */
	keys?: string;
	attrs?: TBlockAttrs;
}

/** The kernel's own ways to show a block; built-in blocks with views of their own come with the block port */
export interface TBlockView {
	/** What stands left of the first line */
	lead?: 'bullet' | 'number' | 'checkbox' | 'triangle' | 'icon';
	/** Classes on the block's element, for its look in `kernel.css` */
	className?: string;
}

/** Declares a block; the identity function, for typing and one place to grow checks */
export function defineBlock(definition: TBlockDefinition): TBlockDefinition {
	return definition;
}

/** Whether a block may hold nested blocks */
export function holdsBlocks(spec: TBlockDefinition | null | undefined): boolean {
	return (
		spec != null &&
		typeof spec.content === 'object' &&
		'line' in spec.content &&
		spec.content.holds === 'blocks'
	);
}

export function hasLine(spec: TBlockDefinition | null | undefined): boolean {
	return spec != null && typeof spec.content === 'object' && 'line' in spec.content;
}

export function isCode(spec: TBlockDefinition | null | undefined): boolean {
	return spec != null && typeof spec.content === 'object' && 'code' in spec.content;
}
