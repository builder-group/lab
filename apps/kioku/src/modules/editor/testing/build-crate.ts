import { execFileSync } from 'node:child_process';
import path from 'node:path';

/**
 * Vitest's global setup: builds the crate's `json` example, which `crateHost` runs, so the editor's tests answer
 * from the crate as it is. Cargo takes under a second when nothing changed.
 */
export default function setup(): void {
	execFileSync('cargo', ['build', '--quiet', '--example', 'json', '-p', 'kioku-markdown'], {
		cwd: path.join(import.meta.dirname, '../../../..'),
		stdio: 'inherit'
	});
}
