// One block over two databases: the tasks due by today that aren't done, from `tasks`, and today's habits, from
// `days`. Each call names the database it means by its key in app.yaml, `{ database: 'tasks' }`; the context holds
// both under `kioku.context.databases`. Checking a task sets its status to the first option of the done group.

const $ = (id) => document.getElementById(id);

function tell(message) {
	$('problem').hidden = message == null;
	$('problem').textContent = message ?? '';
}

const byType = (database, type) => database.properties.find((p) => p.type === type);

async function drawTasks() {
	const tasks = kioku.context.databases.tasks;
	const due = byType(tasks, 'date');
	const status = byType(tasks, 'status');
	const read = await kioku.rows.query({
		database: 'tasks',
		filter: [{ property: due.name, op: 'on_or_before', value: kioku.context.today }],
		sort: [{ property: due.name, direction: 'ascending' }],
		limit: 50
	});
	if (!read.ok) {
		tell(read.message);
		return;
	}
	const done = Object.keys(status.groups ?? {}).filter((name) => status.groups[name] === 'done');
	const open = read.value.rows.filter((row) => !done.includes(row.values[status.name]));
	$('no-tasks').hidden = open.length > 0;
	$('tasks').replaceChildren(
		...open.map((row) => {
			const item = document.createElement('li');
			const check = document.createElement('input');
			check.type = 'checkbox';
			check.setAttribute('aria-label', `Mark ${row.title || 'Untitled'} done`);
			check.disabled = kioku.context.readOnly || done.length === 0;
			check.addEventListener('change', async () => {
				const written = await kioku.rows.update(row.id, { [status.name]: done[0] }, { database: 'tasks' });
				if (!written.ok) {
					tell(written.message);
					check.checked = false;
				}
			});
			const title = document.createElement('a');
			title.textContent = row.title || 'Untitled';
			title.addEventListener('click', () => void kioku.open(row.id));
			item.append(check, title);
			const day = row.values[due.name];
			if (typeof day === 'string' && day < kioku.context.today) {
				const late = document.createElement('span');
				late.className = 'today-late';
				late.textContent = new Date(`${day}T12:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
				item.append(late);
			}
			return item;
		})
	);
}

async function drawHabits() {
	const days = kioku.context.databases.days;
	const date = byType(days, 'date');
	const settings = await kioku.settings();
	const picked = settings.ok ? (settings.value.habits ?? []) : [];
	const habits = picked.length > 0 ? picked : days.properties.filter((p) => p.type === 'checkbox').map((p) => p.name);
	const today = kioku.context.today;
	const read = await kioku.rows.query({
		database: 'days',
		filter: [{ property: date.name, op: 'is', value: today }],
		limit: 1
	});
	if (!read.ok) {
		tell(read.message);
		return;
	}
	let row = read.value.rows[0] ?? null;
	$('habits').replaceChildren(
		...habits.map((habit) => {
			const button = document.createElement('button');
			button.type = 'button';
			button.textContent = habit;
			button.setAttribute('aria-pressed', String(row?.values[habit] === true));
			button.disabled = kioku.context.readOnly;
			button.addEventListener('click', async () => {
				const isDone = button.getAttribute('aria-pressed') !== 'true';
				button.setAttribute('aria-pressed', String(isDone));
				const written =
					row != null
						? await kioku.rows.update(row.id, { [habit]: isDone }, { database: 'days' })
						: await kioku.rows.create({ [date.name]: today, [habit]: isDone }, { title: today, database: 'days' });
				if (!written.ok) {
					tell(written.message);
					button.setAttribute('aria-pressed', String(!isDone));
					return;
				}
				row = row ?? written.value;
			});
			return button;
		})
	);
}

async function draw() {
	tell(null);
	$('day').textContent = new Date(`${kioku.context.today}T12:00`).toLocaleDateString('en-US', {
		weekday: 'long',
		month: 'long',
		day: 'numeric'
	});
	await Promise.all([drawTasks(), drawHabits()]);
}

await kioku.ready();
kioku.on('changed', () => void draw());
kioku.on('context', () => void draw());
await draw();
