// What the heatmap block and the Year view share: days, and the rows of the connected daily log by day.

/** `YYYY-MM-DD` of a date, in the person's time zone */
export function isoDay(date) {
	const pad = (n) => String(n).padStart(2, '0');
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** The date of a `YYYY-MM-DD` day at noon, so adding days never crosses a daylight saving change wrongly */
export function dateOf(day) {
	const [y, m, d] = day.split('-').map(Number);
	return new Date(y, m - 1, d, 12);
}

export function addDays(day, count) {
	const date = dateOf(day);
	date.setDate(date.getDate() + count);
	return isoDay(date);
}

/** The Monday on or before `day` */
export function weekStart(day) {
	const date = dateOf(day);
	return addDays(day, -((date.getDay() + 6) % 7));
}

/** The database's first date property, which says which day a row is */
export function dateProperty(database) {
	return database?.properties.find((p) => p.type === 'date')?.name ?? null;
}

/** The database's checkboxes, each a habit */
export function habitProperties(database) {
	return (database?.properties ?? []).filter((p) => p.type === 'checkbox').map((p) => p.name);
}

/** The rows from `from` on, by day, the first row of a day where two share one */
export async function rowsByDay(dateName, from) {
	const days = new Map();
	let offset = 0;
	for (;;) {
		const read = await kioku.rows.query({
			filter: from != null ? [{ property: dateName, op: 'on_or_after', value: from }] : [],
			sort: [{ property: dateName, direction: 'ascending' }],
			limit: 1000,
			offset
		});
		if (!read.ok) {
			return read;
		}
		for (const row of read.value.rows) {
			const day = typeof row.values[dateName] === 'string' ? row.values[dateName].slice(0, 10) : null;
			if (day != null && !days.has(day)) {
				days.set(day, row);
			}
		}
		offset += read.value.rows.length;
		if (offset >= read.value.matching || read.value.rows.length === 0) {
			return { ok: true, value: { days, matching: read.value.matching } };
		}
	}
}

/** A day's cell: a button whose label says the day and whether the habit was done */
export function dayCell(day, isDone, today) {
	const cell = document.createElement('button');
	cell.type = 'button';
	cell.className = 'habits-day';
	cell.dataset.day = day;
	cell.dataset.done = String(isDone);
	if (day === today) {
		cell.dataset.today = '';
	}
	if (day > today) {
		cell.dataset.future = '';
	}
	cell.title = day;
	cell.setAttribute('aria-label', `${day}: ${isDone ? 'done' : 'not done'}`);
	cell.setAttribute('aria-pressed', String(isDone));
	return cell;
}
