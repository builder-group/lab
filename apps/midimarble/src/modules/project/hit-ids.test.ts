import { describe, expect, it } from 'vitest';
import { applyProjectCommands } from './commands';
import { createMarble, createProject } from './create-project';
import { BACKING_ID, type TProject } from './schema';

function twoMarbles(): TProject {
	const base = createProject({ title: 'Notes' });
	const first = { ...createMarble(0, { x: 0, y: 0.6 }, 'first'), hits: [{ id: 'hit-a', time: 1 }] };
	const second = { ...createMarble(1, { x: 0.3, y: 0.6 }, 'second'), hits: [{ id: 'hit-b', time: 2 }] };
	return { ...base, marbles: [first, second] };
}

describe('upsertHits', () => {
	it("should refuse another marble's note id, and Backing's own, so each note stays one note", () => {
		const project = twoMarbles();

		const [isTaken, takenErr] = applyProjectCommands(project, [{ type: 'upsertHits', marbleId: 'second', hits: [{ id: 'hit-a', time: 3 }] }]);
		const [isBacking] = applyProjectCommands(project, [{ type: 'upsertHits', marbleId: BACKING_ID, hits: [{ id: 'hit-b', time: 3 }] }]);
		const [isOwn, , own] = applyProjectCommands(project, [{ type: 'upsertHits', marbleId: 'first', hits: [{ id: 'hit-a', time: 1.5 }] }]);

		expect(isTaken).toBe(false);
		expect(takenErr?.message).toMatch(/belongs to another marble/);
		expect(isBacking).toBe(false);
		expect(isOwn).toBe(true);
		expect(own?.marbles[0]?.hits).toEqual([{ id: 'hit-a', time: 1.5 }]);
	});
});
