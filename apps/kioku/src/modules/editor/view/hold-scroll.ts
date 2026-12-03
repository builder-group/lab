import { scrollParent } from '@/lib';

/**
 * Keeps the page's visible part in place while blocks above it change height, such as views loading above the part
 * of the page the person scrolled to: the block the page's top edge is in keeps its place on screen. WebKit's scroll
 * anchoring would do the same, but holds nothing for a change in the frame a scroll lands in, before it has chosen
 * what to hold, and the page then shows what moved into the place instead. So the page's blocks take no part in it,
 * and their places are kept on the page rather than on screen, to tell where the top edge was before they moved.
 */
export function holdScroll(root: HTMLElement): () => void {
	const scroller = scrollParent(root);
	const page = root.querySelector('.ProseMirror');
	if (scroller == null || page == null) {
		return () => {};
	}
	let places = new Map<Element, number>();
	const placeOf = (block: Element): number =>
		block.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
	const keep = (): void => {
		const edge = scroller.scrollTop;
		let held: Element | null = null;
		for (const [block, place] of places) {
			if (place > edge) {
				break;
			}
			if (block.isConnected) {
				held = block;
			}
		}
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
	};
	const resized = new ResizeObserver(keep);
	const added = new MutationObserver(keep);
	root.style.overflowAnchor = 'none';
	keep();
	added.observe(page, { childList: true });
	return () => {
		resized.disconnect();
		added.disconnect();
		root.style.overflowAnchor = '';
	};
}
