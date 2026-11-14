import type { TVec2 } from './schema';

/** `value` kept within `low` and `high` */
export function clamp(value: number, low: number, high: number): number {
	return Math.min(high, Math.max(low, value));
}

/** The straight distance between two points */
export function distance(a: TVec2, b: TVec2): number {
	return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Whether `value` is a plain object, such as parsed JSON's, rather than an array or null */
export function isRecord(value: unknown): value is Record<string, unknown> {
	return value != null && typeof value === 'object' && !Array.isArray(value);
}
