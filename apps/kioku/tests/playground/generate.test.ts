import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { generatedFiles, INVENTORY, INVENTORY_ROWS, WORKSPACE } from './generate';

describe('the playground', () => {
	const files = generatedFiles();

	it('should hold exactly what generate.ts writes', () => {
		const changed = [...files].filter(
			([file, content]) =>
				readOrNull(path.join(WORKSPACE, file))?.equals(Buffer.from(content)) !== true
		);
		expect(changed.map(([file]) => file)).toEqual([]);
		const rows = fs.readdirSync(path.join(WORKSPACE, INVENTORY));
		expect(rows.filter((name) => !files.has(`${INVENTORY}/${name}`))).toEqual([]);
	});

	it('should generate the big database with a row per number', () => {
		const rows = [...files.keys()].filter((file) => file.startsWith(`${INVENTORY}/`));
		expect(rows).toHaveLength(INVENTORY_ROWS + 1);
		expect(generatedFiles()).toEqual(files);
	});
});

function readOrNull(file: string): Buffer | null {
	try {
		return fs.readFileSync(file);
	} catch {
		return null;
	}
}
