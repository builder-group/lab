/*
 * Made-up content that is the same on every run, for what generates workspaces: the playground's and the benchmark's
 */

export type TRandom = () => number;

/** Mulberry32: a small seeded generator, so every run gives the same numbers */
export function randomFrom(seed: number): TRandom {
	let state = seed >>> 0;
	return () => {
		state = (state + 0x6d2b79f5) >>> 0;
		let t = state;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

export function pick<T>(random: TRandom, list: readonly T[]): T {
	return list[Math.floor(random() * list.length)] as T;
}

/** A day in `year`, `YYYY-MM-DD` */
export function day(random: TRandom, year: number): string {
	const month = 1 + Math.floor(random() * 12);
	const date = 1 + Math.floor(random() * 28);
	return `${String(year)}-${pad(month, 2)}-${pad(date, 2)}`;
}

export function pad(n: number, width = 4): string {
	return String(n).padStart(width, '0');
}

export function capitalize(text: string): string {
	return text.charAt(0).toUpperCase() + text.slice(1);
}
