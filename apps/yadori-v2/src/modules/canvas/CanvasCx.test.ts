import { describe, expect, it } from 'vitest';
import { cameraTransform, CanvasCx } from './CanvasCx';

describe('CanvasCx class', () => {
	it('should pan by screen pixels', () => {
		const cx = new CanvasCx();
		const { x, y } = cx.$camera.value;
		cx.panBy(10, -5);
		expect(cx.$camera.value.x).toBe(x + 10);
		expect(cx.$camera.value.y).toBe(y - 5);
	});

	it('should keep the point under the cursor when zooming', () => {
		const cx = new CanvasCx();
		const worldUnderCursor = () => (300 - cx.$camera.value.x) / cx.$camera.value.zoom;
		const before = worldUnderCursor();
		cx.zoomAt(300, 200, 2);
		expect(worldUnderCursor()).toBeCloseTo(before);
	});

	it('should limit how far it zooms', () => {
		const cx = new CanvasCx();
		cx.zoomAt(0, 0, 1e9);
		expect(cx.$camera.value.zoom).toBe(20);
		cx.zoomAt(0, 0, 1e-9);
		expect(cx.$camera.value.zoom).toBe(0.02);
	});

	it('should describe the camera as an SVG transform', () => {
		expect(cameraTransform({ x: 1, y: 2, zoom: 3 })).toBe('translate(1 2) scale(3)');
	});
});
