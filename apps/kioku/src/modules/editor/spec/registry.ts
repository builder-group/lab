import type { TMdBlock } from '../markdown/ast';
import {
	codeIdentity,
	formKey,
	identityWritten,
	isClaimedBy,
	isCodeClaimedBy,
	KIOKU_OWNER,
	parseIdentity,
	readIdentity
} from './identity';
import type { TBlockAttrs, TBlockDefinition, TBlockOption, TSlashEntry } from './types';

/**
 * The blocks one editor knows, and the lookups the kernel needs from them: which spec claims a Markdown node, a spec
 * by id or by its `/` menu entry, and the attributes a spec's Markdown form carries itself.
 */
export class BlockRegistry {
	readonly specs: readonly TBlockDefinition[];
	private readonly byId = new Map<string, TBlockDefinition>();
	private readonly bySlash = new Map<string, { spec: TBlockDefinition; entry: TSlashEntry }>();
	// Found once asked, since a registry of a test's blocks may have none
	private paragraph: TBlockDefinition | undefined;

	/** Throws for a spec the writer couldn't save, and for two specs with the same id, form or `/` id */
	constructor(specs: readonly TBlockDefinition[]) {
		this.specs = specs;
		const claimed = new Set<string>();
		for (const spec of specs) {
			checkBlock(spec);
			if (this.byId.has(spec.id)) {
				throw new Error(`Two blocks have the id "${spec.id}"`);
			}
			this.byId.set(spec.id, spec);
			for (const key of claimKeys(spec)) {
				if (claimed.has(key)) {
					throw new Error(
						`Block "${spec.id}" claims the Markdown form ${key}, as another block does`
					);
				}
				claimed.add(key);
			}
			for (const entry of spec.slash ?? []) {
				if (this.bySlash.has(entry.id)) {
					throw new Error(
						`Block "${spec.id}" has the / menu id "${entry.id}", as another block does`
					);
				}
				this.bySlash.set(entry.id, { spec, entry });
			}
		}
	}

	get(id: string): TBlockDefinition | null {
		return this.byId.get(id) ?? null;
	}

	/**
	 * The block Enter, Backspace and new lines make, and a page without blocks starts with: the one claiming a
	 * paragraph, text
	 */
	get defaultBlock(): TBlockDefinition {
		this.paragraph ??= this.specs.find(
			(candidate) => 'native' in candidate.markdown && candidate.markdown.native === 'paragraph'
		);
		if (this.paragraph == null) {
			throw new Error('No block claims a paragraph, which the editor makes by default');
		}
		return this.paragraph;
	}

	/** Whether a block of `kind` is the default block, text */
	isDefault(kind: unknown): boolean {
		return kind === this.defaultBlock.id;
	}

	/** A block the kernel can't work without */
	require(id: string): TBlockDefinition {
		const spec = this.byId.get(id);
		if (spec == null) {
			throw new Error(`No block "${id}" is registered`);
		}
		return spec;
	}

	/** The spec, the attributes and the settings a `/` menu id, such as `h2`, stands for, and what is made for it */
	slash(id: string): {
		spec: TBlockDefinition;
		attrs: TBlockAttrs;
		source: string | undefined;
		makes: TSlashEntry['makes'];
	} | null {
		const found = this.bySlash.get(id);
		return found != null
			? {
					spec: found.spec,
					attrs: found.entry.attrs ?? {},
					source: found.entry.source,
					makes: found.entry.makes
				}
			: null;
	}

	/** The `/` menu id a block with these attributes shows as, such as `h2` for a heading of level 2 */
	slashIdOf(spec: TBlockDefinition, attrs: TBlockAttrs): string | null {
		// Entries without presets match anything, so the one with the most presets that all hold wins
		const ranked = (spec.slash ?? [])
			.filter((entry) =>
				Object.entries(entry.attrs ?? {}).every(([key, value]) => attrs[key] === value)
			)
			.sort((a, b) => Object.keys(b.attrs ?? {}).length - Object.keys(a.attrs ?? {}).length);
		return ranked[0]?.id ?? null;
	}

	/**
	 * The spec claiming a node of the Markdown tree, `null` for a node the editor keeps as its source. A directive or a
	 * fence is claimed by its identity up to the version its spec knows, so one a newer version wrote is a frame or a
	 * source block, kept byte for byte.
	 */
	claim(block: TMdBlock): TBlockDefinition | null {
		const image = isImageOnly(block) ? this.imageSpec(imageUrl(block)) : undefined;
		if (image != null) {
			return image;
		}
		const show = linkShow(block);
		if (show != null) {
			const link = this.specs.find(
				({ markdown }) =>
					'native' in markdown && markdown.native === 'link' && markdown.show === show
			);
			if (link != null) {
				return link;
			}
		}
		const file = isFileOnly(block)
			? this.specs.find((spec) => 'native' in spec.markdown && spec.markdown.native === 'file')
			: undefined;
		if (file != null) {
			return file;
		}
		const embed = isEmbedOnly(block)
			? this.specs.find((spec) => 'native' in spec.markdown && spec.markdown.native === 'embed')
			: undefined;
		if (embed != null) {
			return embed;
		}
		const identity = readIdentity(block);
		return (
			this.specs.find((spec) => {
				const form = spec.markdown;
				if ('native' in form) {
					if (form.native !== 'item') {
						return form.native === block.type;
					}
					if (block.type !== 'item') {
						return false;
					}
					const list =
						block.task != null ? 'todo' : block.list.kind === 'ordered' ? 'ordered' : 'bullet';
					return form.list === list;
				}
				if ('directive' in form) {
					return block.type === 'container' && isClaimedBy(spec, identity);
				}
				if ('fence' in form) {
					return block.type === 'fenced_block' && isClaimedBy(spec, identity);
				}
				return (
					block.type === 'code' &&
					form.owner !== '*' &&
					isCodeClaimedBy(form, block.lang ?? '')
				);
			}) ??
			(block.type === 'code' ? this.codeFallback(block.lang ?? '') : null) ??
			(block.type === 'container'
				? this.specs.find((spec) => 'directive' in spec.markdown && spec.markdown.directive === '*')
				: null) ??
			null
		);
	}

	/**
	 * The spec a block of `spec`'s form is with these attributes, as `claim` would read it: an image's file or a code
	 * block's language may make it another block, such as a video or Mermaid. Only a change to the form's own fields
	 * can, since every other attribute is the same `{…}` for each block of a form.
	 */
	claimWith(spec: TBlockDefinition, data: TBlockAttrs): TBlockDefinition {
		const native = nativeOf(spec);
		if (native === 'image') {
			return this.imageSpec(String(data['src'] ?? '')) ?? spec;
		}
		if (native === 'code') {
			return this.codeSpec(String(data['info'] ?? '')) ?? spec;
		}
		return spec;
	}

	/** The spec an image's form is by its file's extension, such as a video's, else the image's */
	private imageSpec(url: string): TBlockDefinition | undefined {
		const forms = this.specs.filter(
			(spec) => 'native' in spec.markdown && spec.markdown.native === 'image'
		);
		const path = url.split(/[?#]/)[0];
		const extension = /\.([a-z\d]+)$/i.exec(path ?? '')?.[1]?.toLowerCase();
		const extensionsOf = (spec: TBlockDefinition): string[] | undefined =>
			'native' in spec.markdown && spec.markdown.native === 'image'
				? spec.markdown.extensions
				: undefined;
		return (
			forms.find((spec) => extension != null && extensionsOf(spec)?.includes(extension)) ??
			forms.find((spec) => extensionsOf(spec) == null)
		);
	}

	/** The spec a code block of `language` is, such as Mermaid's for `mermaid`, else the general code block */
	codeSpec(language: string): TBlockDefinition | null {
		const lang = language.trim().split(/\s+/)[0] ?? '';
		return (
			this.specs.find(
				(spec) =>
					'code' in spec.markdown &&
					spec.markdown.owner !== '*' &&
					isCodeClaimedBy(spec.markdown, lang)
			) ?? this.codeFallback(lang)
		);
	}

	/**
	 * The spec of a code block no spec claims by its language: an app's block no installed app claims, else the
	 * general code block
	 */
	private codeFallback(lang: string): TBlockDefinition | null {
		return (
			this.specs.find(
				(spec) =>
					'code' in spec.markdown &&
					spec.markdown.owner === '*' &&
					isCodeClaimedBy(spec.markdown, lang)
			) ??
			this.specs.find(
				(spec) =>
					'code' in spec.markdown && spec.markdown.code === '*' && spec.markdown.owner == null
			) ??
			null
		);
	}
}

/** The URL of the first image a paragraph holds */
function imageUrl(block: TMdBlock): string {
	const image = block.type === 'paragraph' ? block.content.find((n) => n.type === 'image') : null;
	return image?.type === 'image' ? image.url : '';
}

/**
 * Whether a block is a paragraph holding only an image, `![alt](src)`, as an image block is written, with its
 * `{width=…}` after it
 */
function isImageOnly(block: TMdBlock): boolean {
	if (block.type !== 'paragraph') {
		return false;
	}
	const content = block.content.filter(
		(node) => !(node.type === 'text' && node.text.trim() === '')
	);
	return content.length === 1 && content[0]?.type === 'image';
}

/**
 * Whether a block is a paragraph holding only a link to a file beside the page, `[report.pdf](Page/report.pdf)`, as
 * Notion's export writes an attachment and a file block is written: a relative path with an extension other than
 * `.md`, or the empty `[]()` of a file block without one. Links to pages and the web stay text.
 */
function isFileOnly(block: TMdBlock): boolean {
	if (block.type !== 'paragraph') {
		return false;
	}
	const content = block.content.filter(
		(node) => !(node.type === 'text' && node.text.trim() === '')
	);
	const link = content.length === 1 ? content[0] : undefined;
	if (link?.type !== 'link' || link.autolink === true) {
		return false;
	}
	if (link.url === '') {
		return link.children.length === 0;
	}
	const path = link.url.split(/[?#]/)[0] ?? '';
	const isRelative = !/^[a-z][a-z\d+.-]*:/i.test(link.url) && !link.url.startsWith('#');
	return isRelative && /\.[a-z\d]{1,8}$/i.test(path) && !/\.md$/i.test(path);
}

/**
 * What a paragraph holding only a web address shows, its attribute `show`, as the crate's `shown_link` reads one (the
 * body spec's section 4.1): a bookmark's card or an embed's frame, `null` for any other block
 */
function linkShow(block: TMdBlock): string | null {
	if (block.type !== 'paragraph' || block.attrs == null) {
		return null;
	}
	const [link, ...rest] = block.content;
	if (link?.type !== 'link' || rest.length > 0 || (link.url !== '' && !link.url.includes('://'))) {
		return null;
	}
	return block.attrs.entries.findLast((entry) => entry.key === SHOW_KEY)?.value ?? null;
}

/** The attribute that makes a link's paragraph the block its value names */
export const SHOW_KEY = 'show';

/**
 * Whether a block is an embed block, a paragraph holding only `![[page]]` or `![[page#^id]]` on one line, as the
 * crate's `embed_of` reads one (the body spec's section 6.3): no attributes or anchor, no heading but an anchor's, and
 * no file other than a page, whose embed is a media block's
 */
function isEmbedOnly(block: TMdBlock): boolean {
	if (block.type !== 'paragraph' || block.attrs != null || block.anchor != null) {
		return false;
	}
	const [link, ...rest] = block.content;
	if (link?.type !== 'wiki_link' || link.embed !== true || rest.length > 0) {
		return false;
	}
	const heading = link.heading;
	if (heading != null && !/^\^[a-z\d][a-z\d-]*$/i.test(heading)) {
		return false;
	}
	const name = link.target.split('/').pop() ?? '';
	const extension = /\.([a-z\d]{1,5})$/i.exec(name)?.[1];
	return extension == null || !/[a-z]/i.test(extension) || extension.toLowerCase() === 'md';
}

/**
 * Throws for a spec whose Markdown form can't save what it declares: content other than what its form holds when
 * read, or attributes on a form without `{attrs}`, which the writer would drop. Throws too for a `check` or
 * `heading` trait naming no boolean or number attribute, and for an identity a third party's or Kioku's block can't
 * have.
 */
export function checkBlock(spec: TBlockDefinition): void {
	const native = nativeOf(spec);
	const content = contentKind(spec);
	const expected = FORM_CONTENT[native];
	if (content !== expected) {
		throw new Error(
			`Block "${spec.id}": a ${native} holds ${expected ?? 'nothing known'}, not ${content}`
		);
	}
	if (!WITH_ATTRS.has(native)) {
		const own = NATIVE_ATTRS[native] ?? [];
		const unwritten = Object.keys(spec.attrs ?? {}).filter((key) => !own.includes(key));
		if (spec.colors === true) {
			unwritten.push('color', 'background');
		}
		if (unwritten.length > 0) {
			throw new Error(
				`Block "${spec.id}": a ${native} has no {attrs}, so ${unwritten.join(', ')} would never be written`
			);
		}
	}
	const check = spec.traits?.check;
	if (check != null && spec.attrs?.[check]?.type !== 'boolean') {
		throw new Error(`Block "${spec.id}": its check trait names ${check}, not a boolean attribute`);
	}
	const heading = spec.traits?.heading;
	if (heading != null && spec.attrs?.[heading]?.type !== 'number') {
		throw new Error(
			`Block "${spec.id}": its heading trait names ${heading}, not a number attribute`
		);
	}
	checkOwner(spec);
	for (const option of spec.options ?? []) {
		checkOption(spec, option);
	}
}

/**
 * Throws for an option its block can't store or show: an attribute it doesn't declare with the option's type, a
 * choice whose default isn't among its values, or a toolbar option other than a choice
 */
function checkOption(spec: TBlockDefinition, option: TBlockOption): void {
	const where = `Block "${spec.id}": its option ${option.key}`;
	if (option.place === 'toolbar' && option.type !== 'choice') {
		throw new Error(`${where} is in the toolbar, which draws a choice`);
	}
	const type = option.type === 'choice' ? 'string' : 'boolean';
	if (spec.attrs?.[option.key]?.type !== type) {
		throw new Error(`${where} names no ${type} attribute`);
	}
	if (
		option.type === 'choice' &&
		!option.choices.some((choice) => choice.value === option.default)
	) {
		throw new Error(`${where} has a default that isn't one of its choices`);
	}
}

/**
 * Throws for another owner's directive without an identity's form, and for a Kioku one naming a version, which the
 * workspace's version covers
 */
function checkOwner(spec: TBlockDefinition): void {
	const form = spec.markdown;
	if (!('directive' in form)) {
		return;
	}
	const name = form.directive;
	const owner = form.owner ?? KIOKU_OWNER;
	if (owner === KIOKU_OWNER) {
		if (form.version != null) {
			throw new Error(`Block "${spec.id}": Kioku's own blocks have the workspace's version`);
		}
		return;
	}
	const written = `${owner}.${name}@${String(form.version ?? 1)}`;
	if (parseIdentity(written) == null) {
		throw new Error(`Block "${spec.id}": ${written} isn't an identity, owner.name@N`);
	}
}

/** What each Markdown form holds, as the reader makes it and the writer saves it */
const FORM_CONTENT: Record<string, TContentKind> = {
	paragraph: 'line',
	heading: 'line',
	item: 'line and blocks',
	quote: 'line and blocks',
	callout: 'line and blocks',
	directive: 'line and blocks',
	code: 'code',
	math: 'code',
	table: 'table',
	rule: 'none',
	fence: 'none',
	image: 'none',
	file: 'none',
	link: 'none',
	embed: 'none'
};

/**
 * The forms with `{key=value}`, ending their lead text or, for a fenced block or code, its opening line; on the
 * others only the form's own fields are attributes
 */
const WITH_ATTRS = new Set([
	'code',
	'paragraph',
	'heading',
	'item',
	'quote',
	'callout',
	'directive',
	'fence',
	'image',
	'file',
	'link'
]);

type TContentKind = 'none' | 'line' | 'line and blocks' | 'code' | 'table';

function contentKind(spec: TBlockDefinition): TContentKind {
	const content = spec.content;
	if (content === 'none') {
		return 'none';
	}
	if ('line' in content) {
		return content.holds === 'blocks' ? 'line and blocks' : 'line';
	}
	return 'code' in content ? 'code' : 'table';
}

/** The Markdown nodes a spec claims, by which no two specs may be the same */
function claimKeys(spec: TBlockDefinition): string[] {
	const form = spec.markdown;
	if ('directive' in form || 'fence' in form) {
		return [formKey(spec) ?? ':::*'];
	}
	if ('code' in form) {
		return [`\`\`\`${codeIdentity(form) ?? (form.owner === '*' ? '*.*@N' : form.code)}`];
	}
	if (form.native === 'item') {
		return [`${form.list} item`];
	}
	if (form.native === 'image') {
		return form.extensions != null ? form.extensions.map((ext) => `image .${ext}`) : ['image'];
	}
	if (form.native === 'link') {
		return [`${form.show} link`];
	}
	return [form.native];
}

/** Attributes a native Markdown form carries in its own syntax, never in `{attrs}` */
const NATIVE_ATTRS: Record<string, readonly string[]> = {
	heading: ['level'],
	item: ['checked', 'number'],
	callout: ['kind'],
	code: ['info'],
	image: ['src', 'alt', 'title'],
	file: ['src', 'name', 'title'],
	link: ['src', 'name', 'title'],
	embed: ['target', 'block']
};

/** The attribute names a spec reads from `{key=value}`, colors included */
export function entryAttrs(spec: TBlockDefinition): string[] {
	const native = nativeOf(spec);
	const own = Object.keys(spec.attrs ?? {}).filter(
		(key) => !(NATIVE_ATTRS[native] ?? []).includes(key)
	);
	return spec.colors === true ? ['color', 'background', ...own] : own;
}

/**
 * A block's colors as it shows them: Notion's text color or background, `null` for none. A block with a background of
 * its own, a callout's gray, shows it without `background=`, and none with `background=default`.
 */
export function shownColors(
	spec: TBlockDefinition,
	data: TBlockAttrs
): { color: string | null; background: string | null } {
	const color = typeof data['color'] === 'string' ? data['color'] : null;
	const given = typeof data['background'] === 'string' ? data['background'] : null;
	const background = given ?? (color == null ? (spec.defaultBackground ?? null) : null);
	return { color, background: background === 'default' ? null : background };
}

/** The `color=` and `background=` that make a block show `shown`, the inverse of `shownColors` */
export function colorAttrs(
	spec: TBlockDefinition,
	shown: { color: string | null; background: string | null }
): { color: string | undefined; background: string | undefined } {
	const color = shown.color ?? undefined;
	const background = shown.background ?? undefined;
	if (spec.defaultBackground == null) {
		return { color, background };
	}
	return {
		color,
		background: background === spec.defaultBackground ? undefined : (background ?? 'default')
	};
}

/** Whether the spec claims every directive no other spec does, as the frame of a block from elsewhere */
export function isAnyDirective(spec: TBlockDefinition): boolean {
	return 'directive' in spec.markdown && spec.markdown.directive === '*';
}

/**
 * The identity a directive or fenced block is written with: the one it was read with, kept in its `form`, while it's
 * its spec's or its spec claims every directive, else its spec's; `null` for a block of another form or a new frame
 */
export function nameWritten(spec: TBlockDefinition, form: Record<string, unknown>): string | null {
	const read = typeof form['name'] === 'string' ? form['name'] : null;
	if (read != null && (isAnyDirective(spec) || isClaimedBy(spec, parseIdentity(read)))) {
		return read;
	}
	return identityWritten(spec);
}

/** The native form's name, or the envelope's, such as `item`, `directive` or `code` */
export function nativeOf(spec: TBlockDefinition): string {
	const form = spec.markdown;
	if ('native' in form) {
		return form.native;
	}
	return 'directive' in form ? 'directive' : 'fence' in form ? 'fence' : 'code';
}

/**
 * What an empty line of a block of `spec` with attributes `data` says: its `placeholderWhen` of the first attribute set,
 * else its placeholder, with each `{key}` the attribute's value; `null` for a block that says nothing
 */
export function placeholderOf(spec: TBlockDefinition, data: TBlockAttrs): string | null {
	const values = withDefaults(spec, data);
	const when = Object.entries(spec.placeholderWhen ?? {}).find(([key]) => values[key] != null);
	const text = when?.[1] ?? spec.placeholder;
	return text?.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? '')) ?? null;
}

/** The spec's attributes with their defaults, then `attrs` over them */
export function withDefaults(spec: TBlockDefinition, attrs: TBlockAttrs = {}): TBlockAttrs {
	const out: TBlockAttrs = {};
	for (const [key, attr] of Object.entries(spec.attrs ?? {})) {
		if (attr.default !== undefined) {
			out[key] = attr.default;
		}
	}
	return { ...out, ...attrs };
}

/** The `{key=value}` attributes a block gives: set, and not its spec's default, by key */
export function givenAttrs(spec: TBlockDefinition, data: TBlockAttrs): TBlockAttrs {
	const given: TBlockAttrs = {};
	for (const key of entryAttrs(spec).sort()) {
		const value = data[key];
		if (value != null && value !== '' && value !== spec.attrs?.[key]?.default) {
			given[key] = value;
		}
	}
	return given;
}

/** The outline level of a block with the `heading` trait: its attribute's number, else the attribute's default */
export function headingLevel(spec: TBlockDefinition, data: TBlockAttrs): number | null {
	const key = spec.traits?.heading;
	const level = key != null ? (data[key] ?? spec.attrs?.[key]?.default) : null;
	return typeof level === 'number' ? level : null;
}

/** What a block's `{…}` say, to tell whether they changed since they were read */
export function attrsSig(
	spec: TBlockDefinition,
	data: TBlockAttrs,
	extra: readonly unknown[]
): string {
	return JSON.stringify([givenAttrs(spec, data), extra]);
}
