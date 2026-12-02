import { OPENABLE_LINKS } from '@/environment';

/*
 * Which addresses a link in a page carries: those Rust's `open_url` opens, `OPENABLE_LINKS`, and those relative to the
 * page. A link is drawn, copied and opened only with one of them.
 */

/** Whether a link's address may open outside the app: web, email and phone links, never files or scripts */
export function isOpenable(url: string): boolean {
	const trimmed = url.trim().toLowerCase();
	return OPENABLE_LINKS.some((start) => trimmed.startsWith(start));
}

/**
 * The address a link in a page is drawn with: one that opens outside the app, or one relative to the page, such as a
 * file beside it, as a browser would read it. Any other, such as `javascript:`, `data:` or `file:`, is drawn without
 * one, so it never runs or opens anything.
 */
export function safeHref(url: string): string | null {
	let parsed: URL;
	try {
		parsed = new URL(url.trim(), RELATIVE_BASE);
	} catch {
		return null;
	}
	const isRelative = parsed.origin === new URL(RELATIVE_BASE).origin;
	return isRelative || isOpenable(parsed.href) ? url.trim() : null;
}

// Where a relative address resolves, so the URL parser, which reads `java\tscript:` as a browser does, says which it is
const RELATIVE_BASE = 'https://page.invalid/';
