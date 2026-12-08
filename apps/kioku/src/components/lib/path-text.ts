/**
 * A path as Finder and Xcode show one, from the home folder as `~`: `/Users/sam/Notes` as `~/Notes`, and a home folder
 * on Linux, `/home/sam`, alike
 */
export function abbreviateHome(path: string): string {
	return path.replace(/^\/(?:Users|home)\/[^/]+(?=\/|$)/, '~');
}

/**
 * `text`, a path, cut with "…" to the longest form `fits` takes, as Finder and Xcode cut one: the folders it sits in give
 * way first, from their end, so its own name, after the last `/`, stays whole while it can; then the folders go and
 * the name is cut in its middle, keeping its start and its end, such as an extension. "…" alone where nothing more
 * fits.
 */
export function truncateMiddle(text: string, fits: (shown: string) => boolean): string {
	if (fits(text)) {
		return text;
	}
	const slash = text.lastIndexOf('/');
	if (slash > 0) {
		const tail = text.slice(slash);
		const kept = longest(slash - 1, (count) => fits(`${text.slice(0, count)}…${tail}`));
		if (kept != null) {
			return `${text.slice(0, kept)}…${tail}`;
		}
	}
	const name = text.slice(slash + 1);
	const cut = (count: number): string =>
		`${name.slice(0, Math.ceil(count / 2))}…${name.slice(name.length - Math.floor(count / 2))}`;
	const kept = longest(name.length - 1, (count) => fits(cut(count)));
	return cut(kept ?? 0);
}

/** The largest count in 0…`most` that `fits`, which holds for every count below one it holds for; `null` for none */
function longest(most: number, fits: (count: number) => boolean): number | null {
	if (most < 0 || !fits(0)) {
		return null;
	}
	let [low, high] = [0, most];
	while (low < high) {
		const middle = Math.ceil((low + high) / 2);
		if (fits(middle)) {
			low = middle;
		} else {
			high = middle - 1;
		}
	}
	return low;
}
