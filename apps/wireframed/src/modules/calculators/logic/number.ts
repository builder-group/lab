/** Reads a typed value as a number: "12V" is 12, and junk is the fallback. */
export function toNumber(value: unknown, fallback = 0): number {
	const parsed = typeof value === 'number' ? value : Number.parseFloat(String(value));
	return Number.isFinite(parsed) ? parsed : fallback;
}

export function positiveOr(value: unknown, fallback: number): number {
	const parsed = toNumber(value, Number.NaN);
	return parsed > 0 ? parsed : fallback;
}

export function atLeastZero(value: unknown, fallback = 0): number {
	return Math.max(toNumber(value, fallback), 0);
}
