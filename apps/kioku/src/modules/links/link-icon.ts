import type { TLinkIcon } from '../editor';
import { iconBase, type TWatchedLink, type WorkspaceCx } from '../workspace';

/** The title of the page or database a link names, as it shows, `null` while it names no one page */
export function linkTitle(workspace: WorkspaceCx, link: TWatchedLink): string | null {
	return link.target.kind === 'page' ? workspace.tree.pageTitle(link.target.path) : null;
}

/**
 * A linked page's icon for its `[[link]]`: an emoji, or an image icon by a URL that loads it, or for a link that
 * more than one page fits, how many. A link to a database without an icon shows the table glyph, as Notion's
 * always show the linked page's icon or its kind's glyph.
 */
export function linkIcon(workspace: WorkspaceCx, link: TWatchedLink): TLinkIcon | null {
	const { target, icon, iconOwner, isDatabase } = link;
	if (target.kind === 'ambiguous') {
		return { ambiguous: target.paths.length };
	}
	if (icon == null) {
		return isDatabase ? { database: true } : null;
	}
	if (!icon.isFile) {
		return { emoji: icon.value };
	}
	const file = iconOwner != null ? workspace.media.url(iconBase(iconOwner), icon.value) : null;
	return file != null ? { image: file } : null;
}
