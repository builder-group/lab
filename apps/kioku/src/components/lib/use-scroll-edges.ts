import React from 'react';

/**
 * Whether a scrolling box has more before or after what shows, along `axis`, so its edges can fade as a cue
 * that it scrolls: spread the result on the box together with `scroll-fade-x` or `scroll-fade-y` from
 * the library's tokens. Follows scrolling and both the box's and its content's size.
 */
export function useScrollEdges(
	ref: React.RefObject<HTMLElement | null>,
	axis: 'x' | 'y'
): TScrollEdgeProps {
	const [edges, setEdges] = React.useState({ start: false, end: false });
	React.useEffect(() => {
		const box = ref.current;
		if (box == null) {
			return;
		}
		const update = (): void => {
			const [position, size, total] =
				axis === 'x'
					? [box.scrollLeft, box.clientWidth, box.scrollWidth]
					: [box.scrollTop, box.clientHeight, box.scrollHeight];
			const start = position > 0;
			const end = position + size < total - 1;
			setEdges((current) =>
				current.start === start && current.end === end ? current : { start, end }
			);
		};
		update();
		const observer = new ResizeObserver(update);
		observer.observe(box);
		for (const child of box.children) {
			observer.observe(child);
		}
		box.addEventListener('scroll', update, { passive: true });
		return () => {
			observer.disconnect();
			box.removeEventListener('scroll', update);
		};
	}, [ref, axis]);
	return {
		'data-overflow-start': edges.start ? '' : undefined,
		'data-overflow-end': edges.end ? '' : undefined
	};
}

export interface TScrollEdgeProps {
	'data-overflow-start': '' | undefined;
	'data-overflow-end': '' | undefined;
}
