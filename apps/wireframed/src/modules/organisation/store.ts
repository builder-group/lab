import { CLIENTS_STORE, getDiagram, localStore, ORGANISATION_STORE } from '@/modules/diagram/storage';

export interface Organisation {
	name: string;
	contactName: string;
	email: string;
	phone: string;
	website: string;
	/** Company registration or VAT number. */
	registrationNumber: string;
	address: string;
	/** The logo as a data URL, ready to place in a title block. */
	logo?: string;
}

export interface Client {
	id: string;
	clientName: string;
	projectName: string;
	projectInfo: string;
	jobReference: string;
	createdAt: number;
	updatedAt: number;
}

export const EMPTY_ORGANISATION: Organisation = {
	name: '',
	contactName: '',
	email: '',
	phone: '',
	website: '',
	registrationNumber: '',
	address: ''
};

export const MAX_LOGO_BYTES = 1024 * 1024;
const ORGANISATION_ID = 'organisation';

const organisationStore = localStore<Organisation & { id: string }>(ORGANISATION_STORE);
const clientStore = localStore<Client>(CLIENTS_STORE);

/** The organisation's details, or null if none have been saved. */
export async function getOrganisation(): Promise<Organisation | null> {
	const record = await organisationStore.get(ORGANISATION_ID);
	if (!record) return null;
	const { id: _id, ...organisation } = record;
	return organisation;
}

export async function saveOrganisation(organisation: Organisation): Promise<void> {
	await organisationStore.put({ ...organisation, id: ORGANISATION_ID });
}

/** Most recently changed first. */
export async function listClients(): Promise<Client[]> {
	const clients = await clientStore.all();
	return clients.sort((a, b) => b.updatedAt - a.updatedAt);
}

export function getClient(id: string): Promise<Client | null> {
	return clientStore.get(id);
}

export async function createClient(fields: Partial<Omit<Client, 'id' | 'createdAt' | 'updatedAt'>>): Promise<Client> {
	const now = Date.now();
	const client: Client = {
		clientName: '',
		projectName: '',
		projectInfo: '',
		jobReference: '',
		...fields,
		id: crypto.randomUUID(),
		createdAt: now,
		updatedAt: now
	};
	await clientStore.put(client);
	return client;
}

export async function updateClient(client: Client): Promise<void> {
	await clientStore.put({ ...client, updatedAt: Date.now() });
}

export async function deleteClient(id: string): Promise<void> {
	await clientStore.remove(id);
}

export function clientLabel(client: Pick<Client, 'clientName' | 'projectName'>): string {
	return client.clientName.trim() || client.projectName.trim() || 'Unnamed client';
}

/** The client a saved diagram belongs to, for title blocks and specifications. */
export async function getDiagramClient(diagramId: string): Promise<Client | null> {
	const record = await getDiagram(diagramId);
	return record?.clientId ? getClient(record.clientId) : null;
}
