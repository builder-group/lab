import { useFeatureState } from 'feature-react/state';
import { createState } from 'feature-state';
import React from 'react';
import { createPortal } from 'react-dom';
import type { TBlockHost } from '../types';

/**
 * Where node views hand React parts to the editor's React tree. A node view mounts a component into one of its
 * DOM elements with the props it owns, such as a block's settings or its language, and updates them as the
 * node changes; `BlockPortalOutlet` renders every mounted part with the editor's context added.
 */
export class BlockPortals {
	readonly $items = createState<TBlockPortal[]>([]);
	private nextId = 1;

	mount<GProps extends TPortalContext>(
		dom: HTMLElement,
		View: React.FC<GProps>,
		props: Omit<GProps, keyof TPortalContext>
	): TPortalHandle<Omit<GProps, keyof TPortalContext>> {
		const id = this.nextId++;
		const item: TBlockPortal = { id, dom, View: View as TPortalView<object>, props };
		this.$items.set((items) => [...items, item]);
		return {
			update: (change) => {
				this.$items.set((items) =>
					items.map((entry) =>
						entry.id === id ? { ...entry, props: { ...entry.props, ...change } } : entry
					)
				);
			},
			unmount: () => {
				this.$items.set((items) => items.filter((entry) => entry.id !== id));
			}
		};
	}
}

/** What every part rendered through a portal gets from the editor, besides its own props */
export interface TPortalContext {
	host: TBlockHost;
	/** The page showing the block */
	pagePath: string;
	readOnly: boolean;
}

export type TPortalView<GProps> = React.FC<GProps & TPortalContext>;

export interface TPortalHandle<GProps> {
	update: (change: Partial<GProps>) => void;
	unmount: () => void;
}

interface TBlockPortal {
	id: number;
	dom: HTMLElement;
	View: TPortalView<object>;
	props: object;
}

/** Renders every part node views mounted, each into its own DOM element */
export const BlockPortalOutlet: React.FC<TBlockPortalOutletProps> = (props) => {
	const { portals, ...context } = props;
	const items = useFeatureState(portals.$items);
	return items.map((item) => <PortalItem key={item.id} item={item} {...context} />);
};

interface TBlockPortalOutletProps extends TPortalContext {
	portals: BlockPortals;
}

// Memoized, so updating one part leaves the others alone
const PortalItem = React.memo<{ item: TBlockPortal } & TPortalContext>((props) => {
	const { item, ...context } = props;
	const { View } = item;
	// A part may load lazily, such as a renderer it only needs once shown
	return createPortal(
		<React.Suspense fallback={null}>
			<View {...item.props} {...context} />
		</React.Suspense>,
		item.dom
	);
});
