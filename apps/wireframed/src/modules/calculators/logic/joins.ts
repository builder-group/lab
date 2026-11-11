export type JoinMode = 'none' | 'mc4' | 'combiner-box' | 'busbar';

/** Branch connectors and combiner boxes stop here; busbars take any number of strings. */
export const MAX_JOINED_STRINGS = 4;

export function joinAllowed(mode: string, strings: number): boolean {
	return strings <= 1 ? mode === 'none' : mode === 'busbar' || mode === 'none' || strings <= MAX_JOINED_STRINGS;
}

export function resolveJoin(strings: number, mode: JoinMode | undefined): JoinMode {
	if (strings <= 1) return 'none';
	if (mode && joinAllowed(mode, strings)) return mode;
	return strings > MAX_JOINED_STRINGS ? 'busbar' : 'mc4';
}

export function stringsAreFused(strings: number, chosen: boolean): boolean {
	return strings >= 3 || (strings === 2 && !!chosen);
}
