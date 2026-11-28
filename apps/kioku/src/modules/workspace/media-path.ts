/**
 * The workspace path of an image a page links by relative path, such as an attachment the Notion importer copied
 * next to it, written percent-encoded like `Trip/photo%201.png`. `null` for web and data URLs, which load as they
 * are, and for paths outside the workspace.
 */
export function imagePath(pagePath: string, src: string): string | null {
	const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(src);
	if (hasScheme || src.startsWith('/') || src.startsWith('#') || src.trim() === '') {
		return null;
	}
	const raw = src.split(/[?#]/)[0] ?? '';
	const parts = pagePath.split('/').slice(0, -1);
	for (const segment of raw.split('/')) {
		const part = decodeSegment(segment);
		if (part === '' || part === '.') {
			continue;
		}
		if (part === '..') {
			if (!parts.length) {
				return null;
			}
			parts.pop();
			continue;
		}
		if (part.includes('/')) {
			return null;
		}
		parts.push(part);
	}
	return parts.length > 0 ? parts.join('/') : null;
}

/**
 * The folder a page's uploaded images go in: the folder of the same name beside it, where the Notion importer
 * puts a page's attachments and its subpages live. A database's go in its own folder. `base` is the page's file,
 * or the database's `database.yaml`, as for `imagePath`.
 */
export function assetFolder(base: string): string {
	return /\.md$/i.test(base) ? base.slice(0, -3) : parentOf(base);
}

/** How the frontmatter of `base` names the workspace file `path`: relative to its folder, `%` escaped */
export function relativeImagePath(base: string, path: string): string {
	const folder = parentOf(base);
	const relative = folder === '' ? path : path.slice(folder.length + 1);
	return relative.replace(/%/g, '%25');
}

function parentOf(path: string): string {
	return path.split('/').slice(0, -1).join('/');
}

function decodeSegment(segment: string): string {
	try {
		return decodeURIComponent(segment);
	} catch {
		// A lone `%` in a file name
		return segment;
	}
}
