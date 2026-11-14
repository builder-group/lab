import { describe, expect, it } from 'vitest';
import { verticalFov } from '@/modules/camera';
import { imageToWall, wallFrameMatrix, wallToImage } from './image-to-wall';

describe('imageToWall function', () => {
	it('should find the wall point under the frame center and edge of a camera facing the wall', () => {
		// Prepare: one meter in front of the wall, looking into it with z up
		const half = Math.SQRT1_2;
		const pose = { position: [0.2, -1, 0.5] as [number, number, number], rotation: [half, half, 0, 0] as [number, number, number, number], focus: 1, lens: 50 };
		const aspect = 9 / 16;

		// Act
		const center = imageToWall(pose, aspect, 0.5, 0.5);
		const top = imageToWall(pose, aspect, 0.5, 0);

		// Assert
		expect(center?.x).toBeCloseTo(0.2);
		expect(center?.y).toBeCloseTo(0.5);
		expect((top?.y ?? 0) - 0.5).toBeCloseTo(Math.tan((verticalFov(50, aspect) * Math.PI) / 360));
	});
});

describe('wallToImage function', () => {
	// A camera a little left of and above its target, turned toward the wall, as the follow camera stands
	const turn = [0.68, 0.72, 0.08, -0.06];
	const length = Math.hypot(...turn);
	const pose = { position: [0.1, -0.8, 0.6] as [number, number, number], rotation: turn.map((value) => value / length) as [number, number, number, number], focus: 1, lens: 50 };
	const aspect = 9 / 16;

	it('should find the frame point a wall point shows at, the inverse of imageToWall', () => {
		for (const [u, v] of [
			[0.5, 0.5],
			[0.1, 0.2],
			[0.9, 0.85]
		] as const) {
			const wall = imageToWall(pose, aspect, u, v);
			if (wall == null) throw new Error('The ray misses the wall');
			const image = wallToImage(pose, aspect, wall);
			expect(image?.u).toBeCloseTo(u, 6);
			expect(image?.v).toBeCloseTo(v, 6);
		}
	});

	it('should put a ghost dropped at a frame point exactly there, at its real size on the wall', () => {
		// Prepare: the drop's wall point, as placeDecor reads it
		const size = { width: 360, height: 640 };
		const wall = imageToWall(pose, aspect, 0.3, 0.6);
		if (wall == null) throw new Error('The ray misses the wall');

		// Act
		const matrix = wallFrameMatrix(pose, aspect, size, wall);
		const [a = 0, b = 0, , , e = 0, f = 0] = (matrix?.match(/-?[\d.e-]+/g) ?? []).map(Number);

		// Assert: its center under the pointer, and 1 cm of it as wide as 1 cm of wall there
		expect(e).toBeCloseTo(0.3 * size.width, 3);
		expect(f).toBeCloseTo(0.6 * size.height, 3);
		const right = wallToImage(pose, aspect, { x: wall.x + 0.01, y: wall.y });
		expect(Math.hypot(a, b) * 0.01).toBeCloseTo(Math.hypot((right?.u ?? 0) * size.width - e, (right?.v ?? 0) * size.height - f), 1);
	});
});
