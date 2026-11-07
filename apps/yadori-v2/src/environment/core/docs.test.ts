import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string): string => readFileSync(join(process.cwd(), path), 'utf8');

describe('the docs', () => {
	it('should list every field of the analysis in the architecture', () => {
		const type = /export type Analysis = \{(?<body>[\s\S]*?)\n\};/.exec(read('src/environment/core/core.gen.ts'))?.groups?.['body'] ?? '';
		const fields = [...type.matchAll(/^\t(?<name>\w+)\??:/gm)].map((match) => match.groups?.['name'] ?? '');
		expect(fields).toContain('rows');
		const architecture = read('docs/architecture.md');
		expect(fields.filter((field) => !architecture.includes(`- \`${field}\`:`))).toEqual([]);
	});

	it('should leave the accuracy cases free of what an earlier state of the app did', () => {
		for (const path of ['crates/core/tests/accuracy-blind/write_cases.py', 'crates/core/tests/accuracy-blind/cases/pairs.json']) {
			expect(read(path).toLowerCase()).not.toContain('first version');
		}
	});
});
