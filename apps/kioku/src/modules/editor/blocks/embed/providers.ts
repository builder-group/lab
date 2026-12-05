/**
 * The sites an embed shows, by the link a person pastes: how each is framed, its shape, and what it is, a video or a
 * map, for the words of an embed that waits. The file keeps the link as pasted, so a change here changes every
 * embed of the site at once. A site not listed can still be framed through `/embed`, as a generic page.
 */
export interface TEmbedTarget {
	/** The provider's id, `web` for a generic page */
	id: string;
	/** What the paste menu offers, such as "Embed YouTube video" */
	label: string;
	/** Where it comes from, as an embed that waits says it: the provider's name, or a page's host */
	site: string;
	/** A video plays, where anything else loads, and keeps its shape on black */
	isVideo: boolean;
	/** What it is, as an embed that waits names it: "video", "map", "playlist", "page" */
	noun: string;
	/** Width over height for a frame that keeps its shape, `null` for one with a height of its own */
	ratio: number | null;
	/** The height of a frame without a ratio, until the person drags it */
	height: number;
	/**
	 * Width over height of a frame without a ratio until the person drags its height, so it grows with the column, as
	 * a map does; `height` is then only where a drag starts from before the frame is measured
	 */
	startRatio?: number;
	/**
	 * The frame's address, a video's playing at once with `autoplay`. YouTube's needs the app's player page
	 * (`TFramesCapability.playerOrigin`) as `player`, and is `null` without one, so the video plays in the browser
	 * instead.
	 */
	frame: (options: { player: string | null; autoplay: boolean }) => string | null;
}

/** The embed for a link to a site Kioku knows, `null` for any other */
export function knownEmbed(url: string): TEmbedTarget | null {
	const parsed = parse(url);
	if (parsed == null) {
		return null;
	}
	const { host, path, params } = parsed;
	const parts = path.split('/').filter((part) => part !== '');

	const youtube = youtubeVideo(host, parts, params);
	if (youtube != null) {
		const start = startSeconds(params.get('t') ?? params.get('start'));
		return {
			id: 'youtube',
			site: 'YouTube',
			label: 'Embed YouTube video',
			isVideo: true,
			noun: 'video',
			ratio: parts[0] === 'shorts' ? 9 / 16 : 16 / 9,
			height: 0,
			frame: ({ player, autoplay }) =>
				player != null
					? `${player}/youtube?v=${youtube}${start != null ? `&t=${String(start)}` : ''}${autoplay ? '&play=1' : ''}`
					: null
		};
	}
	if (host === 'vimeo.com' || host === 'player.vimeo.com') {
		const at = host === 'player.vimeo.com' ? parts.indexOf('video') + 1 : 0;
		const id = parts[at];
		if (id == null || !/^\d+$/.test(id)) {
			return null;
		}
		// An unlisted video's key, as `vimeo.com/<id>/<key>` or `?h=<key>`
		const key = params.get('h') ?? (host === 'vimeo.com' ? parts[1] : undefined);
		const hash = key != null && /^[\da-f]+$/i.test(key) ? key : null;
		return {
			id: 'vimeo',
			site: 'Vimeo',
			label: 'Embed Vimeo video',
			isVideo: true,
			noun: 'video',
			ratio: 16 / 9,
			height: 0,
			frame: ({ autoplay }) =>
				withQuery(`https://player.vimeo.com/video/${id}`, {
					autoplay: autoplay ? '1' : null,
					h: hash
				})
		};
	}
	if (host === 'loom.com' && (parts[0] === 'share' || parts[0] === 'embed')) {
		const id = parts[1];
		if (id == null || !/^[\da-f]+$/i.test(id)) {
			return null;
		}
		return {
			id: 'loom',
			site: 'Loom',
			label: 'Embed Loom video',
			isVideo: true,
			noun: 'video',
			ratio: 16 / 9,
			height: 0,
			frame: ({ autoplay }) =>
				withQuery(`https://www.loom.com/embed/${id}`, { autoplay: autoplay ? '1' : null })
		};
	}
	if (host === 'open.spotify.com') {
		const kinds = ['track', 'album', 'playlist', 'episode', 'show', 'artist'];
		const at = parts.findIndex((part) => kinds.includes(part));
		const kind = parts[at];
		const id = parts[at + 1];
		if (kind == null || id == null || !/^[A-Za-z\d]+$/.test(id)) {
			return null;
		}
		return {
			id: 'spotify',
			site: 'Spotify',
			label: 'Embed Spotify',
			isVideo: false,
			noun: SPOTIFY_NOUNS[kind] ?? 'playlist',
			ratio: null,
			height: kind === 'track' || kind === 'episode' ? 152 : 352,
			frame: () => `https://open.spotify.com/embed/${kind}/${id}`
		};
	}
	if (
		(host === 'google.com' || host === 'maps.google.com') &&
		(parts[0] === 'maps' || host.startsWith('maps.'))
	) {
		const query = mapQuery(parts, params);
		if (query == null) {
			return null;
		}
		return {
			id: 'maps',
			site: 'Google Maps',
			label: 'Embed Google Maps',
			isVideo: false,
			noun: 'map',
			ratio: null,
			height: 900,
			// Notion's map, 900px tall in its 704px column
			startRatio: 704 / 900,
			frame: () => `https://www.google.com/maps?q=${encodeURIComponent(query)}&output=embed`
		};
	}
	if (host === 'figma.com' && ['file', 'design', 'proto', 'board'].includes(parts[0] ?? '')) {
		return {
			id: 'figma',
			site: 'Figma',
			label: 'Embed Figma',
			isVideo: false,
			noun: 'Figma file',
			ratio: null,
			height: 450,
			frame: () => `https://www.figma.com/embed?embed_host=kioku&url=${encodeURIComponent(url)}`
		};
	}
	return null;
}

/** The embed for any `https` page, framed as it is, as `/embed` makes; `null` for anything else */
export function anyEmbed(url: string): TEmbedTarget | null {
	const known = knownEmbed(url);
	if (known != null) {
		return known;
	}
	const parsed = parse(url);
	if (parsed?.protocol !== 'https:') {
		return null;
	}
	return {
		id: 'web',
		label: 'Embed',
		site: parsed.host,
		isVideo: false,
		noun: 'page',
		ratio: null,
		height: 320,
		frame: () => url
	};
}

/** What a Spotify link shows, by the kind of thing it links */
const SPOTIFY_NOUNS: Record<string, string> = {
	track: 'song',
	album: 'album',
	playlist: 'playlist',
	episode: 'episode',
	show: 'podcast',
	artist: 'artist'
};

/** `base` with the parameters of `params` that have a value */
function withQuery(base: string, params: Record<string, string | null>): string {
	const query = Object.entries(params)
		.filter((entry): entry is [string, string] => entry[1] != null)
		.map(([key, value]) => `${key}=${value}`)
		.join('&');
	return query !== '' ? `${base}?${query}` : base;
}

/** The host a card names for `url`, without `www.` */
export function hostOf(url: string): string {
	return parse(url)?.host ?? url;
}

function parse(
	url: string
): { protocol: string; host: string; path: string; params: URLSearchParams } | null {
	try {
		const parsed = new URL(url.trim());
		if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
			return null;
		}
		return {
			protocol: parsed.protocol,
			host: parsed.hostname.toLowerCase().replace(/^www\./, ''),
			path: parsed.pathname,
			params: parsed.searchParams
		};
	} catch {
		return null;
	}
}

/** The id of the YouTube video a link names, as `link_previews::youtube::video_id` reads it in Rust */
function youtubeVideo(host: string, parts: string[], params: URLSearchParams): string | null {
	let id: string | null | undefined = null;
	if (host === 'youtu.be') {
		id = parts[0];
	} else if (
		['youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtube-nocookie.com'].includes(host)
	) {
		if (parts[0] === 'watch') {
			id = params.get('v');
		} else if (['shorts', 'embed', 'live', 'v'].includes(parts[0] ?? '')) {
			id = parts[1];
		}
	}
	return id != null && /^[\w-]{11}$/.test(id) ? id : null;
}

/** Seconds from a `t=` or `start=`: `90`, `90s` or `1h2m3s` */
function startSeconds(value: string | null): number | null {
	if (value == null) {
		return null;
	}
	if (/^\d+s?$/.test(value)) {
		return Number.parseInt(value, 10);
	}
	const match = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(value);
	if (match == null || value === '') {
		return null;
	}
	const [, h = '0', m = '0', s = '0'] = match;
	return Number(h) * 3600 + Number(m) * 60 + Number(s);
}

/** What a Google Maps link shows: its place's name, its coordinates, or its search */
function mapQuery(parts: string[], params: URLSearchParams): string | null {
	const q = params.get('q') ?? params.get('query');
	if (q != null && q.trim() !== '') {
		return q;
	}
	const place = parts.indexOf('place');
	const name = place >= 0 ? parts[place + 1] : undefined;
	if (name != null) {
		return decodeURIComponent(name).replace(/\+/g, ' ');
	}
	const at = parts.find((part) => part.startsWith('@'));
	const coordinates = at != null ? /^@(-?[\d.]+),(-?[\d.]+)/.exec(at) : null;
	return coordinates != null ? `${coordinates[1] ?? ''},${coordinates[2] ?? ''}` : null;
}
