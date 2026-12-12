// The newest items of the reading list, unread first, each with its feed and day; a click opens its row.

const $ = (id) => document.getElementById(id);

async function load() {
	const settings = await kioku.settings();
	const count = settings.ok ? Number(settings.value.count ?? 8) : 8;
	const read = await kioku.rows.query({
		sort: [
			{ property: 'Read', direction: 'ascending' },
			{ property: 'Published', direction: 'descending' }
		],
		limit: count
	});
	if (!read.ok) {
		$('empty').hidden = false;
		$('empty').textContent = read.message;
		return;
	}
	$('empty').hidden = read.value.rows.length > 0;
	$('items').replaceChildren(
		...read.value.rows.map((row) => {
			const item = document.createElement('li');
			item.className = 'item';
			item.toggleAttribute('data-read', row.values.Read === true);
			const title = document.createElement('span');
			title.className = 'item-title';
			title.textContent = row.title;
			const meta = document.createElement('span');
			meta.className = 'item-meta';
			meta.textContent = [row.values.Source, row.values.Published].filter(Boolean).join(' · ');
			item.append(title, meta);
			item.addEventListener('click', () => void kioku.open(row.id));
			return item;
		})
	);
}

kioku.on('changed', () => void load());
kioku.on('context', () => void load());
void kioku.ready().then(load);
