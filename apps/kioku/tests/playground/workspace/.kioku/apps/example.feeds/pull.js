// Pulls each feed the `feeds` setting lists and keeps one row per item in the reading list, found again by its link,
// so a run adds what is new and updates what changed. An RSS feed's items are `<item>`s, an Atom feed's `<entry>`s.

/** @type {KJob} */
export default async function pull(kioku) {
	const settings = await kioku.settings();
	if (!settings.ok) {
		throw new Error(settings.message);
	}
	const feeds = String(settings.value.feeds ?? '')
		.split(/\s+/)
		.filter((url) => url !== '');
	let added = 0;
	const failed = [];
	for (const url of feeds) {
		const answer = await kioku.fetch(url);
		if (!answer.ok || answer.value.status !== 200) {
			failed.push(new URL(url).host);
			continue;
		}
		for (const item of itemsOf(answer.value.text)) {
			const written = await kioku.rows.upsert({
				key: 'Link',
				title: item.title,
				values: { Link: item.link, Source: item.source, Published: item.published }
			});
			if (!written.ok) {
				throw new Error(written.message);
			}
			if (written.value.created) {
				added += 1;
			}
		}
	}
	if (failed.length === feeds.length && feeds.length > 0) {
		throw new Error(`Couldn't reach ${failed.join(', ')}.`);
	}
	const words = [`Added ${added} new ${added === 1 ? 'item' : 'items'}`];
	if (failed.length > 0) {
		words.push(`couldn't reach ${failed.join(', ')}`);
	}
	return `${words.join(', ')}.`;
}

/** The items of an RSS or Atom feed's text, newest first as the feed lists them */
function itemsOf(text) {
	const doc = new DOMParser().parseFromString(text, 'application/xml');
	const source = textOf(doc.querySelector('channel > title, feed > title'));
	return [...doc.querySelectorAll('item, entry')]
		.map((node) => {
			const link =
				textOf(node.querySelector('link')) ||
				(node.querySelector('link[rel="alternate"], link')?.getAttribute('href') ?? '');
			const date = textOf(node.querySelector('pubDate, published, updated'));
			const published = Number.isNaN(Date.parse(date)) ? null : new Date(date).toISOString().slice(0, 10);
			return { title: textOf(node.querySelector('title')) || link, link, source, published };
		})
		.filter((item) => item.link !== '');
}

function textOf(node) {
	return node?.textContent?.trim() ?? '';
}
