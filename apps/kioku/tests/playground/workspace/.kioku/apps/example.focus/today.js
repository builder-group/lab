// Today's tasks of the database, those whose date is today, with the minutes focused on each and in all. The view's
// own filters and sorts apply first; a row opens in the side peek.

import { formatMinutes, minutesProperty, show } from './shared.js';

const $ = (id) => document.getElementById(id);

function problem(message) {
	show($('problem'), message != null);
	$('problem').textContent = message ?? '';
}

function statusOf(row, database) {
	const status = database.properties.find((p) => p.type === 'status');
	return status ? row.values[status.name] : null;
}

async function draw() {
	const { database, today } = kioku.context;
	const date = database.properties.find((p) => p.type === 'date');
	const minutes = minutesProperty(database);
	if (date == null || minutes == null) {
		problem(`${database.name} needs a date and a number property, such as Due and Focus minutes.`);
		return;
	}
	const read = await kioku.rows.query({
		filter: [
			{ property: date.name, op: 'on_or_after', value: today },
			{ property: date.name, op: 'on_or_before', value: today }
		],
		limit: 500
	});
	if (!read.ok) {
		problem(read.message);
		return;
	}
	problem(null);
	const rows = read.value.rows;
	const most = Math.max(25, ...rows.map((row) => Number(row.values[minutes.name]) || 0));
	const total = rows.reduce((sum, row) => sum + (Number(row.values[minutes.name]) || 0), 0);
	$('day').textContent = new Date(`${today}T12:00`).toLocaleDateString(undefined, {
		weekday: 'long',
		day: 'numeric',
		month: 'long'
	});
	$('total').textContent = formatMinutes(total);
	show($('empty'), rows.length === 0);
	$('rows').replaceChildren(
		...rows.map((row) => {
			const value = Number(row.values[minutes.name]) || 0;
			const item = document.createElement('li');
			item.className = 'today-row';
			item.tabIndex = 0;
			item.innerHTML =
				'<span class="today-title"><span></span><span class="kioku-muted"></span></span>' +
				'<span class="today-bar"><div></div></span><span class="today-minutes"></span>';
			item.querySelector('.today-title > span').textContent = row.title || 'Untitled';
			item.querySelector('.today-title .kioku-muted').textContent = statusOf(row, database) ?? '';
			item.querySelector('.today-bar > div').style.width = `${(value / most) * 100}%`;
			item.querySelector('.today-minutes').textContent = formatMinutes(value);
			const open = () => void kioku.open(row.id);
			item.addEventListener('click', open);
			item.addEventListener('keydown', (event) => event.key === 'Enter' && open());
			return item;
		})
	);
}

await kioku.ready();
kioku.on('context', () => void draw());
kioku.on('changed', () => void draw());
await draw();
