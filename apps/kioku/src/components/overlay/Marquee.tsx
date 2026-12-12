import React from 'react';
import { createPortal } from 'react-dom';

/**
 * The selection rectangle dragged from an empty place, as Finder's and Notion's: a faint accent fill in a fine accent
 * edge over what it crosses, drawn above the window while `box` is set. Its owner decides what it selects, the
 * blocks of a page or the rows of a view, and draws it with `trackMarquee`.
 */
export const Marquee: React.FC<{ box: TMarquee | null }> = (props) => {
	const { box } = props;
	if (box == null) {
		return null;
	}
	return createPortal(
		<div
			aria-hidden
			data-slot="marquee"
			className="bg-primary/10 border-primary/30 pointer-events-none fixed z-(--z-drag) rounded-(--radius-inner) border"
			style={{
				left: Math.min(box.x0, box.x1),
				top: Math.min(box.y0, box.y1),
				width: Math.abs(box.x1 - box.x0),
				height: Math.abs(box.y1 - box.y0)
			}}
		/>,
		document.body
	);
};

/** A selection rectangle from where the drag started to the pointer, in viewport coordinates */
export interface TMarquee {
	x0: number;
	y0: number;
	x1: number;
	y1: number;
}

/**
 * Follows a press from `start` as a selection rectangle: once the pointer has gone a few pixels, so a click stays a
 * click, each move gives the rectangle to `onBox`, and the release calls `onEnd` with whether one was drawn
 */
export function trackMarquee(start: { x: number; y: number }, handlers: TMarqueeHandlers): void {
	const { onBox, onEnd } = handlers;
	let isDrawing = false;
	const onMove = (e: PointerEvent): void => {
		if (!isDrawing && Math.hypot(e.clientX - start.x, e.clientY - start.y) < MARQUEE_SLOP) {
			return;
		}
		isDrawing = true;
		onBox({ x0: start.x, y0: start.y, x1: e.clientX, y1: e.clientY });
	};
	const onUp = (): void => {
		window.removeEventListener('pointermove', onMove);
		window.removeEventListener('pointerup', onUp);
		window.removeEventListener('pointercancel', onUp);
		onEnd(isDrawing);
	};
	window.addEventListener('pointermove', onMove);
	window.addEventListener('pointerup', onUp);
	window.addEventListener('pointercancel', onUp);
}

export interface TMarqueeHandlers {
	onBox: (box: TMarquee) => void;
	onEnd: (isDrawn: boolean) => void;
}

// How far the pointer goes before a press draws a rectangle
const MARQUEE_SLOP = 4;
