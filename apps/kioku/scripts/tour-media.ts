import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { deflateSync } from 'node:zlib';

/**
 * Writes the media of the tour a new workspace starts with, which Kioku makes here so they are its own and under its
 * license:
 *
 * - the previews of the bookmark and the embed: a wave for the bookmark's image, a globe for its site's icon, and a
 *   meadow at sunrise for the video's poster, drawn pixel by pixel. The pages link the real sites; only the previews
 *   kept offline are drawn.
 * - the morning chime, the audio file: three soft notes rising, C, E and G, each a sine with a short attack and a long
 *   fade, written as a WAV, which macOS's `afconvert` turns into AAC.
 *
 * Run it with `node scripts/tour-media.ts` after changing a picture or the notes; the same code writes the same bytes.
 * `afconvert` stamps the file with the time it ran, so the chime is written only when its sound changed. The
 * playground holds copies, which `tests/playground/generate.ts` takes from the tour.
 */

const APP = path.join(import.meta.dirname, '..');
const SEED = 'src-tauri/src/modules/workspace/seed/welcome-to-kioku/images-and-files';

type TColor = [number, number, number, number];
type TPaint = (x: number, y: number) => TColor;

const SAMPLES = 3;

const RATE = 22050;
const SECONDS = 2.6;
/** Each note's pitch in Hz and when it starts, in seconds */
const NOTES = [
	{ hz: 523.25, at: 0 },
	{ hz: 659.25, at: 0.35 },
	{ hz: 783.99, at: 0.7 }
];
const ATTACK = 0.01;
const FADE = 0.55;
const VOLUME = 0.25;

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

// MARK: - Chime

/**
 * The morning chime: three soft notes rising, C, E and G, each a sine with a short attack and a long fade, as a
 * mono 16-bit WAV
 */
function chime(): Buffer {
	const samples = new Int16Array(Math.round(RATE * SECONDS));
	for (let i = 0; i < samples.length; i++) {
		const t = i / RATE;
		let value = 0;
		for (const note of NOTES) {
			const since = t - note.at;
			if (since < 0) {
				continue;
			}
			const envelope = Math.min(since / ATTACK, 1) * Math.exp(-since / FADE);
			value += Math.sin(2 * Math.PI * note.hz * since) * envelope;
		}
		samples[i] = Math.round(Math.max(-1, Math.min(1, value * VOLUME)) * 32767);
	}
	const data = Buffer.from(samples.buffer);
	const header = Buffer.alloc(44);
	header.write('RIFF', 0);
	header.writeUInt32LE(36 + data.length, 4);
	header.write('WAVE', 8);
	header.write('fmt ', 12);
	header.writeUInt32LE(16, 16);
	header.writeUInt16LE(1, 20);
	header.writeUInt16LE(1, 22);
	header.writeUInt32LE(RATE, 24);
	header.writeUInt32LE(RATE * 2, 28);
	header.writeUInt16LE(2, 32);
	header.writeUInt16LE(16, 34);
	header.write('data', 36);
	header.writeUInt32LE(data.length, 40);
	return Buffer.concat([header, data]);
}

/** The AAC `.m4a` macOS's `afconvert` makes of a WAV */
function m4a(wav: Buffer): Buffer {
	const dir = mkdtempSync(path.join(tmpdir(), 'kioku-chime-'));
	try {
		writeFileSync(path.join(dir, 'chime.wav'), wav);
		execFileSync('afconvert', [
			'-f',
			'm4af',
			'-d',
			'aac',
			'-b',
			'32000',
			path.join(dir, 'chime.wav'),
			path.join(dir, 'chime.m4a')
		]);
		return readFileSync(path.join(dir, 'chime.m4a'));
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

/**
 * The `.m4a` without the times `afconvert` stamps it with, when it was made and changed, in the movie's, the track's
 * and the media's header, so two files of the same sound compare equal
 */
function withoutStamps(bytes: Buffer): Buffer {
	const copy = Buffer.from(bytes);
	for (const box of ['mvhd', 'tkhd', 'mdhd']) {
		const at = copy.indexOf(box, 0, 'ascii');
		if (at < 0) {
			continue;
		}
		// After the box's version and flags come its two times, 4 bytes each in version 0 and 8 in version 1
		const size = copy[at + 4] === 1 ? 16 : 8;
		copy.fill(0, at + 8, at + 8 + size);
	}
	return copy;
}

// MARK: - Writing

const PICTURES: { name: string; width: number; height: number; paint: TPaint }[] = [
	{ name: 'great-wave.png', width: 640, height: 336, paint: wave },
	{ name: 'globe.png', width: 32, height: 32, paint: globe },
	{ name: 'meadow-at-sunrise.png', width: 640, height: 360, paint: meadow }
];
const CHIME = 'morning-chime.m4a';

for (const { name, width, height, paint } of PICTURES) {
	const bytes = png(width, height, draw(width, height, paint));
	writeFileSync(path.join(APP, SEED, name), bytes);
	console.log(`${name}: ${bytes.length} bytes`);
}

const chimeFile = path.join(APP, SEED, CHIME);
const sound = m4a(chime());
if (existsSync(chimeFile) && withoutStamps(sound).equals(withoutStamps(readFileSync(chimeFile)))) {
	console.log(`${CHIME}: unchanged`);
} else {
	writeFileSync(chimeFile, sound);
	console.log(`${CHIME}: ${sound.length} bytes`);
}
