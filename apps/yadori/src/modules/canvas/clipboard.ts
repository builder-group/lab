import type { TClip } from './edits';

/** A clip from the clipboard, or null when what's there is something else. Pasted text is treated as data. */
export function parseClip(text: string): TClip | null {
	if (!text.startsWith('{"yadoriClip":1')) {
		return null;
	}
	try {
		const clip = JSON.parse(text) as TClip;
		return clip.yadoriClip === 1 ? clip : null;
	} catch {
		return null;
	}
}
