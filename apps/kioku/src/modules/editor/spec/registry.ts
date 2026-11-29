import type { TMdBlock } from '../markdown/ast';
import type { TBlockAttrs, TBlockDefinition, TSlashEntry } from './types';

/**
 * The blocks one editor knows, and the lookups the kernel needs from them: which spec claims a Markdown node, a spec
 * by id or by its `/` menu entry, and the attributes a spec's Markdown form carries itself.
 */
export class BlockRegistry {
	readonly specs: readonly TBlockDefinition[];
	private readonly byId = new Map<string, TBlockDefinition>();
	private readonly bySlash = new Map<string, { spec: TBlockDefinition; entry: TSlashEntry }>();

	constructor(specs: readonly TBlockDefinition[]) {
		this.specs = specs;
		for (const spec of specs) {
			this.byId.set(spec.id, spec);
			for (const entry of spec.slash ?? []) {
				this.bySlash.set(entry.id, { spec, entry });
			}
		}
	}

	get(id: string): TBlockDefinition | null {
		return this.byId.get(id) ?? null;
	}

	/** A block the kernel can't work without, such as text */
	require(id: string): TBlockDefinition {
		const spec = this.byId.get(id);
		if (spec == null) {
			throw new Error(`No block "${id}" is registered`);
		}
		return spec;
	}

	/** The spec and the attributes a `/` menu id, such as `h2`, stands for */
	slash(id: string): { spec: TBlockDefinition; attrs: TBlockAttrs } | null {
		const found = this.bySlash.get(id);
		return found != null ? { spec: found.spec, attrs: found.entry.attrs ?? {} } : null;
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

	/** The spec claiming a node of the Markdown tree, `null` for a node the editor keeps as its source */
	claim(block: TMdBlock): TBlockDefinition | null {
		const image = isImageOnly(block) ? this.imageSpec(block) : undefined;
		if (image != null) {
			return image;
		}
		const file = isFileOnly(block)
			? this.specs.find((spec) => 'native' in spec.markdown && spec.markdown.native === 'file')
			: undefined;
		if (file != null) {
			return file;
		}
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
					return block.type === 'directive' && block.name === form.directive;
				}
				if ('fence' in form) {
					return block.type === 'fence' && block.name === form.fence;
				}
				return block.type === 'code' && form.code === (block.lang ?? '');
			}) ??
			(block.type === 'code'
				? this.specs.find((spec) => 'code' in spec.markdown && spec.markdown.code === '*')
				: null) ??
			null
		);
	}

	/** The spec an image's form is by its file's extension, such as a video's, else the image's */
	private imageSpec(block: TMdBlock): TBlockDefinition | undefined {
		const forms = this.specs.filter(
			(spec) => 'native' in spec.markdown && spec.markdown.native === 'image'
		);
		const image = block.type === 'paragraph' ? block.content.find((n) => n.type === 'image') : null;
		const path = image?.type === 'image' ? image.url.split(/[?#]/)[0] : '';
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
			this.specs.find((spec) => 'code' in spec.markdown && spec.markdown.code === lang) ??
			this.specs.find((spec) => 'code' in spec.markdown && spec.markdown.code === '*') ??
			null
		);
	}
}

/**
 * Whether a block is a paragraph holding only an image, `![alt](src)`, as an image block is written, with its
 * `{width=…}` after it
 */
export function isImageOnly(block: TMdBlock): boolean {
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
export function isFileOnly(block: TMdBlock): boolean {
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

/** Attributes a native Markdown form carries in its own syntax, never in `{attrs}` */
export const NATIVE_ATTRS: Record<string, readonly string[]> = {
	heading: ['level'],
	item: ['checked', 'number'],
	callout: ['kind'],
	code: ['info'],
	image: ['src', 'alt', 'title'],
	file: ['src', 'name']
};

/** The attribute names a spec reads from `{key=value}`, colours included */
export function entryAttrs(spec: TBlockDefinition): string[] {
	const native = nativeOf(spec);
	const own = Object.keys(spec.attrs ?? {}).filter(
		(key) => !(NATIVE_ATTRS[native] ?? []).includes(key)
	);
	return spec.colors === true ? ['color', 'background', ...own] : own;
}

/** The native form's name, or the envelope's, such as `item`, `directive` or `code` */
export function nativeOf(spec: TBlockDefinition): string {
	const form = spec.markdown;
	if ('native' in form) {
		return form.native;
	}
	return 'directive' in form ? 'directive' : 'fence' in form ? 'fence' : 'code';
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

/** What a block's `{…}` say, to tell whether they changed since they were read */
export function attrsSig(
	spec: TBlockDefinition,
	data: TBlockAttrs,
	extra: readonly unknown[]
): string {
	return JSON.stringify([givenAttrs(spec, data), extra]);
}
