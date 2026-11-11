import { migrateOldOpenBoards } from './panel';
import type { PaletteEntry } from '@/modules/catalog';
import { BOARD_COMPONENT_ID, legacyBoardDevices } from './board';
import { EMPTY_DOC, type DiagramDetails, type DiagramDoc, type DiagramFolder, type DiagramNode, type DiagramRecord, type DiagramVersion, type DiagramWire, type MaterialOverride } from './types';

// What a wire looked like saved before the engine took over routing and sizing.
type StoredWire = Partial<DiagramWire> & Pick<DiagramWire, 'id' | 'sourceNodeId' | 'sourcePortId' | 'targetNodeId' | 'targetPortId'> & {
	lengthM?: number;
	sizeMm2?: number;
	currentA?: number;
};

function migrateWire(stored: StoredWire): DiagramWire {
	const { lengthM, sizeMm2, currentA: _currentA, ...wire } = stored;
	return {
		...wire,
		midpoints: wire.midpoints ?? [],
		routingMode: wire.routingMode ?? 'auto',
		...(wire.wireLength === undefined && lengthM !== undefined ? { wireLength: lengthM } : {}),
		...(wire.wireSize === undefined && sizeMm2 !== undefined
			? { wireSize: sizeMm2, wireSizeUnit: 'mm2', isAutoSized: false }
			: {})
	};
}

/** Group, lock and stacking state must have the right type, or commands misread it. */
function migrateNode(node: DiagramNode): DiagramNode {
	const { locked, groupId, zIndex } = node.data;
	if (
		(locked === undefined || typeof locked === 'boolean') &&
		(groupId === undefined || typeof groupId === 'string') &&
		(zIndex === undefined || typeof zIndex === 'number')
	) {
		return node;
	}
	const { locked: _locked, groupId: _groupId, zIndex: _zIndex, ...data } = node.data;
	return {
		...node,
		data: {
			...data,
			...(locked ? { locked: true } : {}),
			...(typeof groupId === 'string' ? { groupId } : {}),
			...(typeof zIndex === 'number' ? { zIndex } : {})
		}
	};
}

/** Boards from before they kept a device list get one, from how they were wired. */
function fillBoardDevices(nodes: DiagramNode[], wires: StoredWire[]): DiagramNode[] {
	return nodes.map((node) =>
		node.componentId === BOARD_COMPONENT_ID && node.data['consumerUnitDevices'] === undefined
			? { ...node, data: { ...node.data, consumerUnitDevices: legacyBoardDevices(node, wires as DiagramWire[], nodes) } }
			: node
	);
}

/**
 * Older diagrams keep a bill of materials line's overrides on the parts and wires it counts, with the
 * parts looked at first. A diagram keeps one set now, so they move up on opening. A custom part's line
 * used to be called `custom:<name>`.
 */
function liftMaterialOverrides(doc: DiagramDoc): DiagramDoc {
	const lifted: Record<string, MaterialOverride> = {};
	const take = (overrides: unknown): void => {
		if (!overrides || typeof overrides !== 'object') return;
		for (const [key, override] of Object.entries(overrides as Record<string, MaterialOverride>)) lifted[key] ??= override;
	};
	const nodes = doc.nodes.map((node) => {
		if (!node.data || !('materialsOverrides' in node.data)) return node;
		const { materialsOverrides, ...data } = node.data;
		take(materialsOverrides);
		return { ...node, data };
	});
	const wires = doc.wires.map((wire) => {
		if (!('materialsOverrides' in wire)) return wire;
		const { materialsOverrides, ...rest } = wire as DiagramWire & { materialsOverrides?: unknown };
		take(materialsOverrides);
		return rest;
	});
	const own = Object.entries(doc.materialsOverrides ?? {}).map(([key, override]) => [key.startsWith('custom:') ? `component:custom|${key.slice('custom:'.length)}` : key, override] as const);
	const all = { ...lifted, ...Object.fromEntries(own) };
	const { materialsOverrides: _previous, ...rest } = doc;
	return { ...rest, nodes, wires, ...(Object.keys(all).length > 0 ? { materialsOverrides: all } : {}) };
}

/** Validation rule ids used to start with `V1-`, and an issue key starts with its rule id. */
function migrateIssueKeys(keys: string[]): string[] {
	return [...new Set(keys.map((key) => (typeof key === 'string' ? key.replace(/^V1-(?=\d)/, 'R-') : key)))];
}

export function migrateDoc(doc: DiagramDoc): DiagramDoc {
	// Null is what an older file holds for a diagram with no boards yet.
	const { boardLayout, designSession, ...rest } = liftMaterialOverrides(doc);
	return {
		...rest,
		...(Array.isArray(rest.dismissedIssueKeys) ? { dismissedIssueKeys: migrateIssueKeys(rest.dismissedIssueKeys) } : {}),
		nodes: migrateOldOpenBoards(fillBoardDevices(rest.nodes.map(migrateNode), rest.wires)),
		wires: rest.wires.map((wire) => migrateWire(wire)),
		...(boardLayout && typeof boardLayout === 'object' ? { boardLayout } : {}),
		...(designSession && typeof designSession === 'object' ? { designSession } : {})
	};
}

/** Old records have no description, folder or client. Those fields stay absent rather than empty. */
export function migrateRecord(record: DiagramRecord): DiagramRecord {
	const { description, folderId, clientId, ...rest } = record;
	return {
		...rest,
		doc: migrateDoc(record.doc),
		...(description ? { description } : {}),
		...(folderId ? { folderId } : {}),
		...(clientId ? { clientId } : {})
	};
}

const DB_NAME = 'wireframe';
const DB_VERSION = 4;
const STORE = 'diagrams';
const PARTS_STORE = 'custom-parts';
const FOLDERS_STORE = 'folders';
const VERSIONS_STORE = 'versions';
const VERSIONS_BY_DIAGRAM = 'diagramId';
const CHANNEL_NAME = 'wireframe-diagram-saves';

/** Stores other modules keep their own records in. Each record has an `id`. */
export const CLIENTS_STORE = 'clients';
export const ORGANISATION_STORE = 'organisation';
export const PRICE_BOOK_STORE = 'price-book';
export const PORT_TYPES_STORE = 'custom-port-types';

const SIMPLE_STORES = [STORE, PARTS_STORE, FOLDERS_STORE, CLIENTS_STORE, ORGANISATION_STORE, PRICE_BOOK_STORE, PORT_TYPES_STORE];

let databasePromise: Promise<IDBDatabase> | null = null;

function openDatabase(): Promise<IDBDatabase> {
	databasePromise ??= new Promise((resolve, reject) => {
		const request = indexedDB.open(DB_NAME, DB_VERSION);
		request.onupgradeneeded = () => {
			const { result } = request;
			for (const name of SIMPLE_STORES) {
				if (!result.objectStoreNames.contains(name)) result.createObjectStore(name, { keyPath: 'id' });
			}
			if (!result.objectStoreNames.contains(VERSIONS_STORE)) {
				const versions = result.createObjectStore(VERSIONS_STORE, { keyPath: 'id' });
				versions.createIndex(VERSIONS_BY_DIAGRAM, 'diagramId');
			}
		};
		request.onsuccess = () => {
			const { result } = request;
			// Another tab can only upgrade the database once this one lets go of it.
			result.onversionchange = () => {
				result.close();
				databasePromise = null;
			};
			resolve(result);
		};
		request.onerror = () => {
			databasePromise = null;
			reject(request.error ?? new Error('Could not open local storage'));
		};
	});
	return databasePromise;
}

async function withStore<T>(
	mode: IDBTransactionMode,
	run: (store: IDBObjectStore) => IDBRequest<T>,
	storeName: string = STORE
): Promise<T> {
	const database = await openDatabase();
	return new Promise((resolve, reject) => {
		const transaction = database.transaction(storeName, mode);
		const request = run(transaction.objectStore(storeName));
		transaction.oncomplete = () => resolve(request.result);
		transaction.onabort = () => reject(transaction.error ?? new Error('Local storage write was aborted'));
		transaction.onerror = () => reject(transaction.error ?? new Error('Local storage request failed'));
	});
}

/** Plain access to one store, for the modules that keep their own records here. */
export function localStore<T extends { id: string }>(storeName: string) {
	return {
		all: () => withStore<T[]>('readonly', (store) => store.getAll() as IDBRequest<T[]>, storeName),
		get: async (id: string): Promise<T | null> =>
			(await withStore<T | undefined>('readonly', (store) => store.get(id) as IDBRequest<T | undefined>, storeName)) ?? null,
		put: async (record: T): Promise<void> => {
			await withStore('readwrite', (store) => store.put(record), storeName);
		},
		putAll: async (records: T[]): Promise<void> => {
			if (records.length === 0) return;
			const database = await openDatabase();
			await new Promise<void>((resolve, reject) => {
				const transaction = database.transaction(storeName, 'readwrite');
				const store = transaction.objectStore(storeName);
				for (const record of records) store.put(record);
				transaction.oncomplete = () => resolve();
				transaction.onabort = () => reject(transaction.error ?? new Error('Local storage write was aborted'));
				transaction.onerror = () => reject(transaction.error ?? new Error('Local storage request failed'));
			});
		},
		remove: async (id: string): Promise<void> => {
			await withStore('readwrite', (store) => store.delete(id), storeName);
		}
	};
}

/** Parts saved before they could carry a classification have none, which stays absent. */
export function migrateSavedPart(part: PaletteEntry): PaletteEntry {
	return { ...part, categories: part.categories?.length ? part.categories : ['my-parts'], ports: part.ports ?? [], data: part.data ?? {} };
}

export async function listCustomParts(): Promise<PaletteEntry[]> {
	const parts = await withStore<PaletteEntry[]>('readonly', (store) => store.getAll(), PARTS_STORE);
	return parts.map(migrateSavedPart);
}

export async function saveCustomPart(part: PaletteEntry): Promise<void> {
	await withStore('readwrite', (store) => store.put(part), PARTS_STORE);
}

export async function deleteCustomPart(id: string): Promise<void> {
	await withStore('readwrite', (store) => store.delete(id), PARTS_STORE);
}

/** A port type someone made. Its wires carry no conductor, so they're never sized. */
export interface CustomPortType {
	id: string;
	name: string;
	color: string;
}

export const listCustomPortTypes = (): Promise<CustomPortType[]> => localStore<CustomPortType>(PORT_TYPES_STORE).all();
export const saveCustomPortType = (type: CustomPortType): Promise<void> => localStore<CustomPortType>(PORT_TYPES_STORE).put(type);

export const deleteCustomPortType = (id: string): Promise<void> => localStore<CustomPortType>(PORT_TYPES_STORE).remove(id);

/** How many ports, on how many saved diagrams, use a custom type. */
export function customPortUsage(records: { doc: DiagramDoc }[], id: string): { ports: number; diagrams: number } {
	let ports = 0;
	let diagrams = 0;
	for (const record of records) {
		const here = record.doc.nodes.reduce((sum, node) => sum + node.ports.filter((port) => port.custom?.id === id).length, 0);
		ports += here;
		if (here > 0) diagrams += 1;
	}
	return { ports, diagrams };
}

export async function listDiagrams(): Promise<DiagramRecord[]> {
	const records = await withStore<DiagramRecord[]>('readonly', (store) => store.getAll());
	return records.map((record) => migrateRecord(record)).sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function getDiagram(id: string): Promise<DiagramRecord | null> {
	const record = await withStore<DiagramRecord | undefined>('readonly', (store) => store.get(id));
	return record ? migrateRecord(record) : null;
}

// Tabs tell each other what they save, so one showing an older copy can warn before it overwrites.
export interface DiagramSaveMessage {
	diagramId: string;
	updatedAt: number;
	senderId: string;
}

const TAB_ID = typeof crypto === 'undefined' ? 'server' : crypto.randomUUID();
let saveChannel: BroadcastChannel | null = null;

function channel(): BroadcastChannel | null {
	if (typeof BroadcastChannel === 'undefined') return null;
	saveChannel ??= new BroadcastChannel(CHANNEL_NAME);
	return saveChannel;
}

function announceSave(record: DiagramRecord): void {
	const message: DiagramSaveMessage = { diagramId: record.id, updatedAt: record.updatedAt, senderId: TAB_ID };
	channel()?.postMessage(message);
}

/** What a tab does when another saves its diagram: with unsaved edits it stops and asks, or else it takes the copy. */
export const savedElsewhereAction = (openDiagramId: string, message: DiagramSaveMessage, hasUnsavedEdits: boolean): 'ignore' | 'warn' | 'adopt' => {
	if (message.diagramId !== openDiagramId) return 'ignore';
	return hasUnsavedEdits ? 'warn' : 'adopt';
};

/** Calls back when another tab saves a diagram. */
export function onDiagramSavedElsewhere(listener: (message: DiagramSaveMessage) => void): () => void {
	const target = channel();
	if (!target) return () => {};
	const handle = (event: MessageEvent<DiagramSaveMessage>) => {
		if (event.data.senderId !== TAB_ID) listener(event.data);
	};
	target.addEventListener('message', handle);
	return () => target.removeEventListener('message', handle);
}

/**
 * Saves a diagram's drawing and name. Its description, folder and client are edited elsewhere
 * (the library, another tab), so what's stored wins over a possibly older copy here.
 */
export async function saveDiagram(record: DiagramRecord): Promise<void> {
	const database = await openDatabase();
	await new Promise<void>((resolve, reject) => {
		const transaction = database.transaction(STORE, 'readwrite');
		const store = transaction.objectStore(STORE);
		const existing = store.get(record.id) as IDBRequest<DiagramRecord | undefined>;
		existing.onsuccess = () => {
			const { description: _description, folderId: _folderId, clientId: _clientId, ...drawing } = record;
			const stored = existing.result;
			const details = stored ? detailsOf(stored) : detailsOf(record);
			store.put({ ...drawing, ...details });
		};
		transaction.oncomplete = () => resolve();
		transaction.onabort = () => reject(transaction.error ?? new Error('Local storage write was aborted'));
		transaction.onerror = () => reject(transaction.error ?? new Error('Local storage request failed'));
	});
	announceSave(record);
}

function detailsOf(record: DiagramDetails): DiagramDetails {
	return {
		...(record.description ? { description: record.description } : {}),
		...(record.folderId ? { folderId: record.folderId } : {}),
		...(record.clientId ? { clientId: record.clientId } : {})
	};
}

/** Changes a diagram's name, description, folder or client. Null clears a field, and a missing one is left alone. */
export async function updateDiagramDetails(
	id: string,
	patch: { name?: string; description?: string | null; folderId?: string | null; clientId?: string | null }
): Promise<DiagramRecord | null> {
	const record = await getDiagram(id);
	if (!record) return null;
	const next = migrateRecord({ ...record, ...patch } as DiagramRecord);
	await withStore('readwrite', (store) => store.put(next));
	announceSave(next);
	return next;
}

export async function deleteDiagram(id: string): Promise<void> {
	const versions = await listVersions(id);
	await Promise.all(versions.map((version) => deleteVersion(version.id)));
	await withStore('readwrite', (store) => store.delete(id));
}

export async function createDiagram(name: string, doc: DiagramDoc = EMPTY_DOC, details: DiagramDetails = {}): Promise<DiagramRecord> {
	const now = Date.now();
	const record: DiagramRecord = { id: crypto.randomUUID(), name, createdAt: now, updatedAt: now, doc, ...detailsOf(details) };
	await withStore('readwrite', (store) => store.put(record));
	return record;
}

// Names -----------------------------------------------------------------------

const sameName = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The diagram already using a name, leaving out the one being renamed. */
export function findNameClash(diagrams: Pick<DiagramRecord, 'id' | 'name'>[], name: string, ownId?: string) {
	return diagrams.find((diagram) => diagram.id !== ownId && sameName(diagram.name, name)) ?? null;
}

export function copyName(name: string, diagrams: Pick<DiagramRecord, 'name'>[]): string {
	const taken = (candidate: string) => diagrams.some((diagram) => sameName(diagram.name, candidate));
	let candidate = `${name} (Copy)`;
	for (let count = 2; taken(candidate); count++) candidate = `${name} (Copy ${count})`;
	return candidate;
}

export function nextUntitledName(diagrams: Pick<DiagramRecord, 'name'>[]): string {
	const taken = (candidate: string) => diagrams.some((diagram) => sameName(diagram.name, candidate));
	let count = diagrams.length + 1;
	while (taken(`Untitled diagram ${count}`)) count += 1;
	return `Untitled diagram ${count}`;
}

export async function duplicateDiagram(record: DiagramRecord): Promise<DiagramRecord> {
	return createDiagram(copyName(record.name, await listDiagrams()), record.doc, record);
}

// Folders ---------------------------------------------------------------------

export function listFolders(): Promise<DiagramFolder[]> {
	return withStore<DiagramFolder[]>('readonly', (store) => store.getAll(), FOLDERS_STORE);
}

export async function saveFolder(folder: DiagramFolder): Promise<void> {
	await withStore('readwrite', (store) => store.put(folder), FOLDERS_STORE);
}

/** Deletes a folder. Its diagrams are kept and move back to Unfiled. */
export async function deleteFolder(id: string): Promise<void> {
	const diagrams = await listDiagrams();
	await Promise.all(
		diagrams
			.filter((diagram) => diagram.folderId === id)
			.map((diagram) => {
				const { folderId: _folderId, ...unfiled } = diagram;
				return withStore('readwrite', (store) => store.put(unfiled));
			})
	);
	await withStore('readwrite', (store) => store.delete(id), FOLDERS_STORE);
}

// Named versions --------------------------------------------------------------

export async function listVersions(diagramId: string): Promise<DiagramVersion[]> {
	const versions = await withStore<DiagramVersion[]>(
		'readonly',
		(store) => store.index(VERSIONS_BY_DIAGRAM).getAll(diagramId) as IDBRequest<DiagramVersion[]>,
		VERSIONS_STORE
	);
	return versions.map((version) => ({ ...version, doc: migrateDoc(version.doc) })).sort((a, b) => b.number - a.number);
}

/** Freezes a copy of a drawing. Numbers only go up, so a tag is never reused. */
export async function saveVersion(input: { diagramId: string; doc: DiagramDoc; name?: string; note?: string }): Promise<DiagramVersion> {
	const { diagramId, doc, name, note } = input;
	const existing = await listVersions(diagramId);
	const version: DiagramVersion = {
		id: crypto.randomUUID(),
		diagramId,
		number: (existing[0]?.number ?? 0) + 1,
		createdAt: Date.now(),
		doc,
		...(name?.trim() ? { name: name.trim() } : {}),
		...(note?.trim() ? { note: note.trim() } : {})
	};
	await withStore('readwrite', (store) => store.put(version), VERSIONS_STORE);
	return version;
}

export async function deleteVersion(id: string): Promise<void> {
	await withStore('readwrite', (store) => store.delete(id), VERSIONS_STORE);
}

// Files -----------------------------------------------------------------------

export function parseDiagramFile(text: string): { name?: string; details?: DiagramDetails; doc: DiagramDoc } {
	const parsed = JSON.parse(text) as { name?: unknown; description?: unknown; folderId?: unknown; clientId?: unknown; doc?: Partial<DiagramDoc> };
	const doc = parsed.doc;
	if (!doc || !Array.isArray(doc.nodes) || !Array.isArray(doc.wires)) {
		throw new Error("This file isn't a Wireframed diagram.");
	}
	const details: DiagramDetails = {
		...(typeof parsed.description === 'string' ? { description: parsed.description } : {}),
		...(typeof parsed.folderId === 'string' ? { folderId: parsed.folderId } : {}),
		...(typeof parsed.clientId === 'string' ? { clientId: parsed.clientId } : {})
	};
	return {
		...(typeof parsed.name === 'string' ? { name: parsed.name } : {}),
		...(Object.keys(details).length > 0 ? { details } : {}),
		doc: migrateDoc({ ...doc, version: 1, nodes: doc.nodes, wires: doc.wires })
	};
}
