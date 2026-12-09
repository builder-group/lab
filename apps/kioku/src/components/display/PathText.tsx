import React from 'react';
import { abbreviateHome, truncateMiddle } from '../internal';
import { cn } from '../lib';

/**
 * A path as Finder and Xcode show one, in one line: from the home folder as `~`, and cut with "…" to the width it has,
 * its folders first and its own name last, its end kept, see `truncateMiddle`. The whole path shows on hover, unless
 * `isTitled` is off where a tooltip of the caller's shows it. It takes the width its parent gives it, as a block, so it
 * sits in a column or as a row's `flex-1` part, never sizing to its text.
 */
export const PathText: React.FC<TPathTextProps> = (props) => {
	const { path, isTitled = true, className, ...rest } = props;
	const full = abbreviateHome(path);
	const ref = React.useRef<HTMLSpanElement>(null);
	const [shown, setShown] = React.useState(full);
	React.useLayoutEffect(() => {
		const element = ref.current;
		if (element == null) {
			return;
		}
		const fit = (): void => {
			const width = element.clientWidth;
			const style = getComputedStyle(element);
			const measure = measureContext();
			if (measure == null || width === 0) {
				setShown(full);
				return;
			}
			measure.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
			setShown(truncateMiddle(full, (text) => measure.measureText(text).width <= width + 0.5));
		};
		fit();
		const observer = new ResizeObserver(fit);
		observer.observe(element);
		return () => observer.disconnect();
	}, [full]);
	return (
		<span
			ref={ref}
			title={isTitled ? path : undefined}
			data-slot="path-text"
			className={cn('block min-w-0 overflow-hidden whitespace-nowrap', className)}
			{...rest}
		>
			{shown}
		</span>
	);
};

export interface TPathTextProps extends Omit<React.ComponentProps<'span'>, 'children' | 'ref'> {
	/** The whole path, a folder's on this Mac or a page's in its workspace */
	path: string;
	/** Shows the whole path on hover, as the element's title; off where the caller's tooltip shows it */
	isTitled?: boolean;
}

// One canvas measures every path's text, in the font its element draws with
let context: CanvasRenderingContext2D | null | undefined;

function measureContext(): CanvasRenderingContext2D | null {
	if (context === undefined) {
		context = document.createElement('canvas').getContext('2d');
	}
	return context;
}
