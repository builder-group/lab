import type { TPaletteScope } from './palette-model';

/**
 * What the window shows as ⌘K opens, which decides what ⌘K suggests before typing and which chip it opens with:
 * Home, either scope of settings, Versions, a database, a page, or an empty tab
 */
export type TPaletteScreen =
	| { kind: 'home' }
	| { kind: 'settings' }
	| { kind: 'versions' }
	| { kind: 'database'; path: string; name: string }
	| { kind: 'page'; path: string }
	| { kind: 'empty' };

/** The chip ⌘K opens with on `screen`: one in Settings and Versions, none where it searches the pages */
export function scopeOf(screen: TPaletteScreen): TPaletteScope | null {
	return screen.kind === 'settings' || screen.kind === 'versions' ? screen.kind : null;
}
