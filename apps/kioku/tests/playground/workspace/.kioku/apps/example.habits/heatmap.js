// A habit's last half year as a grid of days, a column per week. A click checks or unchecks the day, making its row
// when the log has none. The block's data says which habit: `habit: Workout`.
import { addDays, dateProperty, dayCell, habitProperties, rowsByDay, weekStart } from './habits.js';

const WEEKS = 26;
const select = document.getElementById('habit');
const grid = document.getElementById('grid');
const summary = document.getElementById('summary');
const problem = document.getElementById('problem');

let data = {};
let days = new Map();

function tell(message) {
	problem.hidden = message == null;
	problem.textContent = message ?? '';
}

async function load() {
	const context = kioku.context;
	const dateName = dateProperty(context.database);
	const habits = habitProperties(context.database);
	const read = await kioku.block.data();
	data = read.ok ? read.value : {};
	const habit = habits.includes(data.habit) ? data.habit : habits[0];
	if (dateName == null || habit == null) {
		tell('Connect a database with a date and a checkbox for each habit.');
		return;
	}
	select.replaceChildren(...habits.map((name) => new Option(name, name, false, name === habit)));
	select.disabled = context.readOnly;

	const first = weekStart(addDays(context.today, -7 * (WEEKS - 1)));
	const rows = await rowsByDay(dateName, first);
	if (!rows.ok) {
		tell(rows.message);
		return;
	}
	tell(null);
	days = rows.value.days;
	draw(first, habit);
}

function draw(first, habit) {
	const today = kioku.context.today;
	const cells = [];
	for (let day = first, i = 0; i < WEEKS * 7; i++, day = addDays(day, 1)) {
		cells.push(dayCell(day, days.get(day)?.values[habit] === true, today));
	}
	grid.replaceChildren(...cells);
	const month = addDays(today, -29);
	const done = [...days].filter(([day, row]) => day >= month && day <= today && row.values[habit] === true);
	summary.textContent = `${done.length} of the last 30 days`;
	grid.dataset.habit = habit;
}

grid.addEventListener('click', async (event) => {
	const cell = event.target.closest('.habits-day');
	if (cell == null || kioku.context.readOnly) {
		return;
	}
	const habit = grid.dataset.habit;
	const day = cell.dataset.day;
	const isDone = cell.dataset.done !== 'true';
	// Shown at once; Kioku's answer, or its refusal, follows
	cell.dataset.done = String(isDone);
	cell.setAttribute('aria-label', `${day}: ${isDone ? 'done' : 'not done'}`);
	cell.setAttribute('aria-pressed', String(isDone));
	const row = days.get(day);
	const written =
		row != null
			? await kioku.rows.update(row.id, { [habit]: isDone })
			: await kioku.rows.create(
					{ [dateProperty(kioku.context.database)]: day, [habit]: isDone },
					{ title: day }
				);
	if (!written.ok) {
		tell(written.message);
		await load();
		return;
	}
	if (row == null) {
		days.set(day, written.value);
	} else {
		row.values[habit] = isDone;
	}
});

select.addEventListener('change', async () => {
	const saved = await kioku.block.setData({ ...data, habit: select.value });
	if (!saved.ok) {
		tell(saved.message);
	}
});

await kioku.ready();
kioku.on('changed', () => void load());
kioku.on('context', () => void load());
await load();
