import 'fake-indexeddb/auto';
import { afterAll, describe, expect, it, vi } from 'vitest';
import {
	createDiagram,
	customPortUsage,
	deleteCustomPortType,
	deleteDiagram,
	deleteFolder,
	deleteVersion,
	duplicateDiagram,
	getDiagram,
	listCustomPortTypes,
	listDiagrams,
	listFolders,
	listVersions,
	onDiagramSavedElsewhere,
	saveCustomPortType,
	saveDiagram,
	savedElsewhereAction,
	saveFolder,
	saveVersion,
	updateDiagramDetails,
	type DiagramSaveMessage
} from './storage';
import type { DiagramDoc } from './types';

const docWith = (ids: string[]): DiagramDoc => ({ version: 1, wires: [], nodes: ids.map((id) => ({ id, data: {}, ports: [] })) as unknown as DiagramDoc['nodes'] });
const CHANNEL_NAME = 'wireframe-diagram-saves';

describe('named versions', () => {
	it('numbers upward and lists newest first, per diagram', async () => {
		const { id } = await createDiagram('Van');
		const other = await createDiagram('Boat');
		await saveVersion({ diagramId: id, doc: docWith(['a']) });
		await saveVersion({ diagramId: id, doc: docWith(['a', 'b']), name: '  Quote  ', note: ' for Sam ' });
		await saveVersion({ diagramId: other.id, doc: docWith([]) });
		const versions = await listVersions(id);
		expect(versions.map((version) => version.number)).toEqual([2, 1]);
		expect(versions[0]).toMatchObject({ name: 'Quote', note: 'for Sam' });
		expect(versions[1]).not.toHaveProperty('name');
		expect(versions[0]?.doc.nodes).toHaveLength(2);
		expect(await listVersions(other.id)).toHaveLength(1);
	});

	it('never reuses a number after a delete of an older version', async () => {
		const { id } = await createDiagram('Van');
		const first = await saveVersion({ diagramId: id, doc: docWith([]) });
		await saveVersion({ diagramId: id, doc: docWith([]) });
		await deleteVersion(first.id);
		expect((await saveVersion({ diagramId: id, doc: docWith([]) })).number).toBe(3);
	});

	it('freezes the drawing: later saves leave a version alone', async () => {
		const record = await createDiagram('Van', docWith(['a']));
		const version = await saveVersion({ diagramId: record.id, doc: record.doc });
		await saveDiagram({ ...record, doc: docWith(['a', 'b']), updatedAt: Date.now() });
		const [stored] = await listVersions(record.id);
		expect(stored?.id).toBe(version.id);
		expect(stored?.doc.nodes).toHaveLength(1);
	});

	it('runs saved versions through the same migrations as a diagram', async () => {
		const { id } = await createDiagram('Van');
		const doc = { version: 1, nodes: [], wires: [{ id: 'w', sourceNodeId: 'a', sourcePortId: 'p', targetNodeId: 'b', targetPortId: 'q', lengthM: 2 }] } as unknown as DiagramDoc;
		await saveVersion({ diagramId: id, doc });
		const [stored] = await listVersions(id);
		expect(stored?.doc.wires[0]).toMatchObject({ wireLength: 2, midpoints: [], routingMode: 'auto' });
	});

	it('goes with its diagram', async () => {
		const { id } = await createDiagram('Van');
		await saveVersion({ diagramId: id, doc: docWith([]) });
		await deleteDiagram(id);
		expect(await listVersions(id)).toEqual([]);
		expect(await getDiagram(id)).toBeNull();
	});
});

describe('folders', () => {
	it('saves, renames and lists them', async () => {
		await saveFolder({ id: 'f-list', name: 'Jobs', createdAt: 1 });
		await saveFolder({ id: 'f-list', name: 'Customers', createdAt: 1 });
		expect((await listFolders()).filter((folder) => folder.id === 'f-list').map((folder) => folder.name)).toEqual(['Customers']);
	});

	it('keeps diagrams when deleted, moving them to Unfiled', async () => {
		await saveFolder({ id: 'f-del', name: 'Old', createdAt: 1 });
		await saveFolder({ id: 'f-keep', name: 'Keep', createdAt: 1 });
		const inside = await createDiagram('Inside', docWith(['a']), { folderId: 'f-del', description: 'Stays' });
		const elsewhere = await createDiagram('Elsewhere', docWith([]), { folderId: 'f-keep' });
		await deleteFolder('f-del');
		expect((await listFolders()).map((folder) => folder.id)).not.toContain('f-del');
		const after = await getDiagram(inside.id);
		expect(after).not.toHaveProperty('folderId');
		expect(after?.description).toBe('Stays');
		expect(after?.doc.nodes).toHaveLength(1);
		expect((await getDiagram(elsewhere.id))?.folderId).toBe('f-keep');
	});

	it('copies a folder with a duplicate, and clears it when asked', async () => {
		const original = await createDiagram('Filed', docWith([]), { folderId: 'f-keep' });
		const copy = await duplicateDiagram(original);
		expect(copy.name).toBe('Filed (Copy)');
		expect(copy.folderId).toBe('f-keep');
		const cleared = await updateDiagramDetails(original.id, { folderId: null });
		expect(cleared).not.toHaveProperty('folderId');
		expect((await listDiagrams()).find((record) => record.id === original.id)).not.toHaveProperty('folderId');
	});

	it('does not let a tab saving a drawing undo a move made elsewhere', async () => {
		const record = await createDiagram('Moved', docWith([]));
		await updateDiagramDetails(record.id, { folderId: 'f-keep', description: 'From the library' });
		await saveDiagram({ ...record, name: 'Renamed', doc: docWith(['a']), updatedAt: record.updatedAt + 1 });
		expect(await getDiagram(record.id)).toMatchObject({ name: 'Renamed', folderId: 'f-keep', description: 'From the library' });
	});
});

describe('stale tabs', () => {
	const others: BroadcastChannel[] = [];
	const otherTab = () => {
		const channel = new BroadcastChannel(CHANNEL_NAME);
		others.push(channel);
		return channel;
	};
	const message = (diagramId: string, senderId = 'other-tab'): DiagramSaveMessage => ({ diagramId, updatedAt: 5, senderId });
	afterAll(() => {
		for (const channel of others) channel.close();
	});

	it('takes the other tab\'s copy with nothing unsaved, and stops to ask with edits', () => {
		expect(savedElsewhereAction('d', message('d'), false)).toBe('adopt');
		expect(savedElsewhereAction('d', message('d'), true)).toBe('warn');
	});

	it('ignores saves to other diagrams', () => {
		expect(savedElsewhereAction('d', message('e'), true)).toBe('ignore');
	});

	it('hears a save from another tab', async () => {
		const heard = vi.fn();
		const stop = onDiagramSavedElsewhere(heard);
		otherTab().postMessage(message('from-elsewhere'));
		await vi.waitFor(() => expect(heard).toHaveBeenCalledWith(message('from-elsewhere')));
		stop();
	});

	it('tells other tabs what it saves, and does not hear itself', async () => {
		const heardHere = vi.fn();
		const stop = onDiagramSavedElsewhere(heardHere);
		const heardThere: DiagramSaveMessage[] = [];
		otherTab().onmessage = (event: MessageEvent<DiagramSaveMessage>) => heardThere.push(event.data);
		const record = await createDiagram('Shared', docWith([]));
		await saveDiagram({ ...record, updatedAt: 42 });
		await vi.waitFor(() => expect(heardThere.at(-1)).toMatchObject({ diagramId: record.id, updatedAt: 42 }));
		// The tab's own channel object doesn't get its own messages; the id check covers a second one in the same tab.
		expect(heardHere).not.toHaveBeenCalled();
		stop();
	});

	it('stops listening when asked', async () => {
		const heard = vi.fn();
		onDiagramSavedElsewhere(heard)();
		const sentinel = vi.fn();
		const stop = onDiagramSavedElsewhere(sentinel);
		otherTab().postMessage(message('after-stop'));
		await vi.waitFor(() => expect(sentinel).toHaveBeenCalled());
		expect(heard).not.toHaveBeenCalled();
		stop();
	});
});

describe('custom port types', () => {
	it('counts where a type is used, and deleting one leaves the ports as they are', async () => {
		const type = { id: 'lead', name: 'Control lead', color: '#123456' };
		await saveCustomPortType(type);
		const node = { id: 'n', ports: [{ id: 'a', type: 'OPEN', side: 'left', offset: 0.5, custom: type }, { id: 'b', type: 'OPEN', side: 'left', offset: 0.5, custom: type }, { id: 'c', type: 'DC+', side: 'left', offset: 0.5 }] } as unknown as DiagramDoc['nodes'][number];
		const records = [{ doc: { version: 1, wires: [], nodes: [node] } as DiagramDoc }, { doc: { version: 1, wires: [], nodes: [] } as DiagramDoc }];
		expect(customPortUsage(records, 'lead')).toEqual({ ports: 2, diagrams: 1 });
		expect(customPortUsage(records, 'other')).toEqual({ ports: 0, diagrams: 0 });
		await deleteCustomPortType('lead');
		expect((await listCustomPortTypes()).some((candidate) => candidate.id === 'lead')).toBe(false);
		expect(customPortUsage(records, 'lead').ports).toBe(2);
	});
});
