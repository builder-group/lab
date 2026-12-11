import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { TEditDocument, TMdDocument, TMdOutput } from '../markdown/ast';
import type { TMarkdownHost } from '../markdown/host';

/**
 * The Markdown engine for the editor's unit tests and its dry run, answering from the crate itself: its `json`
 * example with `--lines`, one process per test file, one request at a time. `pnpm test` builds the example first
 * (`build-crate.ts`); the dry run builds it in release for speed. The newer build answers, so a release build left
 * from an earlier dry run never answers for changed crate code.
 */
export function crateHost(): TMarkdownHost & { close: () => void; last: () => string } {
	const target = path.join(import.meta.dirname, '../../../../target');
	const binary = ['release', 'debug']
		.map((profile) => path.join(target, profile, 'examples/json'))
		.filter((file) => fs.existsSync(file))
		.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
	if (binary == null) {
		throw new Error('No crate example; run cargo build --example json -p kioku-markdown');
	}
	const child = spawn(binary, ['--lines'], { stdio: ['pipe', 'pipe', 'inherit'] });
	const waiting: ((line: string) => void)[] = [];
	// An answer ends at `\n` alone: `readline` also ends a line at U+2028, which a page's text can hold
	let rest = '';
	child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
		const lines = (rest + chunk).split('\n');
		rest = lines.pop() ?? '';
		for (const line of lines) {
			waiting.shift()?.(line);
		}
	});
	let queue: Promise<unknown> = Promise.resolve();
	let last = '';
	const ask = <T>(request: object): Promise<T> => {
		const asked = queue.then(
			() =>
				new Promise<T>((resolve, reject) => {
					waiting.push((line) => {
						const value = JSON.parse(line) as T | { error: string };
						if (value != null && typeof value === 'object' && 'error' in value) {
							reject(new Error(value.error));
						} else {
							resolve(value as T);
						}
					});
					const sent = JSON.stringify(request);
					if ('serialize' in request) {
						last = sent;
					}
					child.stdin.write(`${sent}\n`);
				})
		);
		queue = asked.catch(() => undefined);
		return asked;
	};
	return {
		parse: (text) => ask<TMdDocument>({ parse: text }),
		serialize: (edit: TEditDocument, original, plainly) =>
			ask<TMdOutput>({ serialize: edit, original, plainly }),
		close: () => child.stdin.end(),
		// The last save asked for, for looking into a failure
		last: () => last
	};
}
