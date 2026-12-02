import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

/**
 * Writes the morning chime, the audio file of the tour and the playground: three soft notes rising, C, E and G, each
 * a sine with a short attack and a long fade. Kioku makes it here, so it is Kioku's own and under its license.
 *
 * The notes are written as a WAV, which macOS's `afconvert` turns into the AAC `.m4a` both workspaces hold. Run it
 * with `node scripts/morning-chime.ts` after changing the notes; `afconvert` stamps the file with the time it ran, so
 * each run writes new bytes of the same sound.
 */

const APP = path.join(import.meta.dirname, '..');
const OUT = [
	'src-tauri/src/modules/workspace/seed/welcome-to-kioku/images-and-files/morning-chime.m4a',
	'tests/playground/workspace/blocks/images-and-files/Morning chime.m4a'
];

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

const dir = mkdtempSync(path.join(tmpdir(), 'kioku-chime-'));
try {
	const wav = path.join(dir, 'chime.wav');
	const m4a = path.join(dir, 'chime.m4a');
	writeFileSync(wav, wavFile(samples));
	execFileSync('afconvert', ['-f', 'm4af', '-d', 'aac', '-b', '32000', wav, m4a]);
	for (const out of OUT) {
		copyFileSync(m4a, path.join(APP, out));
	}
} finally {
	rmSync(dir, { recursive: true, force: true });
}

/** A mono 16-bit PCM WAV of `samples` at `RATE` */
function wavFile(pcm: Int16Array): Buffer {
	const data = Buffer.from(pcm.buffer);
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
