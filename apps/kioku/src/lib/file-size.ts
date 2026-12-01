/**
 * A file's size as Finder writes it, in decimal units: "512 bytes", "18 KB", "4.2 MB", "1.3 GB". One decimal below
 * ten of a unit, none above.
 */
export function fileSize(bytes: number): string {
	if (bytes < 1000) {
		return bytes === 1 ? '1 byte' : `${String(Math.max(0, Math.round(bytes)))} bytes`;
	}
	const units = ['KB', 'MB', 'GB', 'TB'];
	let value = bytes / 1000;
	let unit = 0;
	while (value >= 999.5 && unit < units.length - 1) {
		value /= 1000;
		unit += 1;
	}
	const shown = value < 9.95 ? value.toFixed(1).replace(/\.0$/, '') : String(Math.round(value));
	return `${shown} ${units[unit] ?? 'TB'}`;
}
