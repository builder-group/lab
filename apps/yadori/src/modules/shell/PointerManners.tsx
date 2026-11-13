import React from 'react';
import { isTextField } from './ShellCx';

const TIP_DELAY_MS = 250;
const CUT_OFF = '.truncate, .line-clamp-2';

/**
 * What a Mac window does with a pointer. A press on a button doesn't take focus from the work, so no ring appears on it when a
 * shortcut comes next, and shortcuts keep going where they were. The exception is a field being typed in, which has to lose
 * focus so it can keep what's written. Keyboard focus is `:focus-visible` as ever.
 */
function keepFocusOnPress(event: MouseEvent): void {
	if (!(event.target instanceof Element) || event.button !== 0) {
		return;
	}
	const { activeElement } = window.document;
	if (event.target.closest('button, a, [role=tab], [role=option], [role=button], summary') == null || isTextField(activeElement)) {
		return;
	}
	event.preventDefault();
	if (activeElement instanceof HTMLButtonElement) {
		activeElement.blur();
	}
}

/**
 * A web view's own right-click menu offers Reload, which would drop a project with no question asked. A field keeps its Cut, Copy
 * and Paste, and what has its own menu opens that.
 */
function keepWebMenuAway(event: MouseEvent): void {
	if (!(event.target instanceof Element && isTextField(event.target))) {
		event.preventDefault();
	}
}

/** A name that's cut off says itself in full, soon after the pointer rests on it, wherever it is in the window */
export const PointerManners: React.FC = () => {
	const [tip, setTip] = React.useState<{ text: string; x: number; y: number } | null>(null);

	React.useEffect(() => {
		let timer: number | null = null;
		let over: Element | null = null;

		const onOver = (event: PointerEvent): void => {
			const cut = event.target instanceof Element ? event.target.closest(CUT_OFF) : null;
			if (cut === over) {
				return;
			}
			over = cut;
			if (timer != null) {
				window.clearTimeout(timer);
				timer = null;
			}
			setTip(null);
			if (cut == null || (cut.scrollWidth <= cut.clientWidth && cut.scrollHeight <= cut.clientHeight)) {
				return;
			}
			const text = cut.textContent;
			const box = cut.getBoundingClientRect();
			timer = window.setTimeout(() => {
				setTip({ text, x: Math.min(box.left, window.innerWidth - 336), y: box.bottom + 4 });
			}, TIP_DELAY_MS);
		};
		const onPress = (): void => {
			if (timer != null) {
				window.clearTimeout(timer);
				timer = null;
			}
			setTip(null);
		};

		window.addEventListener('mousedown', keepFocusOnPress, true);
		window.addEventListener('contextmenu', keepWebMenuAway);
		window.addEventListener('pointerover', onOver);
		window.addEventListener('pointerdown', onPress, true);
		return () => {
			window.removeEventListener('mousedown', keepFocusOnPress, true);
			window.removeEventListener('contextmenu', keepWebMenuAway);
			window.removeEventListener('pointerover', onOver);
			window.removeEventListener('pointerdown', onPress, true);
			if (timer != null) {
				window.clearTimeout(timer);
			}
		};
	}, []);

	return tip != null ? (
		<div
			className="bg-ink text-canvas text-ui shadow-float pointer-events-none fixed z-[60] max-w-[320px] rounded-md px-2 py-1"
			data-testid="name-tip"
			style={{ left: Math.max(4, tip.x), top: tip.y }}
		>
			{tip.text}
		</div>
	) : null;
};
