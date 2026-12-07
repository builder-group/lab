import { useFeatureState } from 'feature-react/state';
import { createState } from 'feature-state';
import React from 'react';
import { createPortal } from 'react-dom';
import { ErrorBoundary } from '@/components';
import { scrollParent } from '@/lib';
import type { TBlockHost } from '../spec/host';

/**
 * Where node views hand React parts to the editor's React tree. A node view mounts a component into one of its
 * DOM elements with the props it owns, such as a block's settings or its language, and updates them as the
 * node changes; `BlockPortalOutlet` renders every mounted part with the editor's context added.
 *
 * Parts mounted together, as a page's are when it opens, reach the outlet in one update. A lazy instance renders a
 * part only once its element comes within a screen of the visible part of the page, and keeps it rendered after,
 * so opening a long page renders the parts around where it shows. Until then the element keeps what the node view
 * put in it, such as a date's text, which the part replaces.
 */
export class BlockPortals {
	readonly $items = createState<TBlockPortal[]>([]);
	/** Whether parts wait to come near the visible part of the page; never where IntersectionObserver is missing */
	readonly isLazy: boolean;
	private nextId = 1;
	// Parts not in `$items` yet: those that come near on the next microtask, and lazy ones still far
	private readonly pending = new Map<number, TPendingPortal>();
	private readonly byElement = new Map<Element, number>();
	private isFlushQueued = false;
	private observer: IntersectionObserver | null = null;

	constructor(options: { isLazy?: boolean } = {}) {
		this.isLazy = options.isLazy === true && typeof IntersectionObserver !== 'undefined';
	}

	mount<GProps extends TPortalContext>(
		dom: HTMLElement,
		View: React.FC<GProps>,
		props: Omit<GProps, keyof TPortalContext>
	): TPortalHandle<Omit<GProps, keyof TPortalContext>> {
		const id = this.nextId++;
		const view = View as TPortalView<object>;
		this.pending.set(id, { id, dom, View: view, props, isNear: !this.isLazy, isObserved: false });
		this.flushSoon();
		return {
			update: (change) => {
				const waiting = this.pending.get(id);
				if (waiting != null) {
					waiting.props = { ...waiting.props, ...change };
					return;
				}
				this.$items.set((items) =>
					items.map((entry) =>
						entry.id === id ? { ...entry, props: { ...entry.props, ...change } } : entry
					)
				);
			},
			unmount: () => {
				if (this.pending.delete(id)) {
					this.observer?.unobserve(dom);
					this.byElement.delete(dom);
					return;
				}
				this.$items.set((items) => items.filter((entry) => entry.id !== id));
			}
		};
	}

	/** Stops watching where lazy parts are; parts already rendered stay */
	destroy(): void {
		this.observer?.disconnect();
		this.observer = null;
	}

	private flushSoon(): void {
		if (this.isFlushQueued) {
			return;
		}
		this.isFlushQueued = true;
		// By then a node view's element is in the page, which a lazy part's place needs
		queueMicrotask(() => {
			this.isFlushQueued = false;
			this.flush();
		});
	}

	private flush(): void {
		const near: TBlockPortal[] = [];
		let isDetached = false;
		for (const item of this.pending.values()) {
			if (item.isNear) {
				near.push({ id: item.id, dom: item.dom, View: item.View, props: item.props });
			} else if (!item.isObserved && !item.dom.isConnected) {
				isDetached = true;
			} else if (!item.isObserved) {
				item.isObserved = true;
				this.byElement.set(item.dom, item.id);
				this.observerFor(item.dom).observe(item.dom);
			}
		}
		// A part whose element isn't in the page yet is looked at again a frame later
		if (isDetached) {
			requestAnimationFrame(() => this.flush());
		}
		if (!near.length) {
			return;
		}
		for (const item of near) {
			this.pending.delete(item.id);
			if (this.isLazy) {
				item.dom.replaceChildren();
			}
		}
		this.$items.set((items) => [...items, ...near]);
	}

	/** One observer, for the scroll container of the first lazy part, so its margin is a screen of that */
	private observerFor(dom: HTMLElement): IntersectionObserver {
		this.observer ??= new IntersectionObserver((entries) => this.reveal(entries), {
			root: scrollParent(dom),
			rootMargin: '100% 0px'
		});
		return this.observer;
	}

	private reveal(entries: readonly IntersectionObserverEntry[]): void {
		for (const entry of entries) {
			const id = this.byElement.get(entry.target);
			const item = id != null ? this.pending.get(id) : null;
			if (!entry.isIntersecting || item == null) {
				continue;
			}
			item.isNear = true;
			this.byElement.delete(entry.target);
			this.observer?.unobserve(entry.target);
		}
		this.flush();
	}
}

interface TPendingPortal extends TBlockPortal {
	isNear: boolean;
	isObserved: boolean;
}

/** The nearest ancestor that scrolls vertically, `null` for the page itself */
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
	// A part may load lazily, such as a renderer it only needs once shown. One that fails says so in its place, and the
	// page and the window go on; new props from its node view try it again.
	return createPortal(
		<ErrorBoundary retryKey={item.props} fallback={partFailed}>
			<React.Suspense fallback={null}>
				<View {...item.props} {...context} />
			</React.Suspense>
		</ErrorBoundary>,
		item.dom
	);
});

function partFailed(message: string): React.ReactNode {
	return (
		<span role="alert" className="text-subtle text-sm">
			Couldn't show this block: {message}
		</span>
	);
}
