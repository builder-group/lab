import type { TSpan } from '../markdown/ast';

/*
 * The crate's spans count UTF-8 bytes, and JavaScript's strings UTF-16 units, so in a page with any character beyond
 * ASCII, such as an emoji, an umlaut or a curly quote, `text.slice(span[0], span[1])` would cut the wrong text. Every
 * slice of a page's text by a span, and every offset compared with one, goes through these.
 */

const encoder = new TextEncoder();
// Keeps a U+FEFF at the start of a slice, such as a file's byte-order mark, which decoding would drop
const decoder = new TextDecoder('utf-8', { ignoreBOM: true });

// The texts sliced last with their bytes, `null` for ASCII, where bytes and units are the same: the page's text
// before and after a save, and a new text being read
const recent: { text: string; bytes: Uint8Array | null }[] = [];
const RECENT = 4;

function bytesOf(text: string): Uint8Array | null {
	const found = recent.find((entry) => entry.text === text);
	if (found != null) {
		return found.bytes;
	}
	const bytes = isAscii(text) ? null : encoder.encode(text);
	recent.unshift({ text, bytes });
	recent.length = Math.min(recent.length, RECENT);
	return bytes;
}

function isAscii(text: string): boolean {
	for (let i = 0; i < text.length; i++) {
		if (text.charCodeAt(i) > 0x7f) {
			return false;
		}
	}
	return true;
}

/** The text between two byte offsets */
export function sliceBytes(text: string, from: number, to?: number): string {
	const bytes = bytesOf(text);
	if (bytes == null) {
		return text.slice(from, to);
	}
	return decoder.decode(bytes.subarray(from, to ?? bytes.length));
}

/** The text of a span */
export function spanText(text: string, span: TSpan): string {
	return sliceBytes(text, span[0], span[1]);
}

/** How many bytes a text takes */
export function byteLength(text: string): number {
	return bytesOf(text)?.length ?? text.length;
}

/** The byte offset where the line holding byte `at` starts */
export function lineStartAt(text: string, at: number): number {
	const bytes = bytesOf(text);
	if (bytes == null) {
		return text.lastIndexOf('\n', at - 1) + 1;
	}
	let i = Math.min(at, bytes.length) - 1;
	while (i >= 0 && bytes[i] !== 0x0a) {
		i--;
	}
	return i + 1;
}

/** The byte offset of the first line ending at or after byte `from`, `-1` when there is none */
export function lineEndFrom(text: string, from: number): number {
	const bytes = bytesOf(text);
	if (bytes == null) {
		return text.indexOf('\n', from);
	}
	return bytes.indexOf(0x0a, from);
}
