import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { deflateSync } from 'node:zlib';

/**
 * Writes the previews of the tour's and the playground's bookmark and embed: a wave for the bookmark's image, a globe
 * for its site's icon, and a meadow at sunrise for the video's poster. Kioku draws them here, pixel by pixel, so they
 * are Kioku's own and under its license, as the morning chime is (`scripts/morning-chime.ts`). The pages link the
 * real sites; only the previews kept offline are drawn. Run it with `node scripts/tour-media.ts` after changing a
 * picture; the same code writes the same bytes.
 */

const APP = path.join(import.meta.dirname, '..');
const SEED = 'src-tauri/src/modules/workspace/seed/welcome-to-kioku/images-and-files';
const PLAYGROUND = 'tests/playground/workspace/blocks/images-and-files';

type TColor = [number, number, number, number];
type TPaint = (x: number, y: number) => TColor;

const SAMPLES = 3;

/** An image of `width` by `height` from `paint`, which is given a point in pixels, each pixel the mean of samples */
function draw(width: number, height: number, paint: TPaint): Uint8Array {
	const pixels = new Uint8Array(width * height * 4);
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			const sum = [0, 0, 0, 0];
			for (let sy = 0; sy < SAMPLES; sy++) {
				for (let sx = 0; sx < SAMPLES; sx++) {
					const color = paint(x + (sx + 0.5) / SAMPLES, y + (sy + 0.5) / SAMPLES);
					color.forEach((c, i) => (sum[i] = (sum[i] ?? 0) + c));
				}
			}
			sum.forEach((c, i) => (pixels[(y * width + x) * 4 + i] = Math.round(c / SAMPLES ** 2)));
		}
	}
	return pixels;
}

function mix(a: TColor, b: TColor, t: number): TColor {
	const k = Math.min(1, Math.max(0, t));
	return a.map((c, i) => c + ((b[i] ?? 0) - c) * k) as TColor;
}

function hex(text: string, alpha = 255): TColor {
	const n = Number.parseInt(text.slice(1), 16);
	return [(n >> 16) & 255, (n >> 8) & 255, n & 255, alpha];
}

// MARK: - Pictures

/** A wave rising from the left under a pale sky, its crest breaking in foam, after the woodcut the bookmark links */
const wave: TPaint = (x, y) => {
	const [w, h] = [640, 336];
	let color = mix(hex('#f3e9d2'), hex('#e2d1ad'), y / h);
	// Mount Fuji, small and far, its top in snow
	const slope = 70 - Math.abs(x - w * 0.78) * 0.85;
	if (slope > 0 && y > h * 0.66 - slope) {
		color = y < h * 0.66 - slope * 0.6 ? hex('#fbf8f0') : hex('#3c5a7a');
	}
	// The sea, in swells
	const swell = h * 0.66 + 8 * Math.sin(x / 34);
	if (y > swell) {
		color = mix(hex('#2f5d86'), hex('#173856'), (y - swell) / 70);
	}
	// The wave rises slowly from the left and falls steeply on the right, into the sea
	const t = x / w;
	const rise =
		t < 0.42 ? Math.sin(((t / 0.42) * Math.PI) / 2) : Math.cos(((t - 0.42) / 0.2) * (Math.PI / 2));
	const crest = h - Math.max(0, rise) * h * 0.82;
	if (t < 0.62 && y > crest) {
		color = mix(hex('#2b6a9b'), hex('#123050'), (y - crest) / (h * 0.6));
		// Bands of lighter water that follow the crest
		if ((y - crest) % 26 < 4) {
			color = mix(color, hex('#8fbcdc'), 0.55);
		}
	}
	// Foam along the crest, in claws
	const foam = 7 + 5 * Math.max(0, Math.sin(x / 6));
	if (t < 0.62 && rise > 0.05 && y > crest - foam && y < crest + 3) {
		color = hex('#fbf8f0');
	}
	return color;
};

/** A globe: a circle with its meridian and parallels, the icon of a site that has none of its own */
const globe: TPaint = (x, y) => {
	const [cx, cy, r] = [16, 16, 13];
	const dx = x - cx;
	const dy = y - cy;
	const d = Math.hypot(dx, dy);
	const ink = hex('#4a5568');
	const line = (distance: number): number => Math.max(0, 1 - Math.abs(distance) / 1.1);
	if (d > r + 1.2) {
		return [0, 0, 0, 0];
	}
	const meridian = Math.abs(dx) - r * 0.45 * Math.sqrt(Math.max(0, 1 - (dy / r) ** 2));
	const strokes = Math.max(
		line(d - r),
		line(dx),
		line(dy),
		line(meridian),
		line(Math.abs(dy) - r * 0.5)
	);
	const fill = mix(hex('#e6edf5'), ink, strokes);
	return d > r ? [fill[0], fill[1], fill[2], 255 * line(d - r)] : fill;
};

/** A meadow at sunrise: a low sun, a pale sky and green hills, the poster of a video the page links */
const meadow: TPaint = (x, y) => {
	const [w, h] = [640, 360];
	let color = mix(hex('#ffd9a0'), hex('#9cc9ec'), 1 - y / (h * 0.7));
	const sun = Math.hypot(x - w * 0.68, y - h * 0.5);
	if (sun < 46) {
		color = mix(hex('#fff4d6'), color, Math.max(0, (sun - 40) / 6));
	}
	const hills: [number, number, number, string][] = [
		[0.62, 26, 90, '#7fb069'],
		[0.72, 20, 60, '#5d9a4e'],
		[0.84, 14, 45, '#3f7d3a']
	];
	for (const [base, height, period, green] of hills) {
		if (y > h * base - height * Math.sin(x / period + base * 10)) {
			color = hex(green);
		}
	}
	return color;
};

// MARK: - PNG

function png(width: number, height: number, pixels: Uint8Array): Buffer {
	const rows = Buffer.alloc((width * 4 + 1) * height);
	for (let y = 0; y < height; y++) {
		rows[y * (width * 4 + 1)] = 0;
		rows.set(pixels.subarray(y * width * 4, (y + 1) * width * 4), y * (width * 4 + 1) + 1);
	}
	const header = Buffer.alloc(13);
	header.writeUInt32BE(width, 0);
	header.writeUInt32BE(height, 4);
	header.set([8, 6, 0, 0, 0], 8);
	return Buffer.concat([
		Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
		chunk('IHDR', header),
		chunk('IDAT', deflateSync(rows, { level: 9 })),
		chunk('IEND', Buffer.alloc(0))
	]);
}

function chunk(type: string, data: Buffer): Buffer {
	const head = Buffer.alloc(8);
	head.writeUInt32BE(data.length, 0);
	head.write(type, 4, 'ascii');
	const tail = Buffer.alloc(4);
	tail.writeUInt32BE(crc(Buffer.concat([head.subarray(4), data])), 0);
	return Buffer.concat([head, data, tail]);
}

function crc(bytes: Buffer): number {
	let value = 0xffffffff;
	for (const byte of bytes) {
		value ^= byte;
		for (let k = 0; k < 8; k++) {
			value = value & 1 ? (value >>> 1) ^ 0xedb88320 : value >>> 1;
		}
	}
	return (value ^ 0xffffffff) >>> 0;
}

// MARK: - Writing

const PICTURES: { name: string; width: number; height: number; paint: TPaint }[] = [
	{ name: 'great-wave.png', width: 640, height: 336, paint: wave },
	{ name: 'globe.png', width: 32, height: 32, paint: globe },
	{ name: 'meadow-at-sunrise.png', width: 640, height: 360, paint: meadow }
];

for (const { name, width, height, paint } of PICTURES) {
	const bytes = png(width, height, draw(width, height, paint));
	for (const folder of [SEED, PLAYGROUND]) {
		writeFileSync(path.join(APP, folder, name), bytes);
	}
	console.log(`${name}: ${bytes.length} bytes`);
}
