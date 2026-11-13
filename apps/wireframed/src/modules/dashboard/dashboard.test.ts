import { describe, expect, it } from 'vitest';
import { copyName, findNameClash, migrateRecord, nextUntitledName } from '@/modules/diagram/storage';
import { EMPTY_DOC, type DiagramFolder, type DiagramRecord } from '@/modules/diagram/types';
import { checkFolderName, cleanFolderName, filterByFolder, folderCounts, MAX_FOLDER_NAME, relativeTime, searchDiagrams } from './folders';

const record = (id: string, overrides: Partial<DiagramRecord> = {}): DiagramRecord => ({
	id,
	name: id,
	createdAt: 0,
	updatedAt: 0,
	doc: EMPTY_DOC,
	...overrides
});
const folder = (id: string, name: string): DiagramFolder => ({ id, name, createdAt: 0 });

describe('search', () => {
	const diagrams = [record('a', { name: 'Sprinter van', description: 'Lithium build' }), record('b', { name: 'Yacht' }), record('c', { name: 'Shed', description: 'SOLAR only' })];

	it('matches name or description, ignoring case', () => {
		expect(searchDiagrams(diagrams, 'VAN').map((diagram) => diagram.id)).toEqual(['a']);
		expect(searchDiagrams(diagrams, 'lithium').map((diagram) => diagram.id)).toEqual(['a']);
		expect(searchDiagrams(diagrams, 'solar').map((diagram) => diagram.id)).toEqual(['c']);
		expect(searchDiagrams(diagrams, '')).toHaveLength(3);
		expect(searchDiagrams(diagrams, 'nothing')).toEqual([]);
	});
});

describe('folders', () => {
	const folders = [folder('x', 'Vans'), folder('y', 'Boats')];
	const diagrams = [record('a', { folderId: 'x' }), record('b', { folderId: 'x' }), record('c', { folderId: 'y' }), record('d')];

	it('filters by all, unfiled and folder', () => {
		expect(filterByFolder(diagrams, { kind: 'all' })).toHaveLength(4);
		expect(filterByFolder(diagrams, { kind: 'unfiled' }).map((diagram) => diagram.id)).toEqual(['d']);
		expect(filterByFolder(diagrams, { kind: 'folder', id: 'x' }).map((diagram) => diagram.id)).toEqual(['a', 'b']);
	});

	it('counts each one', () => {
		const counts = folderCounts(diagrams);
		expect(counts.total).toBe(4);
		expect(counts.unfiled).toBe(1);
		expect(counts.byFolder.get('x')).toBe(2);
		expect(counts.byFolder.get('y')).toBe(1);
	});

	it('tidies names', () => {
		expect(cleanFolderName('  Big   vans ')).toBe('Big vans');
		expect(cleanFolderName('x'.repeat(100))).toHaveLength(MAX_FOLDER_NAME);
	});

	it('refuses empty and clashing names, but lets a folder keep its own', () => {
		expect(checkFolderName(folders, '  ').error).toBe('Give the folder a name');
		expect(checkFolderName(folders, 'vans').error).toBe('You already have a folder called "vans"');
		expect(checkFolderName(folders, 'VANS', 'x')).toEqual({ name: 'VANS', error: null });
		expect(checkFolderName(folders, 'Trucks')).toEqual({ name: 'Trucks', error: null });
	});
});

describe('names', () => {
	it('numbers copies', () => {
		expect(copyName('Van', [{ name: 'Van' }])).toBe('Van (Copy)');
		expect(copyName('Van', [{ name: 'Van' }, { name: 'Van (Copy)' }])).toBe('Van (Copy 2)');
		expect(copyName('Van', [{ name: 'Van (Copy)' }, { name: 'Van (Copy 2)' }, { name: 'van (copy 3)' }])).toBe('Van (Copy 4)');
	});

	it('finds a clash, leaving out the diagram being renamed', () => {
		const diagrams = [record('a', { name: 'Van' }), record('b', { name: 'Boat' })];
		expect(findNameClash(diagrams, ' van ')?.id).toBe('a');
		expect(findNameClash(diagrams, 'Van', 'a')).toBeNull();
		expect(findNameClash(diagrams, 'Shed')).toBeNull();
	});

	it('never reuses an untitled name', () => {
		expect(nextUntitledName([])).toBe('Untitled diagram 1');
		expect(nextUntitledName([{ name: 'Untitled diagram 2' }])).toBe('Untitled diagram 3');
		expect(nextUntitledName([{ name: 'Other' }, { name: 'Untitled diagram 2' }])).toBe('Untitled diagram 3');
	});
});

describe('old records', () => {
	it('open with no description, folder or client', () => {
		const old = record('a');
		expect(migrateRecord(old)).toEqual(old);
	});

	it('clear a field set to null', () => {
		const cleared = migrateRecord({ ...record('a', { folderId: 'x' }), folderId: null, description: '' } as unknown as DiagramRecord);
		expect('folderId' in cleared).toBe(false);
		expect('description' in cleared).toBe(false);
	});
});

describe('relative time', () => {
	const now = 1_000_000_000_000;
	it('reads naturally', () => {
		expect(relativeTime(now - 1000, now)).toBe('just now');
		expect(relativeTime(now - 5 * 60_000, now)).toMatch(/5 minutes? ago/);
		expect(relativeTime(now - 3 * 3_600_000, now)).toMatch(/3 hours? ago/);
		expect(relativeTime(now - 2 * 86_400_000, now)).toMatch(/2 days ago/);
		expect(relativeTime(now - 400 * 86_400_000, now)).toMatch(/year/);
	});
});
