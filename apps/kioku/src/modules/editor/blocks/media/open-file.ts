import type { TBlockHost } from '../../spec';
import { isWebLink } from './file-kinds';

/** Opens the file at `src` in its default app, and a web link in the browser. Whether the host can. */
export function openFile(host: TBlockHost, src: string): boolean {
	if (isWebLink(src)) {
		host.links.openUrl(src);
		return true;
	}
	host.files?.open?.(src);
	return host.files?.open != null;
}

/** Shows the file at `src` in Finder, and a web link in the browser. Whether the host can. */
export function revealFile(host: TBlockHost, src: string): boolean {
	if (isWebLink(src)) {
		host.links.openUrl(src);
		return true;
	}
	host.files?.reveal?.(src);
	return host.files?.reveal != null;
}
