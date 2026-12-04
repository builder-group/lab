import type { TLinkIcon } from '../spec/host';

/*
 * How a page link, `[[target#heading|label]]`, shows: its label, and the linked page's icon, which the view keeps
 * current through `TBlockHost.watchLinkIcon`. The engine reads the link's parts; the window takes them as read. See
 * `view/inline-views.ts`.
 */

/**
 * The text a link shows until the page it names is known: its label, otherwise the last part of its target's path.
 * Once known, a link without a label shows that page's title, see `view/inline-views.ts`.
 */
export function wikiLinkLabel(link: { target: string; label: string | null }): string {
	if (link.label != null && link.label.trim() !== '') {
		return link.label.trim();
	}
	return link.target.split('/').pop()?.trim() ?? link.target;
}

/**
 * Whether a link's text brings its own icon: its label starts with an emoji, or an emoji stands right before it, as in
 * a Notion dashboard's "⭕ Today", where the page's icon would make two. Such a link shows no icon of its own.
 */
export function hasWrittenIcon(label: string, textBefore: string): boolean {
	return LEADING_EMOJI.test(label) || TRAILING_EMOJI.test(textBefore);
}

const LEADING_EMOJI = /^\s*\p{Extended_Pictographic}/u;
const TRAILING_EMOJI = /\p{Extended_Pictographic}\uFE0F?\s*$/u;

/**
 * Shows a page's icon in a link's icon element: its emoji or image, or the page glyph when it has none or its image
 * doesn't load, the table glyph for `{ database }`, a database without an icon, as Notion's links always show one, or
 * nothing when the link's text brings its own, see `hasWrittenIcon`. A link that more than one page fits gets a muted chip after its label, `2 pages`, and
 * `data-ambiguous` on the link, which the page reads to ask which one is meant.
 */
export function paintLinkIcon(icon: HTMLElement, next: TLinkIcon | null, isWritten = false): void {
	const link = icon.parentElement;
	const ambiguous = next != null && 'ambiguous' in next ? next.ambiguous : null;
	link?.querySelector(':scope > .kioku-wikilink-chip')?.remove();
	if (link != null && ambiguous != null) {
		link.dataset['ambiguous'] = String(ambiguous);
		const chip = document.createElement('span');
		chip.className = 'kioku-wikilink-chip';
		chip.textContent = `${ambiguous} pages`;
		chip.title = 'More than one page has this title. Click to pick one.';
		link.append(chip);
	} else if (link != null) {
		delete link.dataset['ambiguous'];
	}
	if (isWritten) {
		icon.replaceChildren();
		icon.hidden = true;
		return;
	}
	icon.hidden = false;
	if (next == null || 'ambiguous' in next || 'database' in next) {
		icon.innerHTML = next != null && 'database' in next ? TABLE_GLYPH : PAGE_GLYPH;
		icon.dataset['glyph'] = '';
	} else if ('image' in next) {
		const image = document.createElement('img');
		image.src = next.image;
		image.alt = '';
		image.draggable = false;
		// A file that is gone or that the window can't decode shows the page glyph
		image.onerror = () => {
			icon.innerHTML = PAGE_GLYPH;
			icon.dataset['glyph'] = '';
		};
		icon.replaceChildren(image);
		delete icon.dataset['glyph'];
	} else {
		const emoji = document.createElement('span');
		emoji.textContent = next.emoji;
		icon.replaceChildren(emoji);
		delete icon.dataset['glyph'];
	}
}

// Lucide's file-text, the page glyph Notion shows for a page without an emoji
const PAGE_GLYPH =
	'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/></svg>';

// Lucide's table-2, the sidebar's glyph for a database, which Notion's links show for a database without an icon
const TABLE_GLYPH =
	'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9h18"/><path d="M9 3v18"/><rect x="3" y="3" width="18" height="18" rx="2"/></svg>';
