// Every habit of the view's days on a grid of the year, one row of weeks per habit. The view's filters and sorts
// apply first, so a view of only some days shows only those. A click opens the day's page in the side peek.
import { addDays, dateProperty, dayCell, habitProperties, rowsByDay, weekStart } from './habits.js';

const rowsPart = document.getElementById('rows');
const count = document.getElementById('count');
const title = document.getElementById('title');
const problem = document.getElementById('problem');

let days = new Map();

async function load() {
	const context = kioku.context;
	const dateName = dateProperty(context.database);
	const read = await rowsByDay(dateName, null);
	if (!read.ok) {
		problem.hidden = false;
		problem.textContent = read.message;
		return;
	}
	problem.hidden = true;
	days = read.value.days;
	const today = context.today;
	const year = [...days.keys()].at(-1)?.slice(0, 4) ?? today.slice(0, 4);
	title.textContent = year;
	count.textContent = `${read.value.matching} ${read.value.matching === 1 ? 'day' : 'days'}`;
	const first = weekStart(`${year}-01-01`);
	const last = `${year}-12-31`;
	rowsPart.replaceChildren(
		...habitProperties(context.database).map((habit) => {
			const part = document.createElement('section');
			part.className = 'habits-row';
			const name = document.createElement('h3');
			const done = [...days.values()].filter((row) => row.values[habit] === true).length;
			name.textContent = `${habit} · ${done}`;
			const grid = document.createElement('div');
			grid.className = 'habits-grid';
			grid.setAttribute('aria-label', habit);
			for (let day = first; day <= last; day = addDays(day, 1)) {
				grid.append(dayCell(day, days.get(day)?.values[habit] === true, today));
			}
			part.append(name, grid);
			return part;
		})
	);
}

rowsPart.addEventListener('click', (event) => {
	const day = event.target.closest('.habits-day')?.dataset.day;
	const row = day != null ? days.get(day) : null;
	if (row != null) {
		void kioku.open(row.id);
	}
});

await kioku.ready();
kioku.on('changed', () => void load());
kioku.on('context', () => void load());
await load();
