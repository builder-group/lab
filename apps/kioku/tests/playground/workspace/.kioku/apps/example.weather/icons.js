// Weather symbols as small line icons, drawn in the text's color so they follow the theme and look like Kioku's own
// (Lucide's shapes, ISC). An emoji's look and size differ by system and blur when scaled; these stay sharp.

const SUN =
	'<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>';
const CLOUD_SUN =
	'<path d="M12 2v2M4.93 4.93l1.41 1.41M20 12h2M19.07 4.93l-1.41 1.41M15.947 12.65a4 4 0 0 0-5.925-4.128"/><path d="M13 22H7a5 5 0 1 1 4.9-6H13a3 3 0 0 1 0 6Z"/>';
const CLOUD = '<path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/>';
const OVERCAST = '<path d="M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242"/>';
const FOG = `${OVERCAST}<path d="M16 17H7M17 21H9"/>`;
const DRIZZLE = `${OVERCAST}<path d="M8 19v1M8 14v1M16 19v1M16 14v1M12 21v1M12 16v1"/>`;
const RAIN = `${OVERCAST}<path d="M16 14v6M8 14v6M12 16v6"/>`;
const SNOW = `${OVERCAST}<path d="M8 15h.01M8 19h.01M12 17h.01M12 21h.01M16 15h.01M16 19h.01"/>`;
const STORM = '<path d="M6 16.326A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 .5 8.973"/><path d="m13 12-3 5h4l-3 5"/>';

/** The icon and its name for a WMO weather code, as Open-Meteo gives it */
function weather(code) {
	if (code === 0) return [SUN, 'Clear'];
	if (code <= 2) return [CLOUD_SUN, 'Partly cloudy'];
	if (code === 3) return [CLOUD, 'Cloudy'];
	if (code <= 48) return [FOG, 'Fog'];
	if (code <= 57) return [DRIZZLE, 'Drizzle'];
	if (code <= 67) return [RAIN, 'Rain'];
	if (code <= 77) return [SNOW, 'Snow'];
	if (code <= 82) return [RAIN, 'Showers'];
	if (code <= 86) return [SNOW, 'Snow showers'];
	return [STORM, 'Thunderstorm'];
}

/** An icon for the weather code, `size` pixels wide, named for screen readers */
export function weatherIcon(code, size) {
	const [shapes, name] = weather(code);
	const svg = new DOMParser().parseFromString(
		`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" role="img">${shapes}</svg>`,
		'image/svg+xml'
	).documentElement;
	svg.setAttribute('aria-label', name);
	return svg;
}
