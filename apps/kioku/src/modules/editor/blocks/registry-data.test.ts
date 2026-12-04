// @vitest-environment happy-dom
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BUILT_IN_REGISTRY } from '../built-in';
import { registryData } from '../spec/data';

/** Where `kioku mcp` reads the blocks from, beside the guide that teaches them */
const DATA_FILE = path.join(
	import.meta.dirname,
	'../../../../src-tauri/src/modules/agents/blocks.gen.json'
);

describe('the blocks’ data', () => {
	// Written like the bindings: compared first, so the file is touched only when it changes
	it('should match blocks.gen.json, which this test writes again when it is stale', () => {
		const fresh = `${JSON.stringify(registryData(BUILT_IN_REGISTRY), null, '\t')}\n`;
		const before = fs.existsSync(DATA_FILE) ? fs.readFileSync(DATA_FILE, 'utf8') : '';
		if (before !== fresh) {
			fs.writeFileSync(DATA_FILE, fresh);
		}
		expect(before === fresh, 'blocks.gen.json was stale and is now written again; commit it').toBe(
			true
		);
	});
});
