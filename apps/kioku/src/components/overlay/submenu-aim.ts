import React from 'react';

/**
 * A submenu's safe triangle, the menu aim of macOS and Notion: while the pointer heads from a row for the submenu open
 * beside it, a row it crosses on the way doesn't switch or close the submenu. A change the pointer asks for, such as
 * opening another row's submenu, waits until the pointer stops heading there: it rests, turns away, or leaves the
 * triangle between where it was a moment ago and the submenu's near edge. Reaching the submenu drops the change.
 */
export function useSubmenuAim(): TSubmenuAim {
	const [aim] = React.useState(() => new SubmenuAim());
	React.useEffect(() => aim.mount(), [aim]);
	return aim;
}

/**
 * The safe triangle for a menu on Base UI's, `MenuContent`, `PointerMenu` and `ContextMenuContent`, whose submenu
 * opens on hover or on a click, such as a template's ⋯: the popup's `onMouseMoveCapture`. Base UI closes an open
 * submenu as soon as the pointer moves over another row of its menu, and keeps it open across those rows only for a
 * submenu opened by hover; a ⋯ at a row's end, whose submenu opens on the far side of the menu, has the pointer cross
 * its own row on the way. While the pointer heads for the open submenu, its moves over the menu's other rows don't
 * reach them, so nothing highlights or closes; once it rests or turns away, its last move is given to the row under it.
 */
export function useMenuAim(): React.MouseEventHandler<HTMLElement> {
	const aim = useSubmenuAim();
	return React.useCallback(
		(event: React.MouseEvent<HTMLElement>) => {
			const menu = event.currentTarget;
			// The row whose submenu is open, which Base UI marks and links to the submenu's popup
			const row = menu.querySelector<HTMLElement>(OPEN_SUBMENU_ROW);
			const submenuId = row?.getAttribute('aria-controls');
			const submenu = submenuId == null ? null : document.getElementById(submenuId);
			const target = event.target instanceof Node ? event.target : null;
			// React passes a submenu's own moves through its menu, since the submenu is its child in React's tree
			if (target == null || !menu.contains(target)) {
				return;
			}
			if (row == null || submenu == null || row.contains(target)) {
				aim.cancel();
				return;
			}
			if (!isHeadingFor(submenu)) {
				return;
			}
			event.stopPropagation();
			aim.bind(submenu);
			aim.settle(() => replayMove(menu));
		},
		[aim]
	);
}

/** Whether the pointer, moving lately, heads for `submenu`, see `useSubmenuAim` */
export function isAimingAt(submenu: Element | null): boolean {
	return isHeadingFor(submenu);
}

/** Whether the pointer's last place is over one of `elements` */
export function isPointerOver(...elements: (Element | null)[]): boolean {
	const at = trail.at(-1);
	const under = at == null ? null : document.elementFromPoint(at.x, at.y);
	return under != null && elements.some((element) => element?.contains(under) === true);
}

// A submenu's row while its submenu shows: Base UI's open trigger, with the popup it controls
const OPEN_SUBMENU_ROW = '[data-popup-open][aria-controls]';

/** Gives the row under the pointer the move a heading pointer's moves were kept from, where it is still in `menu` */
function replayMove(menu: HTMLElement): void {
	const at = trail.at(-1);
	const element = at == null ? null : document.elementFromPoint(at.x, at.y);
	if (at == null || element == null || !menu.contains(element)) {
		return;
	}
	// With the movement a real pointer's move has, since Base UI takes a move without one in WebKit for content
	// scrolling under a still pointer
	element.dispatchEvent(
		new MouseEvent('mousemove', {
			bubbles: true,
			cancelable: true,
			clientX: at.x,
			clientY: at.y,
			movementX: 0,
			movementY: 1
		})
	);
}

/** What a menu's rows and its submenu use of the aim: its methods are bound, to pass as they are */
export type TSubmenuAim = Pick<SubmenuAim, 'bind' | 'settle' | 'cancel'>;

/** The safe triangle of one menu's submenu, see `useSubmenuAim` */
class SubmenuAim {
	private submenu: HTMLElement | null = null;
	private timer: number | undefined;

	/** Follows the pointer while the menu shows */
	public mount(): () => void {
		const stop = watchPointer();
		return () => {
			stop();
			this.cancel();
		};
	}

	/** A ref for the open submenu's popup, the triangle's far side */
	public bind = (element: HTMLElement | null): (() => void) => {
		if (element == null) {
			return () => {};
		}
		this.submenu = element;
		// A submenu still fading out unmounts after the next one opened, which stays bound
		return () => {
			if (this.submenu === element) {
				this.submenu = null;
			}
		};
	};

	/** Runs `change` after `delay`, or later, once the pointer no longer heads for the open submenu */
	public settle = (change: () => void, delay = 0): void => {
		this.cancel();
		const attempt = (): void => {
			if (isHeadingFor(this.submenu)) {
				this.timer = window.setTimeout(attempt, AIM_RECHECK_MS);
			} else {
				change();
			}
		};
		if (delay > 0) {
			this.timer = window.setTimeout(attempt, delay);
		} else {
			attempt();
		}
	};

	/** Drops a waiting change, as the pointer reaches the submenu */
	public cancel = (): void => {
		window.clearTimeout(this.timer);
	};
}

// How often a waiting change looks again, and how long a pointer that hasn't moved counts as resting: long enough for
// a pointer whose moves arrive late on a busy machine, short enough that stopping on a row soon opens its own
const AIM_RECHECK_MS = 50;
const REST_MS = 250;
// Room around the submenu's near edge, so a path along its first or last row still counts
const SLACK = 6;

interface TSample {
	x: number;
	y: number;
	t: number;
}

// The pointer's last few places, shared by every menu, since one pointer moves at a time
const trail: TSample[] = [];
const TRAIL_LENGTH = 4;
let watchers = 0;

function onPointerMove(event: PointerEvent): void {
	trail.push({ x: event.clientX, y: event.clientY, t: event.timeStamp });
	if (trail.length > TRAIL_LENGTH) {
		trail.shift();
	}
}

/** Follows the pointer while a menu with a submenu shows, before the rows' own handlers hear it */
function watchPointer(): () => void {
	if (watchers++ === 0) {
		document.addEventListener('pointermove', onPointerMove, { capture: true, passive: true });
	}
	return () => {
		if (--watchers === 0) {
			document.removeEventListener('pointermove', onPointerMove, { capture: true });
			trail.length = 0;
		}
	};
}

/** Whether the pointer, moving lately, heads from where it was for `target`'s near edge */
function isHeadingFor(target: Element | null): boolean {
	const from = aimStart();
	const now = trail.at(-1);
	if (target == null || from == null || now == null || from === now) {
		return false;
	}
	if (performance.now() - now.t > REST_MS) {
		return false;
	}
	const box = target.getBoundingClientRect();
	const edge = now.x <= box.left ? box.left : now.x >= box.right ? box.right : null;
	if (edge == null || Math.abs(edge - from.x) <= Math.abs(edge - now.x)) {
		// Over the submenu's column already, or not getting closer to it
		return false;
	}
	return isInTriangle(
		now,
		from,
		{ x: edge, y: box.top - SLACK },
		{ x: edge, y: box.bottom + SLACK }
	);
}

/**
 * Where the pointer's current move began: the oldest of its last places, or where it rested before this move, such as
 * the ⋯ it clicked, since a place from before a rest says nothing about where it heads now
 */
function aimStart(): TSample | undefined {
	let index = trail.length - 1;
	while (index > 0 && (trail[index]?.t ?? 0) - (trail[index - 1]?.t ?? 0) <= REST_MS) {
		index--;
	}
	return trail[index > 0 ? index - 1 : 0];
}

function isInTriangle(
	p: { x: number; y: number },
	a: { x: number; y: number },
	b: { x: number; y: number },
	c: { x: number; y: number }
): boolean {
	const side = (p1: typeof p, p2: typeof p, p3: typeof p): number =>
		(p1.x - p3.x) * (p2.y - p3.y) - (p2.x - p3.x) * (p1.y - p3.y);
	const d1 = side(p, a, b);
	const d2 = side(p, b, c);
	const d3 = side(p, c, a);
	const hasNegative = d1 < 0 || d2 < 0 || d3 < 0;
	const hasPositive = d1 > 0 || d2 > 0 || d3 > 0;
	return !(hasNegative && hasPositive);
}
