import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import type { TEditDocument, TMdDocument, TMdOutput } from '../markdown/ast';
import type { TMarkdownHost } from '../markdown/host';

/**
 * The Markdown engine for the kernel's dry run, answering from the crate itself: its `json` example with `--lines`,
 * one process for the whole run, one request at a time. Build it first, in release for speed:
 * `cargo build --release --example json -p kioku-markdown`.
 */
export function crateHost(): TMarkdownHost & { close: () => void; last: () => string } {
	const target = path.join(import.meta.dirname, '../../../../target');
	const binary = ['release', 'debug']
		.map((profile) => path.join(target, profile, 'examples/json'))
		.find((file) => fs.existsSync(file));
	if (binary == null) {
		throw new Error('No crate example; run cargo build --release --example json -p kioku-markdown');
	}
	const child = spawn(binary, ['--lines'], { stdio: ['pipe', 'pipe', 'inherit'] });
	const waiting: ((line: string) => void)[] = [];
	readline.createInterface({ input: child.stdout }).on('line', (line) => waiting.shift()?.(line));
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
		serialize: (edit: TEditDocument, original) => ask<TMdOutput>({ serialize: edit, original }),
		close: () => child.stdin.end(),
		// The last save asked for, for looking into a failure
		last: () => last
	};
}
