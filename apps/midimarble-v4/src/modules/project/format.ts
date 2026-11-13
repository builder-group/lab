/** Formats seconds as `m:ss.cc`, like the Logic time display */
export function formatTime(seconds: number): string {
	const safe = Math.max(0, seconds);
	const minutes = Math.floor(safe / 60);
	const rest = safe - minutes * 60;
	return `${minutes}:${rest.toFixed(2).padStart(5, '0')}`;
}

/** A clock time or duration in whole seconds, as progress and a note's place in the song read: `0:42`, `12:05`, `1:02:09` */
export function formatClock(seconds: number): string {
	const total = Math.max(0, Math.round(seconds));
	const hours = Math.floor(total / 3600);
	const minutes = Math.floor((total % 3600) / 60);
	const secs = String(total % 60).padStart(2, '0');
	return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${secs}` : `${minutes}:${secs}`;
}

/** Rounds a length or time the document stores to 0.1 mm or 0.1 ms, so saved files stay short */
export function roundStored(value: number): number {
	return Math.round(value * 10000) / 10000;
}

/** A time that may lie before 0, as a song's start can */
export function formatSignedTime(seconds: number): string {
	return seconds < 0 ? `−${formatTime(-seconds)}` : formatTime(seconds);
}

const noteNames = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];

export function noteName(pitch: number): string {
	return `${noteNames[pitch % 12] ?? 'C'}${Math.floor(pitch / 12) - 1}`;
}

/** Parses names like `C5`, `F#4`, `Bb3` or a MIDI number; empty clears the pitch, invalid returns undefined */
export function parseNoteName(value: string): number | null | undefined {
	const text = value.trim();
	if (!text.length) return null;
	if (/^\d+$/.test(text)) {
		const number = Number(text);
		return number >= 0 && number <= 127 ? number : undefined;
	}
	const match = /^([A-Ga-g])([#♯b♭]?)(-?\d)$/.exec(text);
	if (match == null) return undefined;
	const base = noteNames.indexOf((match[1] ?? '').toUpperCase());
	const accidental = match[2] === '#' || match[2] === '♯' ? 1 : match[2] === 'b' || match[2] === '♭' ? -1 : 0;
	const pitch = base + accidental + (Number(match[3]) + 1) * 12;
	return pitch < 0 || pitch > 127 ? undefined : pitch;
}

/** Moves a pitch by `semitones`, kept inside the MIDI range */
export function stepPitch(pitch: number, semitones: number): number {
	return Math.min(127, Math.max(0, pitch + semitones));
}

/** A typed color as `#rrggbb`, with or without its `#`, also in the short `#rgb`; null when it isn't one */
export function parseHexColor(value: string): string | null {
	const digits = value.trim().replace(/^#/, '').toLowerCase();
	if (/^[0-9a-f]{6}$/.test(digits)) return `#${digits}`;
	if (/^[0-9a-f]{3}$/.test(digits)) return `#${digits.replace(/./g, '$&$&')}`;
	return null;
}
