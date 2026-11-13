/** A link from a file can say anything, so only a plain web address is ever followed. Any other scheme could run or start something. */
export function isWebLink(url: string): boolean {
	if (url !== url.trim() || /[\s\p{Cc}]/u.test(url)) {
		return false;
	}
	try {
		const parsed = new URL(url);
		return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && parsed.hostname !== '';
	} catch {
		return false;
	}
}
