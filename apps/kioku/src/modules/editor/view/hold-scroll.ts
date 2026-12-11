import { SCROLL_HELD, scrollParent } from '@/lib';

// How long a scroll rests before it counts as over
const REST_MS = 100;

/**
 * Keeps the page's visible part in place while blocks above it change height, such as views loading above the part
 * of the page the person scrolled to: the first block starting in view keeps its place on screen, or while none
 * does, the block the page's top edge is in. A block the edge runs through counts as above what shows, since it may be
 * a view still loading, whose rows would push down everything the person sees; within one that fills the page, the
 * view's own virtualizer keeps its rows in place (`useVirtualRows`). WebKit's scroll
 * anchoring would do the same, but holds nothing for a change in the frame a scroll lands in, before it has chosen
 * what to hold, and the page then shows what moved into the place instead. So the page's blocks take no part in it,
 * and their places are kept on the page rather than on screen, to tell where the top edge was before they moved.
 *
 * The page never gets shorter than what it shows either, since the browser would scroll it back to its new end: when
 * a view near its end shows less, it ends in empty room until the person scrolls up from it.
 */
export function holdScroll(root: HTMLElement): () => void {
	const scroller = scrollParent(root);
	const page = root.querySelector('.ProseMirror');
	if (scroller == null || page == null) {
		return () => {};
	}
	let places = new Map<Element, number>();
	const keepEnd = (): void => {
		const { scrollTop, scrollHeight, clientHeight } = scroller;
		// Not for a page in a tab that is hidden
		if (clientHeight > 0) {
			const below = Math.max(0, scrollHeight - clientHeight - scrollTop);
			const shown = Math.max(0, Math.floor(root.offsetHeight - below));
			root.style.minHeight = scrollTop > 0 ? `${shown}px` : '';
		}
	};
	// Once a scroll rests, rather than lay out the page with each step of it
	let resting = 0;
	const onScroll = (): void => {
		window.clearTimeout(resting);
		resting = window.setTimeout(keepEnd, REST_MS);
	};
	const placeOf = (block: Element): number =>
		block.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
	const keep = (): void => {
		const edge = scroller.scrollTop;
		const bottom = edge + scroller.clientHeight;
		// The block the edge runs through, and the first starting in view
		let through: Element | null = null;
		let first: Element | null = null;
		for (const [block, place] of places) {
			if (place >= bottom) {
				break;
			}
			if (!block.isConnected) {
				continue;
			}
			if (place >= edge) {
				first = block;
				break;
			}
			through = block;
		}
		const held = first ?? through;
		if (edge > 0 && held != null) {
			const moved = placeOf(held) - (places.get(held) ?? 0);
			if (Math.abs(moved) >= 1) {
				scroller.scrollTop = edge + moved;
			}
		}
		places = new Map([...page.children].map((block) => [block, placeOf(block)]));
		for (const block of page.children) {
			resized.observe(block);
		}
		keepEnd();
	};
	const resized = new ResizeObserver(keep);
	const added = new MutationObserver(keep);
	root.style.overflowAnchor = 'none';
	// Tells a view's virtualizer in the page that the page holds its scroll
	scroller.setAttribute(SCROLL_HELD, '');
	keep();
	added.observe(page, { childList: true });
	scroller.addEventListener('scroll', onScroll, { passive: true });
	return () => {
		resized.disconnect();
		added.disconnect();
		scroller.removeEventListener('scroll', onScroll);
		window.clearTimeout(resting);
		root.style.minHeight = '';
		root.style.overflowAnchor = '';
		scroller.removeAttribute(SCROLL_HELD);
	};
}
