import * as THREE from 'three';
import { verticalFov, type TCameraPose } from '@/modules/camera';
import type { TVec2 } from '@/modules/project';

/**
 * Wall point under a point of the film frame, in 0..1 image coordinates, seen through the film camera's pose.
 * Null when the ray misses the wall.
 */
export function imageToWall(pose: TCameraPose, aspect: number, u: number, v: number): TVec2 | null {
	const halfHeight = Math.tan((verticalFov(pose.lens, aspect) * Math.PI) / 360);
	const halfWidth = halfHeight * aspect;
	// Blender camera space: x right, y up, looking along -z
	const ray = new THREE.Vector3((u * 2 - 1) * halfWidth, (1 - v * 2) * halfHeight, -1);
	const [w, x, y, z] = pose.rotation;
	ray.applyQuaternion(new THREE.Quaternion(x, y, z, w));
	const [px, py, pz] = pose.position;
	// The wall surface is Blender's y = 0, the camera stands in front of it at negative y
	if (Math.abs(ray.y) < 1e-9) return null;
	const reach = -py / ray.y;
	if (reach <= 0) return null;
	return { x: px + ray.x * reach, y: pz + ray.z * reach };
}

/**
 * Where a wall point shows in the film frame, in 0..1 image coordinates through the film camera's pose: the inverse of
 * `imageToWall`. Null behind the camera
 */
export function wallToImage(pose: TCameraPose, aspect: number, point: TVec2): { u: number; v: number } | null {
	const halfHeight = Math.tan((verticalFov(pose.lens, aspect) * Math.PI) / 360);
	const halfWidth = halfHeight * aspect;
	const [w, x, y, z] = pose.rotation;
	const [px, py, pz] = pose.position;
	// The wall point in Blender's space, its surface at y = 0, into camera space
	const local = new THREE.Vector3(point.x - px, -py, point.y - pz).applyQuaternion(new THREE.Quaternion(x, y, z, w).invert());
	if (local.z >= -1e-9) return null;
	return { u: (local.x / -local.z / halfWidth + 1) / 2, v: (1 - local.y / -local.z / halfHeight) / 2 };
}

/**
 * SVG matrix from a decoration's own meters (x right, y down, centered) to pixels of a frame `size` wide and high, flat
 * on the wall at `center` through the film camera's pose, as the app's look draws Decor. Null behind the camera
 */
export function wallFrameMatrix(pose: TCameraPose, aspect: number, size: { width: number; height: number }, center: TVec2, angle = 0, scale = 1): string | null {
	const step = 0.01;
	const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
	const toFrame = (point: TVec2): TVec2 | null => {
		const image = wallToImage(pose, aspect, point);
		return image != null ? { x: image.u * size.width, y: image.v * size.height } : null;
	};
	const origin = toFrame(center);
	const along = toFrame({ x: center.x + cos * step, y: center.y + sin * step });
	const up = toFrame({ x: center.x - sin * step, y: center.y + cos * step });
	if (origin == null || along == null || up == null) return null;
	const a = ((along.x - origin.x) / step) * scale;
	const b = ((along.y - origin.y) / step) * scale;
	const c = (-(up.x - origin.x) / step) * scale;
	const d = (-(up.y - origin.y) / step) * scale;
	return `matrix(${a} ${b} ${c} ${d} ${origin.x} ${origin.y})`;
}
