import React from 'react';
import { cameraTransform, CanvasCx } from './CanvasCx';

/**
 * An SVG with one transformed world group, in millimetres. Panning and zooming only change that transform, so they never
 * render React.
 */
export const Canvas: React.FC = () => {
	const [cx] = React.useState(() => new CanvasCx());
	const svgRef = React.useRef<SVGSVGElement>(null);
	const worldRef = React.useRef<SVGGElement>(null);

	// MARK: - Effects

	React.useEffect(() => {
		const applyCamera = (): void => {
			worldRef.current?.setAttribute('transform', cameraTransform(cx.$camera.value));
		};
		applyCamera();
		return cx.$camera.listen(applyCamera);
	}, [cx]);

	// Note: React's wheel listener is passive, and this one must stop the page from scrolling
	React.useEffect(() => {
		const svg = svgRef.current;
		if (svg == null) {
			return;
		}
		const onWheel = (event: WheelEvent): void => {
			event.preventDefault();
			const box = svg.getBoundingClientRect();
			if (event.ctrlKey) {
				cx.zoomAt(event.clientX - box.left, event.clientY - box.top, Math.exp(-event.deltaY * 0.01));
			} else {
				cx.panBy(-event.deltaX, -event.deltaY);
			}
		};
		svg.addEventListener('wheel', onWheel, { passive: false });
		return () => {
			svg.removeEventListener('wheel', onWheel);
		};
	}, [cx]);

	// MARK: - Actions

	const onPointerDown = (event: React.PointerEvent<SVGSVGElement>): void => {
		event.currentTarget.setPointerCapture(event.pointerId);
	};

	const onPointerMove = (event: React.PointerEvent<SVGSVGElement>): void => {
		if (event.currentTarget.hasPointerCapture(event.pointerId)) {
			cx.panBy(event.movementX, event.movementY);
		}
	};

	// MARK: - UI

	return (
		<svg
			ref={svgRef}
			className="bg-canvas min-h-0 w-full flex-1 touch-none"
			data-testid="canvas"
			onPointerDown={onPointerDown}
			onPointerMove={onPointerMove}
		>
			<g ref={worldRef} data-testid="canvas-world" />
		</svg>
	);
};
