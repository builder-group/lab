// Helpers the timer block and the Today view share.

/** The number property focus minutes go into: the block's `property`, else one named like "Focus", else the first number */
export function minutesProperty(database, named) {
	const numbers = database.properties.filter((p) => p.type === 'number');
	if (named) return numbers.find((p) => p.name === named) ?? null;
	return numbers.find((p) => /focus/i.test(p.name)) ?? numbers[0] ?? null;
}

/** Minutes as a person reads them: "25 min", "1 h 5 min" */
export function formatMinutes(minutes) {
	const total = Math.round(Number(minutes) || 0);
	if (total < 60) return `${total} min`;
	const rest = total % 60;
	return rest === 0 ? `${total / 60} h` : `${Math.floor(total / 60)} h ${rest} min`;
}

/** Adds two minute counts without float noise, as 0.1 + 0.2 */
export function addMinutes(a, b) {
	return Math.round(((Number(a) || 0) + (Number(b) || 0)) * 100) / 100;
}

export function show(element, visible) {
	element.hidden = !visible;
}
