// A chart of the database's rows, the same page for the block and the view: rows counted, summed or averaged by the
// `group` setting's values, drawn as bars, a line, a donut or one number in the theme's colors. In a view, the
// view's filters and sorts apply first. The settings come from `kioku.settings()`, each default filled in.

const SVG = 'http://www.w3.org/2000/svg';
// The theme's colors a donut's slices and a legend take in turn
const COLORS = ['--kioku-accent', '--kioku-success', '--kioku-warning', '--kioku-error', '--kioku-link', '--kioku-text-faint'];

const $ = (id) => document.getElementById(id);

function tell(message) {
	$('problem').hidden = message == null;
	$('problem').textContent = message ?? '';
	document.querySelector('.chart').hidden = message != null;
}

/** Every row the chart counts, a page of 1,000 at a time */
async function allRows() {
	const rows = [];
	for (;;) {
		const read = await kioku.rows.query({ limit: 1000, offset: rows.length });
		if (!read.ok) {
			return read;
		}
		rows.push(...read.value.rows);
		if (rows.length >= read.value.matching || read.value.rows.length === 0 || rows.length >= 10000) {
			return { ok: true, value: rows };
		}
	}
}

/** The labels a row's value of the property counts under: a date by its month, a checkbox as checked or not */
function labelsOf(value, type) {
	if (value == null || value === '' || (Array.isArray(value) && value.length === 0)) {
		return type === 'checkbox' ? ['Unchecked'] : ['Empty'];
	}
	if (type === 'checkbox') {
		return [value === true ? 'Checked' : 'Unchecked'];
	}
	if (type === 'date') {
		const day = typeof value === 'string' ? value : value.start;
		return [day.slice(0, 7)];
	}
	return Array.isArray(value) ? value.map(String) : [String(value)];
}

/** The groups in the order a person reads them: a property's options in order, months by time, else by size */
function ordered(groups, property) {
	const entries = [...groups.entries()];
	if (property.options != null) {
		const at = (label) => {
			const i = property.options.indexOf(label);
			return i === -1 ? property.options.length : i;
		};
		return entries.sort((a, b) => at(a[0]) - at(b[0]));
	}
	if (property.type === 'date') {
		return entries.sort((a, b) => a[0].localeCompare(b[0]));
	}
	return entries.sort((a, b) => b[1].count - a[1].count);
}

function monthName(label) {
	return /^\d{4}-\d{2}$/.test(label)
		? new Date(`${label}-01T12:00`).toLocaleDateString('en-US', { month: 'short', year: 'numeric' })
		: label;
}

function element(name, attributes) {
	const node = document.createElementNS(SVG, name);
	for (const [key, value] of Object.entries(attributes)) {
		node.setAttribute(key, String(value));
	}
	return node;
}

function color(i) {
	return `var(${COLORS[i % COLORS.length]})`;
}

function format(number) {
	return Number.isInteger(number) ? number.toLocaleString('en-US') : number.toLocaleString('en-US', { maximumFractionDigits: 1 });
}

function bars(points) {
	const width = 560;
	const height = 160;
	const most = Math.max(1, ...points.map((p) => p.value));
	const step = width / points.length;
	const svg = element('svg', { viewBox: `0 0 ${width} ${height + 20}`, role: 'img' });
	svg.append(element('line', { x1: 0, y1: height, x2: width, y2: height, class: 'chart-axis' }));
	points.forEach((point, i) => {
		const h = (point.value / most) * (height - 14);
		const barWidth = Math.min(step * 0.6, 56);
		const bar = element('rect', {
			x: i * step + (step - barWidth) / 2,
			y: height - h,
			width: barWidth,
			height: h,
			rx: 4,
			fill: color(0),
			'fill-opacity': 0.85
		});
		bar.append(Object.assign(element('title', {}), { textContent: `${point.label}: ${format(point.value)}` }));
		const label = element('text', { x: i * step + step / 2, y: height + 14, 'text-anchor': 'middle' });
		label.textContent = point.label;
		const value = element('text', { x: i * step + step / 2, y: height - h - 4, 'text-anchor': 'middle' });
		value.textContent = format(point.value);
		svg.append(bar, label, value);
	});
	return svg;
}

function line(points) {
	const width = 560;
	const height = 160;
	const most = Math.max(1, ...points.map((p) => p.value));
	const step = points.length > 1 ? width / (points.length - 1) : 0;
	const at = (point, i) => [points.length > 1 ? i * step : width / 2, height - (point.value / most) * (height - 14)];
	const svg = element('svg', { viewBox: `0 0 ${width} ${height + 20}`, role: 'img' });
	svg.append(element('line', { x1: 0, y1: height, x2: width, y2: height, class: 'chart-axis' }));
	svg.append(
		element('polyline', {
			points: points.map((p, i) => at(p, i).join(',')).join(' '),
			fill: 'none',
			stroke: color(0),
			'stroke-width': 2,
			'stroke-linejoin': 'round'
		})
	);
	points.forEach((point, i) => {
		const [x, y] = at(point, i);
		const dot = element('circle', { cx: x, cy: y, r: 3, fill: color(0) });
		dot.append(Object.assign(element('title', {}), { textContent: `${point.label}: ${format(point.value)}` }));
		const label = element('text', { x, y: height + 14, 'text-anchor': 'middle' });
		label.textContent = point.label;
		svg.append(dot, label);
	});
	return svg;
}

function donut(points) {
	const total = points.reduce((sum, p) => sum + p.value, 0) || 1;
	const size = 160;
	const radius = 60;
	const circumference = 2 * Math.PI * radius;
	const svg = element('svg', { viewBox: `0 0 ${size} ${size}`, role: 'img', style: `max-width: ${size}px` });
	let offset = 0;
	points.forEach((point, i) => {
		const length = (point.value / total) * circumference;
		const slice = element('circle', {
			cx: size / 2,
			cy: size / 2,
			r: radius,
			fill: 'none',
			stroke: color(i),
			'stroke-width': 22,
			'stroke-dasharray': `${length} ${circumference - length}`,
			'stroke-dashoffset': -offset,
			transform: `rotate(-90 ${size / 2} ${size / 2})`
		});
		slice.append(Object.assign(element('title', {}), { textContent: `${point.label}: ${format(point.value)}` }));
		svg.append(slice);
		offset += length;
	});
	return svg;
}

async function draw() {
	const settingsRead = await kioku.settings();
	const settings = settingsRead.ok ? settingsRead.value : {};
	const { database } = kioku.context;
	const property =
		database.properties.find((p) => p.name === settings.group) ??
		database.properties.find((p) => p.type === 'select' || p.type === 'status');
	const value = database.properties.find((p) => p.name === settings.value && p.type === 'number');
	const measure = value == null ? 'count' : settings.measure;
	if (property == null && settings.chart !== 'number') {
		tell(`Pick what to group by in the settings: ${database.name} has no select or status.`);
		return;
	}
	const read = await allRows();
	if (!read.ok) {
		tell(read.message);
		return;
	}
	tell(null);
	const groups = new Map();
	let all = { count: 0, sum: 0 };
	for (const row of read.value) {
		const number = value != null ? Number(row.values[value.name]) || 0 : 0;
		all = { count: all.count + 1, sum: all.sum + number };
		for (const label of property != null ? labelsOf(row.values[property.name], property.type) : []) {
			const group = groups.get(label) ?? { count: 0, sum: 0 };
			groups.set(label, { count: group.count + 1, sum: group.sum + number });
		}
	}
	const of = (group) =>
		measure === 'sum' ? group.sum : measure === 'average' ? (group.count > 0 ? group.sum / group.count : 0) : group.count;
	const points = property != null ? ordered(groups, property).map(([label, group]) => ({ label: monthName(label), value: of(group) })) : [];
	const what = measure === 'count' ? 'Rows' : `${measure === 'sum' ? 'Sum' : 'Average'} of ${value.name}`;
	$('caption').textContent = settings.chart === 'number' ? what : `${what} by ${property.name}`;
	const plot = $('plot');
	if (settings.chart === 'number') {
		const number = document.createElement('div');
		number.className = 'chart-number';
		number.textContent = format(of(all));
		plot.replaceChildren(number);
	} else if (points.length === 0) {
		plot.replaceChildren(Object.assign(document.createElement('p'), { className: 'kioku-muted', textContent: 'No rows yet' }));
	} else {
		plot.replaceChildren(settings.chart === 'line' ? line(points) : settings.chart === 'donut' ? donut(points) : bars(points));
	}
	plot.firstElementChild?.setAttribute('aria-label', `${$('caption').textContent}: ${points.map((p) => `${p.label} ${format(p.value)}`).join(', ')}`);
	$('legend').replaceChildren(
		...(settings.chart === 'donut'
			? points.map((point, i) => {
					const item = document.createElement('li');
					const swatch = document.createElement('span');
					swatch.className = 'chart-swatch';
					swatch.style.background = color(i);
					item.append(swatch, `${point.label} ${format(point.value)}`);
					return item;
				})
			: [])
	);
}

await kioku.ready();
kioku.on('changed', () => void draw());
kioku.on('context', () => void draw());
await draw();
