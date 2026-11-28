import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { TEditDocument, TMdDocument, TMdOutput } from '../markdown/ast';
import type { TMarkdownHost } from '../markdown/host';

/**
 * The Markdown engine for the kernel's unit tests, answering from `fixtures.json`: the crate's real answers to every
 * call the tests make, by their request. With `KIOKU_WRITE_FIXTURES=1` it asks the crate itself, through its `json`
 * example (`cargo build --example json -p kioku-markdown` first), and writes the answers into the file. Rewrite them
 * after a change to the crate or to what the tests send, and review the diff.
 */
export function fixtureHost(): TMarkdownHost & { flush: () => void } {
	const file = path.join(import.meta.dirname, 'fixtures.json');
	// eslint-disable-next-line turbo/no-undeclared-env-vars
	const isWriting = process.env['KIOKU_WRITE_FIXTURES'] === '1';
	const stored = fs.existsSync(file)
		? (JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>)
		: {};
	const answers: Record<string, unknown> = isWriting ? {} : stored;
	const ask = (request: object): unknown => {
		const key = JSON.stringify(request);
		if (!isWriting) {
			if (!(key in answers)) {
				throw new Error(`No fixture for ${key.slice(0, 200)}; run with KIOKU_WRITE_FIXTURES=1`);
			}
			return answers[key];
		}
		const binary = path.join(import.meta.dirname, '../../../../target/debug/examples/json');
		try {
			answers[key] = JSON.parse(execFileSync(binary, { input: key, encoding: 'utf8' }));
		} catch (error) {
			answers[key] = { error: String((error as { stderr?: string }).stderr ?? error) };
		}
		return answers[key];
	};
	const answer = <T>(request: object): Promise<T> => {
		const value = ask(request) as T | { error: string };
		return value != null && typeof value === 'object' && 'error' in value
			? Promise.reject(new Error(value.error))
			: Promise.resolve(value as T);
	};
	return {
		parse: (text) => answer<TMdDocument>({ parse: text }),
		serialize: (edit: TEditDocument, original) => answer<TMdOutput>({ serialize: edit, original }),
		flush: () => {
			if (isWriting) {
				const merged = { ...stored, ...answers };
				fs.writeFileSync(file, `${JSON.stringify(merged, null, '\t')}\n`);
			}
		}
	};
}
