import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

/**
 * Writes the app's icons from `src-tauri/icons/app-icon.png`, the 1024px tile with Apple's margins, through
 * `tauri icon`. Tauri makes every platform's set; Kioku keeps the ones its bundle names in `tauri.conf.json`, plus
 * `icon.png` for the window in development. Run it with `pnpm icons` after changing the source.
 */

const APP = path.join(import.meta.dirname, '..');
const ICONS = path.join(APP, 'src-tauri/icons');
const SOURCE = path.join(ICONS, 'app-icon.png');

const config = JSON.parse(readFileSync(path.join(APP, 'src-tauri/tauri.conf.json'), 'utf8')) as {
	bundle: { icon: string[] };
};
const kept = [...config.bundle.icon.map((icon) => path.basename(icon)), 'icon.png'];

const out = mkdtempSync(path.join(tmpdir(), 'kioku-icons-'));
try {
	execFileSync('pnpm', ['exec', 'tauri', 'icon', SOURCE, '--output', out], {
		cwd: APP,
		stdio: 'inherit'
	});
	for (const name of kept) {
		copyFileSync(path.join(out, name), path.join(ICONS, name));
	}
	console.log(`Wrote ${kept.join(', ')}`);
} finally {
	rmSync(out, { recursive: true, force: true });
}
