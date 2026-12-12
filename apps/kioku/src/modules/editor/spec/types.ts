import type React from 'react';
import type { TIcon } from '@/components';
import type { TSubPageKind } from '../chrome/chrome-host';
import type { TSpan } from '../markdown/ast';
import type { TPortalContext } from '../view/BlockPortals';
import type { TBlockGroup } from './host';
import type { TBlockIcon } from './icons';
import { checkBlock } from './registry';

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
	/** What the block is for, in a sentence, for `kioku mcp`'s guide and a later Blocks page */
	description: string;
	/**
	 * Markdown pages holding the block as Kioku writes it, each ending with a line ending, which `blocks.test.ts` reads
	 * and writes back byte for byte and `kioku mcp`'s guide teaches agents
	 */
	examples: readonly string[];
	icon: TBlockIcon;
	/**
	 * What menus draw in place of `icon` where the block's mark isn't one of the set, such as an app's emoji or image;
	 * agents and the block's data still name `icon`
	 */
	glyph?: TIcon;
	markdown: TBlockMarkdown;
	content: TBlockContent;
	/**
	 * Attributes beyond the Markdown form's own fields. Native fields (a heading's level, a to-do's check, an item's
	 * number, a callout's kind, a code block's info) come from the form; every other attribute is read from and
	 * written to `{key=value}` ending the block's first line, which fences, code, math, tables and rules lack, so
	 * they take native fields only. Unknown keys are kept as written.
	 */
	attrs?: Record<string, TAttrSpec>;
	/** Takes Notion's text color and background, `{color=…}` and `{background=…}` */
	colors?: boolean;
	/**
	 * The background it shows without `{background=…}`, as Notion's callouts are gray. Picking it writes none, and
	 * Default writes `{background=default}`, the block without a fill.
	 */
	defaultBackground?: string;
	/** Entries in the `/` menu and Turn into, each with the attributes it presets */
	slash?: TSlashEntry[];
	/** The `/` menu's group its entries show in, `Basic blocks` when left out */
	group?: TBlockGroup;
	/** Typed at the start of a line, then a space; and keys that turn the caret's block into it */
	shortcuts?: TShortcut[];
	/** What an empty line of this block says, `{key}` standing for an attribute's value, as `Heading {level}` */
	placeholder?: string;
	/**
	 * What an empty line says instead while an attribute is set, by its key, as a toggle with a level says
	 * `Toggle heading {level}`
	 */
	placeholderWhen?: Record<string, string>;
	/** Says the placeholder only while the line has the caret, as Notion's text and to-dos do */
	isPlaceholderAtCaret?: boolean;
	/** Muted text in an open block that holds no blocks yet, which a click or a drop fills */
	emptyHint?: string;
	/** Behavior the kernel gives the block for what it declares, rather than for its id */
	traits?: TBlockTraits;
	/**
	 * The block's own rows, first in its block menu under its name, such as an image's Caption. Its parts carry them
	 * out through `useBlockAction`; `keys` run one on the selected block.
	 */
	actions?: TBlockAction[];
	/**
	 * The settings a person changes, each drawn the same for every block where its `place` says: the block menu, after
	 * the block's own rows, or the block's hover toolbar, as an image's Align
	 */
	options?: TBlockOption[];
	/** How the block shows around its content; host-defined, see `view/block-view.ts` */
	view?: TBlockView;
	/** The files a paste or a drop makes this block for, the first block accepting a file taking it */
	files?: TBlockFiles;
	/**
	 * A row of the menu a pasted web address opens, between Mention and URL, as a bookmark's and an embed's
	 */
	fromUrl?: TBlockFromUrl;
}

/** How a pasted web address makes a block of a link's form */
export interface TBlockFromUrl {
	/** The row's label for `url`, such as "Embed YouTube video", or `null` when the block can't show it */
	label: (url: string) => string | null;
}

/** Which pasted and dropped files make a block, saved beside the page first */
export interface TBlockFiles {
	/** An `<input>`'s `accept`: MIME types such as `image/*`, extensions such as `.pdf`, or `*` for any file */
	accept: string;
	/**
	 * The attribute the file's name goes in, such as a file block's `name` or a PDF's `alt`; the saved file's path is
	 * always `src`
	 */
	nameAs?: string;
}

/**
 * Which node of the Markdown tree the block is. `native` names a CommonMark or GFM form, `image` a paragraph holding
 * only an image, `embed` one holding only `![[page]]` or `![[page#^id]]`, `link` one holding only a web address with
 * `{show=…}`, `directive` a `:::name Title {attrs}` … `:::` container, `fence` a ```` ```kioku.name@N ```` block of
 * data, Kioku's alone, since another owner's fence reads as code, `code` a code fence by its language, `*` for any
 * language not claimed by another block. A fence names the `version` of its own format, as another owner's directive
 * does with its `owner`, `:::acme.quiz@2`; Kioku's own directives leave both out, see `spec/identity.ts`.
 */
export type TBlockMarkdown =
	| {
			native:
				| 'paragraph'
				| 'heading'
				| 'quote'
				| 'callout'
				| 'rule'
				| 'math'
				| 'table'
				| 'file'
				| 'embed';
	  }
	| {
			native: 'image';
			/** The file extensions it claims, such as a video's `mp4`; without, every image no other spec claims */
			extensions?: string[];
	  }
	| { native: 'item'; list: 'bullet' | 'ordered' | 'todo' }
	| { native: 'link'; show: 'card' | 'embed' }
	| ({ directive: string } & TBlockOwner)
	| {
			fence: string;
			/** The newest version of the block's format the spec reads, and the one it writes; a newer one stays as written */
			version: number;
	  }
	| ({ code: string } & TCodeOwner);

/**
 * An app's block, written as a code fence whose language is its identity, ```` ```example.habits.heatmap@1 ````, which
 * the body spec reads as code everywhere and a reader with the app draws in its place (SPEC 9.6). `code` is then the
 * block's name in the app and `owner` the app's id; `owner: '*'` claims every such block no installed app claims, for
 * a device without the app.
 */
export interface TCodeOwner {
	owner?: string;
	/** The newest version of the block's format the spec reads, 1 left out */
	version?: number;
}

/** Who owns a directive, and the newest version of it the spec reads; Kioku's own leave both out */
export interface TBlockOwner {
	/** Another owner's name, such as `acme` or `com.acme`; never `kioku` */
	owner?: string;
	/** The newest version of the block's format the spec reads, 1 left out; a block in a newer one stays as written */
	version?: number;
}

/**
 * What a block holds: nothing but its view (`none`), a line of rich text, a line and nested blocks, code, plain
 * text such as a code block's or an equation's source, or a table's cells. Only forms Markdown can nest under may hold
 * blocks: list items, to-dos, toggles, callouts and quotes.
 */
export type TBlockContent =
	| 'none'
	| { line: 'richText'; holds?: 'blocks' }
	| {
			code: true;
			/** The source a new block starts with */
			initial?: string;
	  }
	| {
			/** Cells of rich text, a header row first; a new one has this many columns and rows, the header included */
			table: { columns: number; rows: number };
	  };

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
	/** What the settings of a block without a line start with, such as a database view's YAML */
	source?: string;
	/**
	 * What the host makes first, whose settings the block then takes in place of `source`, such as Database - Inline's
	 * new database, see `TBlockChromeHost.createSubPage`
	 */
	makes?: TSubPageKind;
	/** The Markdown shortcut shown on the right */
	hint?: string;
	/** Where it comes from, muted on the right where a shortcut goes, such as the app an app's block is of */
	from?: string;
	/** What it is in one short sentence, shown beside its row once that rests, where the label alone doesn't say it */
	about?: string;
	keywords?: string[];
	/** Its own icon in menus, such as H2 for Heading 2; the block's when left out */
	icon?: TBlockIcon;
	/**
	 * Its place among the `/` menu's Suggested, which the blocks used last on the device fill first, for a block people
	 * reach for most after text
	 */
	suggested?: number;
}

export interface TShortcut {
	/**
	 * Typed at the start of a line of text, a heading or an item: `- ` makes a bulleted item. One without a space at
	 * its end, such as `---`, is a whole text line instead and works as typed; a block without a line, such as a
	 * divider, takes the line's place with an empty line below.
	 */
	typed?: string[];
	/** A key, in ProseMirror's notation, that turns the caret's or the selected blocks into it */
	keys?: string;
	attrs?: TBlockAttrs;
}

/**
 * How a block shows around its content. The kernel draws the lead itself; `header`, `preview` and `leadPart` are
 * React parts it renders into the block's element through portals, with the block's attributes and source.
 */
export interface TBlockView {
	/** What stands left of the first line; `resize` is a column's bar on its left edge, which sets its width */
	lead?: 'bullet' | 'number' | 'checkbox' | 'triangle' | 'resize';
	/** Classes on the block's element, for its look in its folder's CSS */
	className?: string;
	/** `data-type` on the block's element, for looks blocks share, such as `math_block` in `view/block-view.css` */
	dataType?: string;
	/** Above the block's code, such as a code block's language picker */
	header?: React.FC<TBlockPartProps>;
	/**
	 * What the block shows of its content: for code, in place of the source until the caret is in it, such as
	 * rendered math; for a block without a line, all of it, such as a database view
	 */
	preview?: React.FC<TBlockPartProps>;
	/** Drawn left of the first line in place of a `lead`, such as a callout's emoji with its picker */
	leadPart?: React.FC<TBlockPartProps>;
	/**
	 * Where a block with code and a preview edits its source: in place of the preview (the default), or in a popover
	 * under the preview, which stays and follows the typing, where Enter is Done, as an equation's
	 */
	source?: 'inline' | 'popover';
	/**
	 * Where the gutter's handle and `+` sit on a block drawn as a box, as Notion's: `top` lines the handle up with the
	 * top of the element it names, such as a code block's card, and `center` centers it on the element, such as a
	 * table's header row. A CSS selector inside the block's element, or `:scope` for the element itself. `first-block`
	 * has it stand on the line of the first block inside, whose own handle it takes the place of, as a synced block's.
	 * Left out, the handle is centered on the block's first line of text.
	 */
	handle?: { top: string } | { center: string } | 'first-block';
	/**
	 * `data-caret-within` on the block's element while the caret is in it, which a block selected in it or the block
	 * itself selected puts there too, so its CSS can show what Notion shows only then, such as a synced block's frame
	 * and label. The CSS reads it under `.ProseMirror-focused`, since a page opened without a caret still has a
	 * selection.
	 */
	marksCaret?: boolean;
}

/** What the kernel's keys, menus and drops do with a block, declared rather than keyed on its id */
export interface TBlockTraits {
	/**
	 * Opens and closes like a toggle, kept as view state outside the file (`state/view-state.ts`): ⌘Enter and its lead
	 * open and close it, ⌘⌥T opens or closes all, Tab into it opens it, and arrows and Delete pass its nested blocks by
	 * while it is closed. `whenNew` opens a new one.
	 */
	open?: { whenNew: boolean };
	/** A boolean attribute that ⌘Enter and a `checkbox` lead flip, as a to-do's `checked` */
	check?: string;
	/** Enter on an empty one turns it into text, as an empty list item leaves its list */
	exitsWhenEmpty?: boolean;
	/**
	 * The number attribute that makes the block a heading of the page's outline at that level, as a heading's `level` or
	 * a toggle heading's `heading`, which Contents, a table of contents and `[[Page#Heading]]` list. A block without it
	 * set, nor a default for it, is no heading.
	 */
	heading?: string;
	/**
	 * A layout block, whose line never shows: `columns` lays its blocks out side by side, `column` is one of them and
	 * has a width. Turn into skips them, blocks dropped beside a column join its row, and the `/` menu makes a row of
	 * `count` columns, each with an empty line.
	 */
	layout?: 'columns' | 'column';
	/**
	 * An original other pages show through embeds of its anchor, as Notion's synced block. Its line never shows and it
	 * holds blocks: the `/` menu makes one around an empty line of text, Turn into wraps the selected blocks in one
	 * through the host's references, which give it its anchor, and Delete goes to its parts as their `delete` action,
	 * so they can ask first while other pages show it.
	 */
	synced?: boolean;
}

/** A row of a block's own in its block menu */
export interface TBlockAction {
	/** What `useBlockAction` hears, such as `caption` */
	id: string;
	label: string;
	icon: TBlockIcon;
	/** Shown on the right of one without `keys`, such as Space for a primary one */
	hint?: string;
	/** A key, in ProseMirror's notation, that runs it on the selected block, shown on the right in its menu */
	keys?: string;
	/** Space and ⌘Enter run it on the selected block, as an image's Full screen */
	primary?: boolean;
	/**
	 * Its row opens a submenu beside the menu, as Turn into's, whose rows the block's part draws there through
	 * `useBlockPanel`, as an app block's Settings ›
	 */
	panel?: boolean;
}

/**
 * A setting of a block, as data: a choice of values or a switch, stored as one of the block's `attrs`, written as
 * `{key=value}`. The value at `default` is written as nothing.
 */
export type TBlockOption = TChoiceOption | TSwitchOption;

interface TOptionBase {
	/** The attribute's key */
	key: string;
	/** Its row in the block menu or its button in the toolbar, such as Align */
	label: string;
	icon: TBlockIcon;
	/**
	 * Where it shows, in one place: `menu`, the block menu (the default), or `toolbar`, the hover toolbar a block's part
	 * draws with `ToolbarOption`, as Notion has an image's Align
	 */
	place?: 'menu' | 'toolbar';
}

export interface TChoiceOption extends TOptionBase {
	type: 'choice';
	/** Its values, in the order the menu lists them */
	choices: TOptionChoice[];
	/** The value a block without the key has, one of `choices` */
	default: string;
}

export interface TSwitchOption extends TOptionBase {
	type: 'boolean';
	default: boolean;
}

export interface TOptionChoice {
	value: string;
	/** Its row, such as Align left */
	label: string;
	icon?: TBlockIcon;
}

/** What a block's React parts get: its attributes and source, and the changes they may make */
export interface TBlockPartProps extends TPortalContext {
	attrs: TBlockAttrs;
	/** The block's code, or a block without a line's settings, such as a database view's YAML */
	source: string;
	/** Whether the block is in the block selection */
	isSelected: boolean;
	setAttrs: (change: TBlockAttrs, options?: TChangeOptions) => void;
	/** A block without a line's new settings, or a block's new code */
	setSource: (source: string) => void;
	remove: () => void;
	/**
	 * Puts a block of `kind` made from a link in this one's place, as a pasted link's block is made, such as an embed
	 * for a YouTube link given to a video; `false`, changing nothing, when `kind` doesn't offer itself for the link,
	 * as the paste menu asks its `fromUrl.label`
	 */
	replaceFromUrl: (kind: string, url: string) => boolean;
	/** Puts the caret at the end of the block's source, which shows it */
	edit: () => void;
	/** Selects the block in blue, as a click on a media block does */
	select: () => void;
	/** Opens the block menu at `anchor`, as a toolbar's ⋯ does, at the submenu of its own action `panel` if given */
	openMenu: (anchor: HTMLElement, panel?: string) => void;
	/** Whether the block was made in this editor rather than read from the file, so its empty state opens its popover */
	isNew: boolean;
	/** The URL that loads an image written as `src` on this page */
	imageUrl: (src: string) => string;
	/** The page's headings as the editor holds them, for a block that lists them, such as a table of contents */
	outline: TPageOutline;
	/** The id of the block's anchor as read, `^id`, by which links and embeds name it; `null` without one */
	anchor: string | null;
	/**
	 * The block's place in the page's text once every change is saved, for what the host's references do with it, such
	 * as unsyncing it; `null` once the block is gone
	 */
	place: TBlockPlaces;
}

/**
 * Where blocks are in their page's text once every change is saved, `null` once one is gone. The host asks once it has
 * written the page's typing, so the places name the blocks as the file holds them.
 */
export type TBlockPlaces = () => Promise<readonly TBlockPlace[] | null>;

/** Where a block is in its page's text, the text without its frontmatter as the editor holds it */
export interface TBlockPlace {
	/** Its byte span in `text` */
	span: TSpan;
	text: string;
}

export interface TChangeOptions {
	/**
	 * `false` for what completes the change that made the block rather than a change of its own, such as a bookmark's
	 * fetched title, which Undo takes back with the block. `true` when left out.
	 */
	isUndone?: boolean;
}

/** The page's headings, live, and a way to show one */
export interface TPageOutline {
	/**
	 * The headings now: headings and toggle headings, also nested ones, in page order. The same array while no
	 * heading's level, text or order changes, so typing elsewhere changes nothing.
	 */
	headings: () => readonly TOutlineHeading[];
	/** Calls `listener` after every change of `headings`, until the returned function is called */
	watch: (listener: () => void) => () => void;
	/** Scrolls to the heading at `index` of `headings`, opening the toggles it is in; the caret stays */
	reveal: (index: number) => void;
	/** A key per heading for the rows that list them, see `headingKeys` */
	keys: (headings: readonly TOutlineHeading[]) => string[];
}

export interface TOutlineHeading {
	/** 1 for `#`, deeper levels as written */
	level: number;
	text: string;
}

/**
 * Something the `/` menu inserts into text rather than a block of its own: a page link, a date mention or an
 * equation. Their editor nodes are part of the kernel's schema, see `model/schema.ts`.
 */
export interface TInlineDefinition {
	id: string;
	label: string;
	icon: TIcon;
	group?: TBlockGroup;
	hint?: string;
	/** What it is in one short sentence, see `TSlashEntry.about` */
	about?: string;
	keywords?: string[];
	/**
	 * Text typed at the caret, which opens its search such as `[[`, an empty node made in place, or a new page inside
	 * this one, linked where the line is
	 */
	insert: { text: string } | { node: 'math_inline' } | { subPage: TSubPageKind };
}

export function defineInline(definition: TInlineDefinition): TInlineDefinition {
	return definition;
}

/** Declares a block; throws when its Markdown form can't save what it declares, see `checkBlock` */
export function defineBlock(definition: TBlockDefinition): TBlockDefinition {
	checkBlock(definition);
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

export function isTable(spec: TBlockDefinition | null | undefined): boolean {
	return spec != null && typeof spec.content === 'object' && 'table' in spec.content;
}
