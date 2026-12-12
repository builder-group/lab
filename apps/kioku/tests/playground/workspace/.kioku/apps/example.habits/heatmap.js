// A habit's last weeks as a grid of days, a column per week. A click checks or unchecks the day, making its row when
// the log has none. Which habit is the block's `habit` setting, a checkbox the person picks in its Settings; Kioku
// shows "Set up" in the block's place until it is set, so this page always has one. `weeks` comes with its default.
import { addDays, dateProperty, dayCell, rowsByDay, weekStart } from './habits.js';

let weeks = 26;
const name = document.getElementById('name');
const grid = document.getElementById('grid');
const summary = document.getElementById('summary');
const problem = document.getElementById('problem');

let days = new Map();

function tell(message) {
	problem.hidden = message == null;
	problem.textContent = message ?? '';
}

async function load() {
	const context = kioku.context;
	const dateName = dateProperty(context.database);
	const read = await kioku.block.data();
	const habit = read.ok ? read.value.habit : null;
	weeks = read.ok ? Math.min(53, Math.max(1, Math.round(read.value.weeks))) || 26 : 26;
	if (dateName == null || habit == null) {
		tell('Connect a database with a date and a checkbox for each habit.');
		return;
	}
	name.textContent = habit;

	const first = weekStart(addDays(context.today, -7 * (weeks - 1)));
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
	for (let day = first, i = 0; i < weeks * 7; i++, day = addDays(day, 1)) {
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

await kioku.ready();
kioku.on('changed', () => void load());
kioku.on('context', () => void load());
await load();
