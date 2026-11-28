import type { Ctx, MilkdownPlugin } from '@milkdown/kit/ctx';
import type { Fragment, Node, Schema } from '@milkdown/kit/prose/model';
import type { EditorView } from '@milkdown/kit/prose/view';
import type { LucideIcon } from 'lucide-react';
import type { Root } from 'mdast';
import type React from 'react';
import type { Plugin } from 'unified';
import type { TRowPage, TRowQuery } from '@/environment';
import type { TDatabaseSchema } from '../database';
import type { BlockPortals } from './kit/block-portals';

/**
 * One kind of block or inline atom, declared in one place: its Markdown, its editor node, its React view if it
 * has one, and how the / menu and Turn into offer it. The editor, the menus and the splitter that keeps unedited
 * Markdown as written all read `BLOCKS` in `registry.ts`, so adding a block is adding a folder under `blocks/`
 * or `inline/` and listing it there. Bold, italic, code and links are core Markdown marks, not in the registry.
 * Text blocks pick which inline atoms they hold through an inline set, see `kit/inline-sets.ts`.
 *
 * A definition is a plain object that reaches the rest of the app only through `TBlockHost`, so blocks could
 * later come from a workspace's own folder.
 *
 * Markdown stays the storage. Blocks beyond CommonMark and GFM take one of two forms:
 * - Settings only: a fenced code block named after the block with YAML inside, like ` ```kioku-view `. It reads
 *   fine on GitHub and in Obsidian and needs no parser; `settingsBlock` builds the whole spec.
 * - Markdown inside: a remark-directive container, `:::name{attrs}` … `:::`. Such a block lists
 *   `remark-directive` and a transform in `remark`, matches the `containerDirective` by name in its schema's
 *   `parseMarkdown` and writes it back in `toMarkdown`. A plugin listed by several blocks runs once.
 */
export interface TBlockSpec {
	/** A block, the default, or an atom inside text, such as a `[[page link]]` */
	kind?: 'block' | 'inline';
	/** Stable id, such as `callout` */
	id: string;
	/** The name menus show, such as "Callout" */
	label: string;
	icon: LucideIcon;
	/** Whether an editor node is this block; `parent` is the node it sits in */
	matches: (node: Node, parent: Node | null) => boolean;
	/** Remark plugins that read its Markdown into its own mdast node, run by the editor and the block splitter */
	remark?: TRemarkPlugin[];
	/**
	 * Milkdown plugins for its editor node: the schema with its Markdown mapping, and a node view. CommonMark's
	 * and GFM's blocks leave this out, since Milkdown's presets, which Crepe loads, define their nodes.
	 */
	editor?: (env: TEditorEnv) => TEditorPlugin[];
	/** A React view for the block's content, rendered into its node view through `BlockPortals` */
	view?: React.FC<TBlockViewProps>;
	/**
	 * Editor nodes that hold nested blocks, by the index of their first child that is a block of its own:
	 * 1 for a callout, whose first paragraph is its own line, 0 for a list, whose items are all blocks
	 */
	nesting?: Record<string, number>;
	/** Where the / menu lists it; leave out to keep it out of the menu */
	menu?: TBlockMenuEntry;
	/**
	 * Builds this block from another block's text, for Turn into and for the / menu on a line with text.
	 * Nested blocks this block can't hold follow it as its siblings.
	 */
	turnInto?: (parts: TBlockParts, schema: Schema) => Node[] | null;
	/** A new, empty block of this kind, for blocks that aren't text, such as a divider */
	create?: (env: TBlockEnv) => Node | null;
	/** A / menu action that isn't a block of its own, such as starting a page link */
	run?: (view: EditorView) => void;
}

/** A remark plugin without options, such as a transform that turns a block's syntax into its own mdast node */
export type TRemarkPlugin = Plugin<[], Root>;

export type TEditorPlugin = MilkdownPlugin | MilkdownPlugin[];

export interface TBlockMenuEntry {
	group: TBlockGroup;
	/** The Markdown shortcut that makes it, shown on the right, such as `#` */
	hint?: string;
	/** More words the / menu matches, such as `todo` for To-do list */
	keywords?: string[];
}

export type TBlockGroup = 'Basic blocks' | 'Media' | 'Kioku';

/** What the editor gives blocks' editor plugins */
export interface TEditorEnv {
	host: TBlockHost;
	/** Where node views hand their React `view` to the editor's React tree */
	portals: BlockPortals;
}

/**
 * Everything blocks get from the rest of the app, the one way they reach pages, databases and media.
 * A block never imports another app module, so a block could later come from outside the app.
 */
export interface TBlockHost {
	/** Opens a `[[link]]` as written */
	openLink: (value: string) => void;
	/**
	 * The database module's view of a database, from a database view block's settings.
	 *
	 * Note: until the database view block draws its table, list and gallery itself over `TDataApi`.
	 */
	DatabaseView: React.FC<TDatabaseViewProps>;
}

export type TDatabaseViewProps = Omit<TBlockViewProps, 'host'>;

/**
 * The data calls a block's view may make, such as a view over a database. Data, the index and queries stay a
 * shared service, Rust and `src/modules/database`; a view block gets them through `TBlockHost` instead of
 * importing app modules, so a custom view block can use the same calls.
 *
 * Note: not on `TBlockHost` yet; the database view block still shows the database module's view. See
 * `.local/kioku/research/editor-spike.md`.
 */
export interface TDataApi {
	/** A database's properties and views, from its `database.yaml` */
	readSchema: (database: string) => Promise<TDatabaseSchema>;
	/** Rows matching a view's filters, sorted and grouped by the index */
	queryRows: (query: TRowQuery) => Promise<TRowPage>;
	/** Sets one property of a row, in the row page's frontmatter */
	writeRow: (path: string, property: string, value: unknown) => Promise<void>;
}

/** What a block's React view gets: its settings as written, the page it is on, and the host */
export interface TBlockViewProps {
	host: TBlockHost;
	/** The block's settings, the YAML of a settings block */
	source: string;
	/** The page showing the block */
	pagePath: string;
	readOnly: boolean;
	isSelected: boolean;
	onSourceChange: (source: string) => void;
	onRemove: () => void;
}

export interface TBlockEnv {
	schema: Schema;
	ctx: Ctx;
}

/** A block taken apart for Turn into: its first line, the blocks nested in it, and all its text */
export interface TBlockParts {
	node: Node;
	line: Fragment;
	body: Node[];
	text: string;
}
