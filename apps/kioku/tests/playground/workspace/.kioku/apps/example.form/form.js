// A form that adds a row to the connected database: Name, the row's title, then each property the `fields` setting
// picks, as an input that fits its type. Kioku shows "Set up" until fields are picked, so there is always one.

const $ = (id) => document.getElementById(id);

let settings = {};

function tell(message) {
	$('problem').hidden = message == null;
	$('problem').textContent = message ?? '';
}

/** An input for a property of `type`, named by the property */
function inputFor(property, id) {
	if (property.options != null) {
		const select = document.createElement('select');
		select.multiple = property.type === 'multi_select';
		const options = property.options.map((name) => new Option(name, name));
		select.replaceChildren(...(select.multiple ? [] : [new Option('', '')]), ...options);
		select.id = id;
		return select;
	}
	const input = document.createElement('input');
	input.id = id;
	input.type =
		{ number: 'number', date: 'date', checkbox: 'checkbox', url: 'url', email: 'email', phone: 'tel' }[property.type] ??
		'text';
	if (property.type === 'number') {
		input.step = 'any';
	}
	return input;
}

/** The value an input holds as the row takes it, `undefined` when it is left empty */
function valueOf(property, input) {
	if (property.type === 'checkbox') {
		return input.checked;
	}
	if (property.type === 'multi_select') {
		const picked = [...input.selectedOptions].map((o) => o.value);
		return picked.length > 0 ? picked : undefined;
	}
	if (input.value.trim() === '') {
		return undefined;
	}
	return property.type === 'number' ? Number(input.value) : input.value.trim();
}

async function load() {
	const read = await kioku.settings();
	settings = read.ok ? read.value : {};
	const { database, readOnly } = kioku.context;
	const picked = (settings.fields ?? []).flatMap((name) => database.properties.find((p) => p.name === name) ?? []);
	const rows = [{ name: 'Name', type: 'title' }, ...picked].flatMap((property, i) => {
		const id = `field-${i}`;
		const label = document.createElement('label');
		label.htmlFor = id;
		label.textContent = property.name;
		const input = property.type === 'title' ? inputFor({ type: 'text' }, id) : inputFor(property, id);
		input.disabled = readOnly;
		if (property.type === 'title') {
			input.dataset.title = '';
		} else {
			input.dataset.property = property.name;
		}
		return [label, input];
	});
	$('fields').replaceChildren(...rows);
	$('send').textContent = settings.button || 'Add';
	$('send').disabled = readOnly;
	$('done-text').textContent = settings.done || 'Added.';
}

$('form').addEventListener('submit', async (event) => {
	event.preventDefault();
	const { database } = kioku.context;
	const values = {};
	const title = $('fields').querySelector('[data-title]')?.value.trim() ?? '';
	for (const input of $('fields').querySelectorAll('[data-property]')) {
		const name = input.dataset.property;
		const property = database.properties.find((p) => p.name === name);
		if (property == null) {
			continue;
		}
		const value = valueOf(property, input);
		if (value !== undefined) {
			values[name] = value;
		}
	}
	$('send').disabled = true;
	const made = await kioku.rows.create(values, { title });
	$('send').disabled = false;
	if (!made.ok) {
		tell(made.message);
		return;
	}
	tell(null);
	$('form').hidden = true;
	$('done').hidden = false;
});

$('again').addEventListener('click', async () => {
	await load();
	$('done').hidden = true;
	$('form').hidden = false;
});

await kioku.ready();
kioku.on('changed', (what) => what.data && void load());
kioku.on('context', () => void load());
await load();
