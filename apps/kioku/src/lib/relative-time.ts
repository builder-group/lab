/**
 * A moment in full, such as "30 Nov 2026 at 12:54", the one way the app writes a date with its time: in tooltips,
 * menus and the page panel
 */
export function fullTime(ms: number): string {
	return new Date(ms).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
}

/** A day in full, such as "30 Nov 2026", the date of `fullTime` */
export function fullDay(ms: number): string {
	return new Date(ms).toLocaleDateString('en-GB', { dateStyle: 'medium' });
}

/** Short relative time such as "just now", "5 min ago" or "12 Nov" */
export function relativeTime(ms: number, now = Date.now()): string {
	const seconds = Math.round((now - ms) / 1000);
	if (seconds < 45) {
		return 'just now';
	}
	const minutes = Math.round(seconds / 60);
	if (minutes < 60) {
		return `${minutes} min ago`;
	}
	const hours = Math.round(minutes / 60);
	if (hours < 24) {
		return `${hours} h ago`;
	}
	const date = new Date(ms);
	const sameYear = date.getFullYear() === new Date(now).getFullYear();
	return date.toLocaleDateString('en-GB', {
		day: 'numeric',
		month: 'short',
		year: sameYear ? undefined : 'numeric'
	});
}
