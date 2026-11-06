import { createState } from 'feature-state';
import type { ShellCx } from '@/modules/shell';

/** The Catalog tab's search and open categories. They outlive the tab, so coming back finds it as it was left. */
export class CatalogCx {
	readonly $query = createState('');
	/** Null follows the default for the catalog's size. A set lists the sections the person changed. */
	readonly $toggled = createState<ReadonlySet<string>>(new Set());
	/** Counts up when the search field should take focus */
	readonly $focusRequest = createState(0);

	constructor(private readonly shell: ShellCx) {}

	focusSearch(): void {
		this.shell.showSidebarTab('catalog');
		this.$focusRequest.set(this.$focusRequest.value + 1);
	}

	/** Opens the given sections, on a clear search, and leaves the rest as they were */
	showSections(keys: string[], defaultsOpen: boolean): void {
		this.$query.set('');
		const next = new Set(this.$toggled.value);
		for (const key of keys) {
			if (defaultsOpen) {
				next.delete(key);
			} else {
				next.add(key);
			}
		}
		this.$toggled.set(next);
	}

	toggleSection(key: string): void {
		const next = new Set(this.$toggled.value);
		if (next.has(key)) {
			next.delete(key);
		} else {
			next.add(key);
		}
		this.$toggled.set(next);
	}
}
