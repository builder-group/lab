// The weather of the block's place from Open-Meteo, through kioku.fetch: the page itself can reach no site, and Kioku
// lets it reach only the origin app.yaml declares. The block's settings name the place, which the person sets in its
// Settings and Kioku keeps in its data:
//   place: Berlin
//   latitude: 52.52
//   longitude: 13.41
// Latitude and longitude are required, so Kioku shows "Set up" until both are set and this page always has them.

import { weatherIcon } from './icons.js';

const API = 'https://api.open-meteo.com/v1/forecast';

const $ = (id) => document.getElementById(id);

function tell(message) {
	$('problem').hidden = message == null;
	$('problem-text').textContent = message ?? '';
}

async function load() {
	const read = await kioku.block.data();
	const data = read.ok ? read.value : {};
	const latitude = Number(data.latitude);
	const longitude = Number(data.longitude);
	$('place').textContent = data.place ?? '';
	if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
		tell("Set the latitude and longitude in the block's Settings.");
		return;
	}
	const url =
		`${API}?latitude=${latitude}&longitude=${longitude}&timezone=auto&forecast_days=6` +
		'&current=temperature_2m,weather_code&daily=temperature_2m_max,temperature_2m_min,weather_code';
	const answer = await kioku.fetch(url);
	if (!answer.ok) {
		tell(answer.code === 'network' ? "Couldn't reach Open-Meteo. Are you offline?" : answer.message);
		return;
	}
	if (answer.value.status !== 200) {
		tell(`Open-Meteo answered ${answer.value.status}.`);
		return;
	}
	tell(null);
	const forecast = answer.value.json();
	$('icon').replaceChildren(weatherIcon(forecast.current.weather_code, 32));
	$('temperature').textContent = `${Math.round(forecast.current.temperature_2m)}°`;
	const daily = forecast.daily;
	$('days').replaceChildren(
		...daily.time.slice(1).map((day, i) => {
			const item = document.createElement('li');
			const name = new Date(`${day}T12:00`).toLocaleDateString(undefined, { weekday: 'short' });
			item.innerHTML = '<span></span><span></span><span></span>';
			item.children[0].textContent = name;
			item.children[1].replaceChildren(weatherIcon(daily.weather_code[i + 1], 18));
			item.children[2].textContent = `${Math.round(daily.temperature_2m_max[i + 1])}° ${Math.round(daily.temperature_2m_min[i + 1])}°`;
			return item;
		})
	);
}

$('retry').addEventListener('click', () => void load());
await kioku.ready();
kioku.on('changed', (what) => what.data && void load());
await load();
