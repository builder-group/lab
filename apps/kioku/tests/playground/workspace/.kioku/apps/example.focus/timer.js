// A focus timer: pick a task of the connected database, press Start, and when the time is up the minutes are added
// to the task's number property, such as Focus minutes. The block's data:
//   minutes: 25            how long a focus lasts, 25 without it
//   property: Focus minutes the number to add to, found by name or type without it
// A running timer is kept in kioku.storage, so it survives closing the page and is credited when the page shows again.
// It is keyed by the block's id, which the block gets the first time a timer starts, so two timers run apart.
// Kioku shows the block only once the app is allowed and connected to a database, so the context has one.

import { addMinutes, formatMinutes, minutesProperty, show } from './shared.js';

const $ = (id) => document.getElementById(id);

let data = {};
let property = null;
let tasks = [];
let timer = null; // { task, title, minutes, endsAt }
let ticking = null;
let finishing = false;

// The app's storage is shared by all its blocks, so each block keeps its own keys by its id, `null` until it has one
let blockId = null;
function key(name) {
	return `${name}:${blockId}`;
}

function duration() {
	const minutes = Number(data.minutes);
	return Number.isFinite(minutes) && minutes > 0 ? minutes : 25;
}

function clock(ms) {
	const seconds = Math.max(0, Math.ceil(ms / 1000));
	const m = Math.floor(seconds / 60);
	const s = seconds % 60;
	return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function problem(message) {
	show($('problem'), message != null);
	$('problem').textContent = message ?? '';
	show($('timer'), message == null);
}

function note(message, done = false) {
	$('note').textContent = message ?? '';
	$('note').classList.toggle('is-done', done);
}

function drawTasks() {
	const select = $('task');
	const chosen = select.value;
	select.replaceChildren(
		...tasks.map((task) => {
			const option = document.createElement('option');
			option.value = task.id;
			option.textContent = task.title || 'Untitled';
			return option;
		})
	);
	if (tasks.length === 0) {
		const option = document.createElement('option');
		option.textContent = 'No tasks yet';
		option.value = '';
		select.append(option);
	}
	if (tasks.some((task) => task.id === chosen)) select.value = chosen;
	$('start').disabled = tasks.length === 0 || kioku.context.readOnly;
}

function draw() {
	const running = timer != null;
	show($('idle'), !running);
	show($('running'), running);
	show($('progress'), running);
	$('clock').classList.toggle('is-faint', !running);
	if (!running) {
		$('clock').textContent = clock(duration() * 60_000);
		return;
	}
	const left = timer.endsAt - Date.now();
	$('clock').textContent = clock(left);
	$('running-task').textContent = timer.title || 'Untitled';
	const total = timer.minutes * 60_000;
	$('progress-fill').style.width = `${Math.min(100, ((total - left) / total) * 100)}%`;
}

// The tasks not done yet, by the status's groups where the database has a status, so the picker leaves Done out
function notDone() {
	const status = kioku.context.database.properties.find((p) => p.type === 'status' && p.groups);
	if (status == null) return [];
	return [{ any: ['todo', 'doing'].map((group) => ({ property: status.name, op: 'in_group', value: group })) }];
}

async function loadTasks() {
	const read = await kioku.rows.query({ filter: notDone(), limit: 500 });
	if (!read.ok) {
		problem(read.message);
		return false;
	}
	tasks = read.value.rows;
	drawTasks();
	return true;
}

async function load() {
	const database = kioku.context.database;
	shown = `${database?.id}:${kioku.context.readOnly}`;
	const read = await kioku.block.data();
	data = read.ok ? read.value : {};
	property = minutesProperty(database, data.property);
	if (property == null) {
		problem(
			data.property
				? `${database.name} has no number property named ${data.property}.`
				: `Add a number property, such as Focus minutes, to ${database.name} to keep the minutes you focus.`
		);
		return;
	}
	if (!(await loadTasks())) return;
	problem(null);
	blockId = kioku.context.instance.id;
	const kept = blockId != null ? await kioku.storage.get(key('timer')) : null;
	timer = kept?.ok ? kept.value : null;
	if (timer == null && blockId != null) {
		const last = await kioku.storage.get(key('task'));
		if (last.ok && tasks.some((task) => task.id === last.value)) $('task').value = last.value;
	}
	draw();
	tick();
}

async function start() {
	const task = tasks.find((t) => t.id === $('task').value);
	if (task == null) return;
	if (blockId == null) {
		const given = await kioku.block.id();
		if (!given.ok) {
			note(given.message);
			return;
		}
		blockId = given.value;
	}
	const minutes = duration();
	timer = { task: task.id, title: task.title, minutes, endsAt: Date.now() + minutes * 60_000 };
	const saved = await kioku.storage.set(key('timer'), timer);
	if (!saved.ok) {
		timer = null;
		note(saved.message);
		return;
	}
	await kioku.storage.set(key('task'), task.id);
	note(null);
	draw();
	tick();
}

async function stop() {
	timer = null;
	await kioku.storage.remove(key('timer'));
	note('Stopped. Nothing was added.');
	draw();
}

/** Adds the timer's minutes to its task, reading the task's minutes again first */
async function finish() {
	if (finishing || timer == null) return;
	finishing = true;
	const done = timer;
	const read = await kioku.rows.get(done.task);
	if (!read.ok) {
		finishing = false;
		timer = null;
		await kioku.storage.remove(key('timer'));
		note(read.code === 'not_found' ? `${done.title} is gone, so the minutes weren't added.` : read.message);
		draw();
		return;
	}
	const row = read.value;
	const total = addMinutes(row.values[property.name], done.minutes);
	const written = await kioku.rows.update(done.task, { [property.name]: total });
	finishing = false;
	if (!written.ok) {
		// Keep the timer, so the next tick or showing the page again tries once more
		note(`Couldn't add the minutes: ${written.message}`);
		return;
	}
	timer = null;
	await kioku.storage.remove(key('timer'));
	note(`Done. Added ${formatMinutes(done.minutes)} to ${done.title || 'Untitled'}, ${formatMinutes(total)} in all.`, true);
	draw();
}

function tick() {
	clearInterval(ticking);
	ticking = null;
	if (timer == null) return;
	if (timer.endsAt <= Date.now()) {
		void finish();
		return;
	}
	ticking = setInterval(() => {
		if (timer == null) {
			clearInterval(ticking);
			return;
		}
		draw();
		if (timer.endsAt <= Date.now()) {
			clearInterval(ticking);
			void finish();
		}
	}, 250);
}

$('start').addEventListener('click', () => void start());
$('stop').addEventListener('click', () => void stop());
$('running-task').addEventListener('click', () => timer && void kioku.open(timer.task));
$('task').addEventListener('change', () => {
	if (blockId != null) void kioku.storage.set(key('task'), $('task').value);
});

await kioku.ready();
// Read again for another database or whether writes are allowed; the block's id arriving changes neither
let shown = null;
kioku.on('context', (context) => {
	const next = `${context.database?.id}:${context.readOnly}`;
	if (next !== shown) void load();
});
kioku.on('changed', (what) => {
	if (what.data) void load();
	else if (what.rows) void loadTasks();
});
await load();
