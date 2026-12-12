// When a task with a Repeat value is marked done, makes the next one, with the same title, due one interval after the
// done one, and repeating as it did; then takes Repeat off the done task, so it makes the next only once. Its own
// writes don't run it again.

const STEPS = { daily: [0, 0, 1], weekly: [0, 0, 7], monthly: [0, 1, 0], yearly: [1, 0, 0] };

/** @type {KJob} */
export default async function next(kioku) {
	const done = await kioku.rows.query({
		filter: [
			{ property: 'Done', op: 'is', value: true },
			{ property: 'Repeat', op: 'is_not_empty' }
		],
		limit: 100
	});
	if (!done.ok) {
		throw new Error(done.message);
	}
	let made = 0;
	for (const task of done.value.rows) {
		const step = STEPS[String(task.values.Repeat).toLowerCase()];
		if (step == null) {
			continue;
		}
		const created = await kioku.rows.create(
			{ Due: after(task.values.Due, step, kioku.context.today), Done: false, Repeat: task.values.Repeat },
			{ title: task.title }
		);
		if (!created.ok) {
			throw new Error(created.message);
		}
		const kept = await kioku.rows.update(task.id, { Repeat: null });
		if (!kept.ok) {
			throw new Error(kept.message);
		}
		made += 1;
	}
	return made === 0 ? 'No repeating task was done.' : `Made ${made} next ${made === 1 ? 'task' : 'tasks'}.`;
}

/** The day `step`, years, months and days, after `due`, a `YYYY-MM-DD` or a range, or after today without one */
function after(due, [years, months, days], today) {
	const from = typeof due === 'string' ? due : (due?.start ?? today);
	const [y, m, d] = from.slice(0, 10).split('-').map(Number);
	const day = new Date(Date.UTC(y + years, m - 1 + months, d + days));
	return day.toISOString().slice(0, 10);
}
