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

/** The chip ⌘K opens with on `screen`: one in Settings, a database and Versions, none on a page, Home or a new tab */
export function scopeOf(screen: TPaletteScreen): TPaletteScope | null {
	switch (screen.kind) {
		case 'settings':
		case 'versions':
			return { kind: screen.kind };
		case 'database':
			return { kind: 'database', path: screen.path, name: screen.name };
		default:
			return null;
	}
}
