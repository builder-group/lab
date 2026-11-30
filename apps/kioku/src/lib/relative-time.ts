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

/** A short age for a narrow place: "now", "5m", "2h", "3d", "17 Oct", and with the year before this one */
export function shortAge(ms: number, now = Date.now()): string {
	const minutes = Math.round((now - ms) / 60_000);
	if (minutes < 1) {
		return 'now';
	}
	if (minutes < 60) {
		return `${minutes}m`;
	}
	const hours = Math.round(minutes / 60);
	if (hours < 24) {
		return `${hours}h`;
	}
	const days = Math.round(hours / 24);
	if (days < 7) {
		return `${days}d`;
	}
	const date = new Date(ms);
	return date.toLocaleDateString('en-GB', {
		day: 'numeric',
		month: 'short',
		year: date.getFullYear() === new Date(now).getFullYear() ? undefined : 'numeric'
	});
}
