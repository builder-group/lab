import { createState } from 'feature-state';

/** A block's node view that the editor's React tree renders the block's `view` into */
export interface TBlockPortal {
	id: number;
	/** The block spec's id, to find its view */
	blockId: string;
	dom: HTMLElement;
	source: string;
	isSelected: boolean;
	setSource: (source: string) => void;
	remove: () => void;
}

/** Blocks with a React view currently in the editor, which the editor renders into their node's DOM */
export class BlockPortals {
	readonly $items = createState<TBlockPortal[]>([]);
	private nextId = 1;

	add(portal: Omit<TBlockPortal, 'id'>): number {
		const id = this.nextId++;
		this.$items.set((items) => [...items, { ...portal, id }]);
		return id;
	}

	update(id: number, change: Partial<TBlockPortal>): void {
		this.$items.set((items) =>
			items.map((item) => (item.id === id ? { ...item, ...change } : item))
		);
	}

	remove(id: number): void {
		this.$items.set((items) => items.filter((item) => item.id !== id));
	}
}
