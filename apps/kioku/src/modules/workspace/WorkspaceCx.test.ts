import { beforeAll, describe, expect, it } from 'vitest';
import { host } from '@/environment';
import { dailyPath } from './templates';
import { WorkspaceCx } from './WorkspaceCx';

// Runs against the in-memory browser host, which follows the same rules as the Rust host
const agent = (
	globalThis as unknown as { kiokuAgent: { write: (path: string, text: string) => void } }
).kiokuAgent;

beforeAll(() => {
	const items = new Map<string, string>();
	globalThis.localStorage = {
		getItem: (key: string) => items.get(key) ?? null,
		setItem: (key: string, value: string) => void items.set(key, value),
		removeItem: (key: string) => void items.delete(key)
	} as Storage;
});

describe('WorkspaceCx', () => {
	it('keeps your edits and agent edits apart from opening to saving a version', async () => {
		const workspace = await WorkspaceCx.open('Notes');
		const { versions } = workspace;
		const today = dailyPath(new Date());
		const seeded = await workspace.read(today);
		expect(await host.versions('Notes', null)).toHaveLength(1);

		await workspace.createPage('', 'Garden plan', 'Tomatoes\n');
		agent.write(today, `${seeded}\nAgent wrote this\n`);
		await versions.refresh();
		expect(versions.$yours.get().map((c) => c.path)).toEqual(['Garden plan.md']);
		expect(versions.$outside.get().map((c) => c.path)).toEqual([today]);

		// Saving leaves the agent's change waiting for review
		await versions.save();
		expect((await host.versions('Notes', null))[0]?.message).toBe('Add Garden plan');
		expect(versions.$outside.get().map((c) => c.path)).toEqual([today]);

		await workspace.undo(today);
		expect(await workspace.read(today)).toBe(seeded);
		expect(versions.$changes.get()).toEqual([]);

		agent.write(today, `${seeded}\nSecond try\n`);
		await versions.refresh();
		await versions.keep([today]);
		expect(versions.$yours.get().map((c) => c.path)).toEqual([today]);
	});

	it('restores your own edit, not the last version, when undoing an agent edit on top of it', async () => {
		const workspace = await WorkspaceCx.open('Notes');
		await workspace.write('Garden plan.md', 'Tomatoes and beans\n');
		agent.write('Garden plan.md', 'Rewritten by agent\n');
		await workspace.versions.refresh();
		await workspace.undo('Garden plan.md');
		expect(await workspace.read('Garden plan.md')).toBe('Tomatoes and beans\n');
	});

	it('renames a page from its title and keeps it open', async () => {
		const workspace = await WorkspaceCx.open('Notes');
		workspace.open('Garden plan.md');
		const next = await workspace.rename('Garden plan.md', 'Garden: 2027');
		expect(next).toBe('Garden 2027.md');
		expect(workspace.$openPath.get()).toBe('Garden 2027.md');
	});

	it('writes unsaved typing before a rename moves the page', async () => {
		const workspace = await WorkspaceCx.open('Notes');
		await workspace.write('Draft.md', 'old\n');
		workspace.registerFlush('Draft.md', () => workspace.write('Draft.md', 'typed just now\n'));
		const next = await workspace.rename('Draft.md', 'Final');
		expect(await workspace.read(next)).toBe('typed just now\n');
		expect(workspace.exists('Draft.md')).toBe(false);
	});

	it('puts a deleted folder back with its pages and reopens the open one', async () => {
		const workspace = await WorkspaceCx.open('Notes');
		await workspace.write('Trips/Lisbon.md', 'Tram 28\n');
		await workspace.write('Trips/Porto.md', 'Livraria Lello\n');
		workspace.open('Trips/Porto.md');

		const restore = await workspace.remove('Trips');
		expect(workspace.exists('Trips/Lisbon.md')).toBe(false);
		expect(workspace.$openPath.get()).toBeNull();

		await restore();
		expect(await workspace.read('Trips/Lisbon.md')).toBe('Tram 28\n');
		expect(await workspace.read('Trips/Porto.md')).toBe('Livraria Lello\n');
		expect(workspace.$openPath.get()).toBe('Trips/Porto.md');
	});

	it('picks new page names that differ from existing ones without case', async () => {
		const workspace = await WorkspaceCx.open('Notes');
		agent.write('untitled.md', 'from an agent\n');
		await workspace.refreshFiles();
		const path = await workspace.createPage('');
		expect(path).toBe('Untitled 2.md');
		expect(await workspace.read('untitled.md')).toBe('from an agent\n');
	});
});
