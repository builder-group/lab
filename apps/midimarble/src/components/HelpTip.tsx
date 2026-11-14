import { CircleHelp } from 'lucide-react';
import React from 'react';
import { createPortal } from 'react-dom';

const BUBBLE_WIDTH = 220;
const MARGIN = 8;

/**
 * Small question mark that explains a control on hover or focus, so panels need no prose. Its bubble hangs under it,
 * centered, over everything and moved in to stay inside the window, or above it near the window's foot.
 */
export const HelpTip: React.FC<{ text: string }> = (props) => {
	const { text } = props;
	const id = React.useId();
	const ref = React.useRef<HTMLSpanElement>(null);
	const bubbleRef = React.useRef<HTMLSpanElement>(null);
	const [place, setPlace] = React.useState<{ left: number; top: number; isMeasured: boolean } | null>(null);

	function show(): void {
		const mark = ref.current?.getBoundingClientRect();
		if (mark == null) return;
		const left = Math.min(Math.max(MARGIN, mark.left + mark.width / 2 - BUBBLE_WIDTH / 2), window.innerWidth - BUBBLE_WIDTH - MARGIN);
		setPlace({ left, top: mark.bottom + 6, isMeasured: false });
	}

	// Once the bubble is laid out, it moves above the ? if it would run past the window's foot, then shows
	React.useLayoutEffect(() => {
		if (place == null || place.isMeasured) return;
		const mark = ref.current?.getBoundingClientRect();
		const height = bubbleRef.current?.offsetHeight ?? 0;
		const top = mark != null && place.top + height + MARGIN > window.innerHeight ? mark.top - 6 - height : place.top;
		setPlace({ ...place, top, isMeasured: true });
	}, [place]);

	// Named "Help" with the explanation as its description, so a screen reader announces both on focus
	return (
		<span ref={ref} className="mm-help" tabIndex={0} role="button" aria-label="Help" aria-describedby={id} onMouseEnter={show} onMouseLeave={() => setPlace(null)} onFocus={show} onBlur={() => setPlace(null)}>
			<CircleHelp size={12} strokeWidth={1.8} aria-hidden />
			<span id={id} className="sr-only">
				{text}
			</span>
			{place != null
				? createPortal(
						<span ref={bubbleRef} className="mm-help-tip" aria-hidden data-open={place.isMeasured} style={{ left: place.left, top: place.top }}>
							{text}
						</span>,
						document.body
					)
				: null}
		</span>
	);
};
