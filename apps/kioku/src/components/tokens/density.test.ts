import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DENSITIES } from '../lib/density';

const TOKENS = readFileSync(new URL('./tokens.css', import.meta.url), 'utf8');

// The custom properties a `@utility` declares, with those of the utilities it applies
function declared(utility: string): Set<string> {
	const block = new RegExp(`@utility ${utility} \\{([^}]*)\\}`).exec(TOKENS)?.[1];
	if (block == null) {
		throw new Error(`tokens.css has no @utility ${utility}`);
	}
	const names = new Set(block.match(/--[\w-]+(?=:)/g));
	const applies = /@apply ([^;]+);/.exec(block)?.[1] ?? '';
	for (const applied of applies.split(/\s+/).filter(Boolean)) {
		for (const name of declared(applied)) {
			names.add(name);
		}
	}
	return names;
}

describe('sizes by place', () => {
	it('should declare the same sizes in every region, the rows aside in a bar, which holds none', () => {
		const pane = [...declared('density-pane')].sort();
		const rows = declared('rows-list');
		for (const density of DENSITIES) {
			expect([...declared(`density-${density}`)].sort(), density).toEqual(
				density === 'bar' ? pane.filter((name) => !rows.has(name)) : pane
			);
		}
	});

	it('should declare the same sizes in every control size', () => {
		const regular = [...declared('control-regular')].sort();
		for (const size of ['small', 'large', 'xl']) {
			expect([...declared(`control-${size}`)].sort(), size).toEqual(regular);
		}
	});
});
