import { useFeatureState } from 'feature-react/state';
import React from 'react';
import { UNFOLD } from '@/modules/shell';
import { niceStep, type TCamera } from './camera';
import { useCanvasCx } from './CanvasProvider';

const SIZE = 18;

/** Millimetre rulers along the top and left, from the first part, drawn to two small canvases so they cost almost nothing while panning */
export const Rulers: React.FC = () => {
	const cx = useCanvasCx();
	const isShown = useFeatureState(cx.$isRulersShown);
	// On an empty project there's nothing to measure
	const unfolded = useFeatureState(cx.shell.$unfolded);

	return isShown && unfolded > UNFOLD.empty ? <ShownRulers /> : null;
};

const ShownRulers: React.FC = () => {
	const cx = useCanvasCx();
	const topRef = React.useRef<HTMLCanvasElement>(null);
	const leftRef = React.useRef<HTMLCanvasElement>(null);
	const viewport = useFeatureState(cx.$viewport);
	const selection = useFeatureState(cx.$selection);
	const scene = useFeatureState(cx.$scene);

	React.useEffect(() => {
		const top = topRef.current;
		const left = leftRef.current;
		if (top == null || left == null) {
			return;
		}
		let frame: number | null = null;
		const draw = (): void => {
			frame = null;
			const styles = getComputedStyle(top);
			const colors = {
				back: styles.getPropertyValue('--color-bench'),
				line: styles.getPropertyValue('--color-line-strong'),
				ink: styles.getPropertyValue('--color-ink-3'),
				band: styles.getPropertyValue('--color-accent-tint')
			};
			const box = cx.selectionBox();
			drawRuler(top, viewport.width, cx.$camera.value, 'x', colors, box != null ? [box.x, box.x + box.width] : null);
			drawRuler(left, viewport.height, cx.$camera.value, 'y', colors, box != null ? [box.y, box.y + box.height] : null);
		};
		const schedule = (): void => {
			frame ??= requestAnimationFrame(draw);
		};
		draw();
		const stop = cx.$camera.listen(schedule);
		const observer = new MutationObserver(schedule);
		observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-scheme'] });
		return () => {
			stop();
			observer.disconnect();
			if (frame != null) {
				cancelAnimationFrame(frame);
			}
		};
	}, [cx, viewport, selection, scene]);

	return (
		<>
			<canvas className="pointer-events-none absolute top-0 left-0" data-testid="ruler-top" data-unfolds-after="rulers" ref={topRef} />
			<canvas className="pointer-events-none absolute top-0 left-0" data-testid="ruler-left" data-unfolds-after="rulers" ref={leftRef} />
			<div className="bg-bench border-line pointer-events-none absolute top-0 left-0 border-r border-b" data-unfolds-after="rulers" style={{ width: SIZE, height: SIZE }} />
		</>
	);
};

interface TRulerColors {
	back: string;
	line: string;
	ink: string;
	band: string;
}

function drawRuler(canvas: HTMLCanvasElement, length: number, camera: TCamera, axis: 'x' | 'y', colors: TRulerColors, band: [number, number] | null): void {
	const pixelRatio = window.devicePixelRatio || 1;
	const isHorizontal = axis === 'x';
	const width = isHorizontal ? length : SIZE;
	const height = isHorizontal ? SIZE : length;
	if (canvas.width !== Math.round(width * pixelRatio) || canvas.height !== Math.round(height * pixelRatio)) {
		canvas.width = Math.round(width * pixelRatio);
		canvas.height = Math.round(height * pixelRatio);
		canvas.style.width = `${width}px`;
		canvas.style.height = `${height}px`;
	}
	const context = canvas.getContext('2d');
	if (context == null) {
		return;
	}
	context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
	context.clearRect(0, 0, width, height);
	context.fillStyle = colors.back;
	context.fillRect(0, 0, width, height);

	const origin = isHorizontal ? camera.x : camera.y;
	const { zoom } = camera;

	if (band != null) {
		const from = origin + band[0] * zoom;
		const to = origin + band[1] * zoom;
		context.fillStyle = colors.band;
		if (isHorizontal) {
			context.fillRect(from, 0, to - from, SIZE);
		} else {
			context.fillRect(0, from, SIZE, to - from);
		}
	}

	const major = niceStep(zoom, 56);
	const minor = major / 5;
	context.fillStyle = colors.ink;
	context.strokeStyle = colors.line;
	context.font = '10px ui-monospace, SF Mono, Menlo, monospace';
	context.textBaseline = 'alphabetic';
	context.lineWidth = 1 / pixelRatio;
	context.beginPath();
	const start = Math.floor(-origin / zoom / minor) * minor;
	const end = (length - origin) / zoom;
	let index = 0;
	for (let value = start; value <= end; value += minor) {
		const at = Math.round((origin + value * zoom) * pixelRatio) / pixelRatio + 0.5 / pixelRatio;
		const isMajor = Math.abs(value / major - Math.round(value / major)) < 1e-6;
		const tick = isMajor ? 7 : 3;
		if (isHorizontal) {
			context.moveTo(at, SIZE - tick);
			context.lineTo(at, SIZE);
		} else {
			context.moveTo(SIZE - tick, at);
			context.lineTo(SIZE, at);
		}
		if (isMajor) {
			const text = String(Math.round(value));
			if (isHorizontal) {
				context.fillText(text, at + 3, 10);
			} else {
				context.save();
				context.translate(10, at - 3);
				context.rotate(-Math.PI / 2);
				context.fillText(text, 0, 0);
				context.restore();
			}
		}
		index += 1;
		if (index > 4000) {
			break;
		}
	}
	const edge = SIZE - 0.5 / pixelRatio;
	if (isHorizontal) {
		context.moveTo(0, edge);
		context.lineTo(width, edge);
	} else {
		context.moveTo(edge, 0);
		context.lineTo(edge, height);
	}
	context.stroke();
}
