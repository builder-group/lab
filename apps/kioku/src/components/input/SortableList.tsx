import { mergeProps } from '@base-ui/react/merge-props';
import { useRender } from '@base-ui/react/use-render';
import React from 'react';
import { GripVerticalIcon } from '../display/icons';
import { useComposedRef } from '../internal';
import { cn } from '../lib';
import { useLibrary, type TSortableLabels } from '../provider/LibraryProvider';

/**
 * A short list a person drags into order, as Notion's options, sorts and view tabs: the dragged item lifts and follows
 * the pointer along the list's axis, the others slide aside to show the order it would make, and on release it settles
 * into its place, after which `onMove` writes the order. Escape puts everything back. A list where one aims at a spot
 * between or inside things, rows, blocks, cards and the sidebar, keeps the drop line instead, `DROP_LINE`.
 *
 * Items are `SortableItem`s, dragged by a `SortableHandle` in them or, with `isHandle`, by the item itself once the
 * pointer has moved a few pixels, so a click still clicks it. From the keys, a handle picks its item up with Space,
 * the arrow keys move it, Space drops it and Escape puts it back; an item that is its own handle moves a place with ⌥
 * and an arrow. Each step is announced to screen readers. Under Reduce Motion nothing slides: the order changes
 * at once. Items move by transforms alone, so nothing around the list shifts, inside a popover or a scrolled list,
 * and an item stays where it was let go until `items` shows the new order, or for a moment if it never does.
 */
export const SortableList = <GId extends string>(
	props: TSortableListProps<GId>
): React.ReactElement => {
	const {
		items,
		axis = 'y',
		onMove,
		canMove,
		nameOf,
		isDisabled = false,
		render,
		ref,
		className,
		children,
		...rest
	} = props;
	const { labels } = useLibrary();
	const [message, setMessage] = React.useState('');
	const instructionsId = React.useId();
	const [sorter] = React.useState(() => new Sorter());
	const name = React.useCallback(
		(id: string): string => (nameOf as ((id: string) => string) | undefined)?.(id) ?? id,
		[nameOf]
	);
	// The sorter reads the latest props as a drag goes on, set before anything can start one
	React.useLayoutEffect(() => {
		sorter.update({
			items,
			axis,
			onMove: onMove as (from: number, to: number) => void,
			canMove: canMove as ((from: number, to: number) => boolean) | undefined,
			nameOf: name,
			isDisabled,
			labels: labels.sortable,
			announce: setMessage
		});
	}, [sorter, items, axis, onMove, canMove, name, isDisabled, labels.sortable]);
	const key = items.join(SEPARATOR);
	React.useLayoutEffect(() => sorter.itemsChanged(key), [sorter, key]);
	React.useEffect(() => () => sorter.unmount(), [sorter]);
	const listRef = useComposedRef(ref, sorter.listRef);
	const context = React.useMemo(
		() => ({
			sorter,
			instructionsId,
			isDisabled,
			handleLabel: (id: string) => labels.sortable.handle(name(id))
		}),
		[sorter, instructionsId, isDisabled, labels.sortable, name]
	);
	const element = useRender({
		defaultTagName: 'div',
		render,
		ref: listRef,
		props: mergeProps<'div'>(
			{
				'data-slot': 'sortable-list',
				'data-axis': axis,
				className,
				children
			} as React.ComponentProps<'div'>,
			rest
		)
	});
	return (
		<SortableContext value={context}>
			{element}
			<span id={`${instructionsId}-handle`} hidden>
				{labels.sortable.instructions}
			</span>
			<span id={`${instructionsId}-item`} hidden>
				{labels.sortable.itemInstructions}
			</span>
			<span role="status" aria-live="assertive" className="sr-only">
				{message}
			</span>
		</SortableContext>
	);
};

export type TSortableListProps<GId extends string> = Omit<
	useRender.ComponentProps<'div'>,
	'onMove'
> & {
	/** The items' ids in the order they show; an item that isn't among them, such as a group's label, never moves */
	items: readonly GId[];
	/** `y` for a column, such as options, `x` for a row, such as tabs */
	axis?: TSortableAxis;
	/** The item at `from` was let go at `to`, both places in `items` */
	onMove: (from: number, to: number) => void;
	/** Whether the item at `from` may land at `to`, such as only among a status's own group; every place by default */
	canMove?: (from: number, to: number) => boolean;
	/** An item's name as screen readers announce its moves, its id unless given */
	nameOf?: (id: GId) => string;
	isDisabled?: boolean;
};

export const SORTABLE_AXES = ['y', 'x'] as const;
export type TSortableAxis = (typeof SORTABLE_AXES)[number];

/**
 * One item of a `SortableList`, its `render` element or a `div`. With `isHandle` the whole item drags, as a view's tab
 * does; otherwise a `SortableHandle` inside it does.
 */
export const SortableItem: React.FC<TSortableItemProps> = (props) => {
	const { id, isHandle = false, render, ref, className, ...rest } = props;
	const { sorter, instructionsId } = useSortableContext();
	const register = React.useCallback(
		(element: HTMLElement | null) => {
			sorter.register(id, element);
			return () => sorter.register(id, null);
		},
		[sorter, id]
	);
	const itemRef = useComposedRef(ref, register);
	const element = useRender({
		defaultTagName: 'div',
		render,
		ref: itemRef,
		props: mergeProps<'div'>(
			{
				'data-slot': 'sortable-item',
				'data-sortable-item': '',
				'className': cn('sortable-item', className),
				...(isHandle
					? {
							'aria-describedby': `${instructionsId}-item`,
							'onPointerDown': (event: React.PointerEvent<HTMLElement>) =>
								sorter.press(id, event, { keepsFocus: false }),
							'onKeyDown': (event: React.KeyboardEvent<HTMLElement>) => sorter.step(id, event)
						}
					: {})
			} as React.ComponentProps<'div'>,
			rest
		)
	});
	return <ItemContext value={id}>{element}</ItemContext>;
};

export type TSortableItemProps = Omit<useRender.ComponentProps<'div'>, 'ref'> & {
	/** The rendered element, whichever it is, such as a tab's button */
	ref?: React.Ref<HTMLElement>;
	id: string;
	/** The item drags itself, after a few pixels of movement, rather than by a `SortableHandle` in it */
	isHandle?: boolean;
};

/**
 * The ⋮⋮ that drags its `SortableItem`, shown at all times as Notion's option list shows it, named "Move" and the
 * item's name. Space picks the item up from the keys. A press on it leaves focus where it was, so a picker's search
 * keeps the keys.
 */
export const SortableHandle: React.FC<TSortableHandleProps> = (props) => {
	const { className, ...rest } = props;
	const { sorter, instructionsId, isDisabled, handleLabel } = useSortableContext();
	const id = React.use(ItemContext);
	if (id == null) {
		throw new Error('A SortableHandle sits in a SortableItem');
	}
	return (
		<button
			type="button"
			data-slot="sortable-handle"
			aria-label={handleLabel(id)}
			aria-describedby={`${instructionsId}-handle`}
			disabled={isDisabled}
			onPointerDown={(event) => {
				event.stopPropagation();
				sorter.press(id, event, { keepsFocus: true });
			}}
			onKeyDown={(event) => sorter.pickUp(id, event)}
			// Never the item's own click, which picks or edits it
			onClick={(event) => event.stopPropagation()}
			className={cn(
				'text-faint focus-visible:outline-ring-inset flex shrink-0 cursor-grab touch-none items-center rounded-(--radius-handle) outline-none active:cursor-grabbing disabled:cursor-default',
				className
			)}
			{...rest}
		>
			<GripVerticalIcon className="size-icon-sm" />
		</button>
	);
};

export type TSortableHandleProps = Omit<React.ComponentProps<'button'>, 'children'>;

/** `list` with the item at `from` moved to `to`, as a `SortableList`'s `onMove` asks */
export function moved<GItem>(list: readonly GItem[], from: number, to: number): GItem[] {
	const next = [...list];
	const [item] = next.splice(from, 1);
	if (item !== undefined) {
		next.splice(to, 0, item);
	}
	return next;
}

// MARK: - The sorter

/**
 * What a `SortableList` does, outside React's renders: the items' elements by id, and one drag at a time, by the
 * pointer or the keys. It moves the items by their inline transforms and marks them for `sortable-item` in tokens.css,
 * so a pointer's move redraws no component.
 */
class Sorter {
	private props: TSorterProps = {
		items: [],
		axis: 'y',
		onMove: () => undefined,
		canMove: undefined,
		nameOf: (id) => id,
		isDisabled: true,
		labels: null,
		announce: () => undefined
	};
	private list: HTMLElement | null = null;
	private readonly elements = new Map<string, HTMLElement>();
	private session: TSession | null = null;
	/** `idle`, or a drag `active`, `settling` into its place or back, or let go and `held` until `items` follows */
	private phase: 'idle' | 'active' | 'settling' | 'held' = 'idle';
	private heldKey = '';
	private timer = 0;
	private scrollFrame = 0;
	private stopListening: (() => void) | null = null;
	/** Stops following a press, from the press until its release */
	private stopPress: (() => void) | null = null;
	/** What had focus when ⌥ and an arrow moved an item, given back once `items` follows */
	private refocus: HTMLElement | null = null;

	update(props: TSorterProps): void {
		this.props = props;
	}

	readonly listRef = (element: HTMLElement | null): void => {
		this.list = element;
	};

	register(id: string, element: HTMLElement | null): void {
		if (element == null) {
			this.elements.delete(id);
		} else {
			this.elements.set(id, element);
		}
	}

	/** A press on an item's handle, or on an item that is its own, which becomes a drag once the pointer moves */
	press(
		id: string,
		event: React.PointerEvent<HTMLElement>,
		options: { keepsFocus: boolean }
	): void {
		if (event.button !== 0 || this.props.isDisabled) {
			return;
		}
		// An item still sliding back after Escape takes its place at once, so a press right after it lifts an item
		if (this.phase === 'settling' && this.session?.isDropped !== true) {
			this.finish();
		}
		if (this.phase !== 'idle') {
			return;
		}
		const from = this.props.items.indexOf(id);
		if (from < 0) {
			return;
		}
		if (options.keepsFocus) {
			event.preventDefault();
		}
		const start = { x: event.clientX, y: event.clientY };
		let isStarted = false;
		const preventSelection = (e: Event): void => e.preventDefault();
		const move = (e: PointerEvent): void => {
			if (!isStarted) {
				if (Math.hypot(e.clientX - start.x, e.clientY - start.y) < DRAG_DISTANCE) {
					return;
				}
				if (!this.begin(from, 'pointer', this.along(start))) {
					stop();
					return;
				}
				isStarted = true;
				window.getSelection()?.removeAllRanges();
			}
			e.preventDefault();
			this.follow(this.along({ x: e.clientX, y: e.clientY }));
		};
		const up = (): void => {
			stop();
			if (isStarted) {
				swallowClick();
				this.drop();
			}
		};
		const cancel = (): void => {
			stop();
			if (isStarted) {
				this.cancel();
			}
		};
		const scroll = (): void => {
			if (isStarted && this.session != null) {
				this.follow(this.session.pointer);
			}
		};
		const stop = (): void => {
			window.removeEventListener('pointermove', move);
			window.removeEventListener('pointerup', up);
			window.removeEventListener('pointercancel', cancel);
			window.removeEventListener('scroll', scroll, true);
			document.removeEventListener('selectstart', preventSelection);
			cancelAnimationFrame(this.scrollFrame);
			this.stopPress = null;
		};
		this.stopPress = stop;
		window.addEventListener('pointermove', move);
		window.addEventListener('pointerup', up);
		window.addEventListener('pointercancel', cancel);
		window.addEventListener('scroll', scroll, true);
		document.addEventListener('selectstart', preventSelection);
	}

	/** Space or Enter on a handle picks its item up for the arrow keys */
	pickUp(id: string, event: React.KeyboardEvent<HTMLElement>): void {
		if ((event.key !== ' ' && event.key !== 'Enter') || this.props.isDisabled) {
			return;
		}
		event.preventDefault();
		event.stopPropagation();
		const from = this.props.items.indexOf(id);
		if (this.phase !== 'idle' || from < 0 || !this.begin(from, 'keys', 0)) {
			return;
		}
		this.announce('pickedUp', from);
	}

	/** ⌥ and an arrow along the axis on an item that is its own handle moves it a place at once */
	step(id: string, event: React.KeyboardEvent<HTMLElement>): void {
		const by = this.direction(event.key);
		if (!event.altKey || by === 0 || this.props.isDisabled || this.phase !== 'idle') {
			return;
		}
		event.preventDefault();
		const from = this.props.items.indexOf(id);
		const to = from + by;
		if (from < 0 || to < 0 || to >= this.props.items.length || !this.allows(from, to)) {
			return;
		}
		const focused = document.activeElement;
		this.refocus = focused instanceof HTMLElement ? focused : null;
		this.props.onMove(from, to);
		this.announce('moved', from, to);
	}

	/** `items` changed: a drop that waited for it ends, and a drag the change pulled the items from under ends at once */
	itemsChanged(key: string): void {
		// An item a key moved keeps focus where its element was taken out and put back
		const refocus = this.refocus;
		this.refocus = null;
		if (refocus != null && refocus.isConnected && document.activeElement !== refocus) {
			refocus.focus({ preventScroll: true });
		}
		if (this.phase === 'held' && key !== this.heldKey) {
			this.finish();
		} else if (this.phase === 'active' || this.phase === 'settling') {
			const session = this.session;
			if (session != null && key !== session.key) {
				this.finish();
			}
		}
	}

	/** The list goes, such as with the popover it sits in, also mid-drag: a drop still settling is written first */
	unmount(): void {
		this.stopPress?.();
		if (this.phase === 'settling' && this.session?.isDropped === true) {
			this.commit();
		}
		this.finish();
	}

	/** Puts every item back in its place, unmarked, with nothing to animate */
	finish(): void {
		window.clearTimeout(this.timer);
		cancelAnimationFrame(this.scrollFrame);
		this.stopListening?.();
		this.stopListening = null;
		const focused = this.session?.focused ?? null;
		for (const element of this.elements.values()) {
			for (const name of MARKS) {
				element.removeAttribute(name);
			}
			element.style.removeProperty('transform');
		}
		this.list?.removeAttribute('data-sorting');
		document.body.style.removeProperty('-webkit-user-select');
		document.body.style.removeProperty('user-select');
		this.session = null;
		this.phase = 'idle';
		// The handle moved with its item, which a reorder of the elements can take focus from
		if (focused != null && focused.isConnected && document.activeElement !== focused) {
			focused.focus({ preventScroll: true });
		}
	}

	// MARK: - A drag

	private begin(from: number, mode: TSession['mode'], pointer: number): boolean {
		const list = this.list;
		const { items } = this.props;
		if (list == null) {
			return false;
		}
		const origin = this.origin();
		const starts: number[] = [];
		const ends: number[] = [];
		for (const id of items) {
			const element = this.elements.get(id);
			if (element == null) {
				return false;
			}
			const box = element.getBoundingClientRect();
			const [start, size] = this.props.axis === 'y' ? [box.top, box.height] : [box.left, box.width];
			starts.push(start - origin);
			ends.push(start - origin + size);
		}
		let [lo, hi] = [from, from];
		while (lo > 0 && this.allows(from, lo - 1)) {
			lo -= 1;
		}
		while (hi < items.length - 1 && this.allows(from, hi + 1)) {
			hi += 1;
		}
		const focused = document.activeElement;
		this.session = {
			mode,
			key: items.join(SEPARATOR),
			from,
			to: from,
			starts,
			ends,
			lo,
			hi,
			grab: pointer - origin,
			pointer,
			focused: focused instanceof HTMLElement && list.contains(focused) ? focused : null
		};
		this.phase = 'active';
		list.setAttribute('data-sorting', '');
		items.forEach((id, i) => {
			const element = this.elements.get(id);
			element?.setAttribute('data-sorting', '');
			if (i === from) {
				element?.setAttribute('data-lifted', '');
				if (mode === 'keys') {
					element?.setAttribute('data-keyed', '');
				}
			}
		});
		if (mode === 'pointer') {
			document.body.style.setProperty('-webkit-user-select', 'none');
			document.body.style.setProperty('user-select', 'none');
		}
		const key = (event: KeyboardEvent): void => this.key(event);
		const press = (): void => {
			if (this.session?.mode === 'keys') {
				this.finish();
			}
		};
		window.addEventListener('keydown', key, true);
		window.addEventListener('pointerdown', press, true);
		this.stopListening = () => {
			window.removeEventListener('keydown', key, true);
			window.removeEventListener('pointerdown', press, true);
		};
		return true;
	}

	/** The pointer is at `pointer` along the axis: the dragged item follows it, and the others make room */
	private follow(pointer: number): void {
		const session = this.session;
		if (session == null || this.phase !== 'active') {
			return;
		}
		session.pointer = pointer;
		const { from, starts, ends, lo, hi } = session;
		const at = pointer - this.origin();
		const offset = Math.min(
			Math.max(at - session.grab, (starts[lo] ?? 0) - (starts[from] ?? 0)),
			(ends[hi] ?? 0) - (ends[from] ?? 0)
		);
		// It takes a place once its leading edge passes the middle of the item there, whatever their sizes
		const start = (starts[from] ?? 0) + offset;
		const end = (ends[from] ?? 0) + offset;
		const middleOf = (i: number): number => ((starts[i] ?? 0) + (ends[i] ?? 0)) / 2;
		let to = from;
		for (let i = from + 1; i <= hi && end > middleOf(i); i++) {
			to = i;
		}
		for (let i = from - 1; i >= lo && start < middleOf(i); i--) {
			to = i;
		}
		if (to !== session.to) {
			session.to = to;
			this.makeRoom();
		}
		this.translate(from, offset);
		this.scrollNearEdge(pointer);
	}

	/** The others stand aside for the dragged item at its place `to` */
	private makeRoom(): void {
		const session = this.session;
		if (session == null) {
			return;
		}
		const { from, to, starts, ends } = session;
		this.props.items.forEach((_id, i) => {
			if (i === from) {
				return;
			}
			const isAfter = from < i && i <= to;
			const isBefore = to <= i && i < from;
			this.translate(
				i,
				isAfter
					? (starts[from] ?? 0) - (starts[from + 1] ?? 0)
					: isBefore
						? (ends[from] ?? 0) - (ends[from - 1] ?? 0)
						: 0
			);
		});
	}

	/** How far the dragged item moves to sit at its place `to` */
	private slot(): number {
		const session = this.session;
		if (session == null) {
			return 0;
		}
		const { from, to, starts, ends } = session;
		if (to > from) {
			return (ends[to] ?? 0) - (ends[from] ?? 0);
		}
		return (starts[to] ?? 0) - (starts[from] ?? 0);
	}

	/** Let go: the item settles into its place, then the order is written */
	private drop(): void {
		const session = this.session;
		if (session == null || this.phase !== 'active') {
			return;
		}
		this.phase = 'settling';
		session.isDropped = true;
		this.elements.get(this.props.items[session.from] ?? '')?.setAttribute('data-settling', '');
		this.translate(session.from, this.slot());
		this.timer = window.setTimeout(() => this.commit(), this.duration());
	}

	/** The order is written, and the items keep their places until `items` shows it */
	private commit(): void {
		const session = this.session;
		if (session == null) {
			return;
		}
		const { from, to } = session;
		if (from === to) {
			this.finish();
			return;
		}
		this.phase = 'held';
		this.heldKey = session.key;
		this.stopListening?.();
		this.stopListening = null;
		window.clearTimeout(this.timer);
		this.timer = window.setTimeout(() => this.finish(), HOLD_MS);
		this.props.onMove(from, to);
	}

	/** Escape, or the system took the pointer: everything slides back */
	private cancel(): void {
		const session = this.session;
		if (session == null || this.phase !== 'active') {
			return;
		}
		this.phase = 'settling';
		this.elements.get(this.props.items[session.from] ?? '')?.setAttribute('data-settling', '');
		session.to = session.from;
		this.props.items.forEach((_id, i) => this.translate(i, 0));
		this.timer = window.setTimeout(() => this.finish(), this.duration());
	}

	private key(event: KeyboardEvent): void {
		const session = this.session;
		if (session == null || this.phase !== 'active') {
			return;
		}
		if (event.key === 'Escape') {
			event.preventDefault();
			// The drag's alone, rather than also closing the popover it sits in
			event.stopPropagation();
			if (session.mode === 'keys') {
				this.announce('canceled', session.from);
			}
			this.cancel();
			return;
		}
		if (session.mode !== 'keys') {
			return;
		}
		if (event.key === 'Tab') {
			this.announce('canceled', session.from);
			this.finish();
			return;
		}
		if (event.key === ' ' || event.key === 'Enter') {
			event.preventDefault();
			event.stopPropagation();
			this.announce('dropped', session.from, session.to);
			this.commit();
			return;
		}
		const by = this.direction(event.key);
		if (by === 0 && !event.key.startsWith('Arrow')) {
			return;
		}
		event.preventDefault();
		event.stopPropagation();
		const to = Math.min(Math.max(session.to + by, session.lo), session.hi);
		if (by === 0 || to === session.to) {
			return;
		}
		session.to = to;
		this.makeRoom();
		this.translate(session.from, this.slot());
		this.announce('moved', session.from, to);
	}

	// MARK: - Helpers

	/** Scrolls the list's scrolling box while the pointer is near its edge, so a long list's far items can be reached */
	private scrollNearEdge(pointer: number): void {
		cancelAnimationFrame(this.scrollFrame);
		const scroller = this.scroller();
		if (scroller == null) {
			return;
		}
		const box = scroller.getBoundingClientRect();
		const [start, end] = this.props.axis === 'y' ? [box.top, box.bottom] : [box.left, box.right];
		const by =
			pointer < start + SCROLL_EDGE
				? -Math.ceil((start + SCROLL_EDGE - pointer) / 4)
				: pointer > end - SCROLL_EDGE
					? Math.ceil((pointer - end + SCROLL_EDGE) / 4)
					: 0;
		if (by === 0) {
			return;
		}
		this.scrollFrame = requestAnimationFrame(() => {
			if (this.props.axis === 'y') {
				scroller.scrollTop += by;
			} else {
				scroller.scrollLeft += by;
			}
			this.follow(pointer);
		});
	}

	/** The list itself or the nearest box around it that scrolls along the axis */
	private scroller(): HTMLElement | null {
		for (let element = this.list; element != null; element = element.parentElement) {
			const style = getComputedStyle(element);
			const [overflow, scroll, client] =
				this.props.axis === 'y'
					? [style.overflowY, element.scrollHeight, element.clientHeight]
					: [style.overflowX, element.scrollWidth, element.clientWidth];
			if ((overflow === 'auto' || overflow === 'scroll') && scroll > client) {
				return element;
			}
		}
		return null;
	}

	/** Where the list's content starts in the window along the axis, so positions in it hold while it scrolls */
	private origin(): number {
		const list = this.list;
		if (list == null) {
			return 0;
		}
		const box = list.getBoundingClientRect();
		return this.props.axis === 'y' ? box.top - list.scrollTop : box.left - list.scrollLeft;
	}

	private along(point: { x: number; y: number }): number {
		return this.props.axis === 'y' ? point.y : point.x;
	}

	private translate(index: number, offset: number): void {
		const element = this.elements.get(this.props.items[index] ?? '');
		if (element == null) {
			return;
		}
		if (offset === 0) {
			element.style.removeProperty('transform');
		} else {
			element.style.transform =
				this.props.axis === 'y' ? `translateY(${offset}px)` : `translateX(${offset}px)`;
		}
	}

	private allows(from: number, to: number): boolean {
		return this.props.canMove?.(from, to) ?? true;
	}

	/** -1 or 1 for an arrow along the axis, 0 for any other key */
	private direction(key: string): number {
		const [back, forward] =
			this.props.axis === 'y' ? ['ArrowUp', 'ArrowDown'] : ['ArrowLeft', 'ArrowRight'];
		return key === back ? -1 : key === forward ? 1 : 0;
	}

	/** The slide's duration, none under Reduce Motion */
	private duration(): number {
		if (this.list == null || matchMedia('(prefers-reduced-motion: reduce)').matches) {
			return 0;
		}
		const seconds = parseFloat(getComputedStyle(this.list).getPropertyValue('--duration-fast'));
		return Number.isFinite(seconds) ? seconds * 1000 : 0;
	}

	private announce(what: keyof TAnnouncements, from: number, to = from): void {
		const { items, labels, nameOf, announce } = this.props;
		if (labels != null) {
			announce(labels[what](nameOf(items[from] ?? ''), to + 1, items.length));
		}
	}
}

interface TSorterProps {
	items: readonly string[];
	axis: TSortableAxis;
	onMove: (from: number, to: number) => void;
	canMove: ((from: number, to: number) => boolean) | undefined;
	nameOf: (id: string) => string;
	isDisabled: boolean;
	labels: TSortableLabels | null;
	announce: (message: string) => void;
}

interface TSession {
	mode: 'pointer' | 'keys';
	/** The items as the drag found them */
	key: string;
	from: number;
	to: number;
	/** Each item's edges along the axis in the list's content, as the drag found them */
	starts: number[];
	ends: number[];
	/** The first and last places the item may land */
	lo: number;
	hi: number;
	/** Where the pointer took the item, in the list's content */
	grab: number;
	/** The pointer along the axis in the window, last */
	pointer: number;
	/** What had focus in the list, given it back once the items are in their new order */
	focused: HTMLElement | null;
	/** Let go where it moves, so the order is written even if the list goes before it settles */
	isDropped?: boolean;
}

type TAnnouncements = Pick<TSortableLabels, 'pickedUp' | 'moved' | 'dropped' | 'canceled'>;

interface TSortableContext {
	sorter: Sorter;
	instructionsId: string;
	isDisabled: boolean;
	/** A handle's name for its item's id */
	handleLabel: (id: string) => string;
}

/**
 * The click a drag's release causes, on the item or what holds it, is the drag's, not one that picks or opens the item.
 * It follows the release in the same task, so the next task stops listening for it.
 */
function swallowClick(): void {
	const swallow = (event: MouseEvent): void => {
		event.preventDefault();
		event.stopPropagation();
	};
	window.addEventListener('click', swallow, { capture: true, once: true });
	window.setTimeout(() => window.removeEventListener('click', swallow, { capture: true }));
}

const SortableContext = React.createContext<TSortableContext | null>(null);
const ItemContext = React.createContext<string | null>(null);

function useSortableContext(): TSortableContext {
	const context = React.use(SortableContext);
	if (context == null) {
		throw new Error('A sortable item sits in a SortableList');
	}
	return context;
}

// The marks `sortable-item` draws by, which a drag sets and takes off again
const MARKS = ['data-sorting', 'data-lifted', 'data-keyed', 'data-settling'] as const;
// Between ids in a list's key, a character no id holds
const SEPARATOR = '\u0000';
// Pixels the pointer moves before a press becomes a drag, so a click still clicks
const DRAG_DISTANCE = 4;
// How long items keep where they were let go when `items` doesn't follow, such as after a write that failed
const HOLD_MS = 2000;
// Pixels from a scrolling box's edge where a drag scrolls it
const SCROLL_EDGE = 24;
