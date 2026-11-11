import React from 'react';
import { Button, Field, inputClass } from '@/components/ui';
import { useClients } from './hooks';
import { clientLabel, createClient, deleteClient, updateClient, type Client } from './store';

type ClientFields = Pick<Client, 'clientName' | 'projectName' | 'projectInfo' | 'jobReference'>;

const BLANK: ClientFields = { clientName: '', projectName: '', projectInfo: '', jobReference: '' };

function ClientDialog(props: { client: Client | null; onSaved: () => void; onClose: () => void }) {
	const { client, onSaved, onClose } = props;
	const dialogRef = React.useRef<HTMLDialogElement>(null);
	const [draft, setDraft] = React.useState<ClientFields>(client ?? BLANK);

	React.useEffect(() => {
		dialogRef.current?.showModal();
	}, []);

	const field = (key: keyof ClientFields, label: string, placeholder: string) => (
		<Field label={label}>
			<input
				className={inputClass}
				placeholder={placeholder}
				value={draft[key]}
				onChange={(event) => setDraft((current) => ({ ...current, [key]: event.target.value }))}
			/>
		</Field>
	);

	const save = async (event: React.FormEvent) => {
		event.preventDefault();
		await (client ? updateClient({ ...client, ...draft }) : createClient(draft));
		onSaved();
		dialogRef.current?.close();
	};

	return (
		<dialog
			ref={dialogRef}
			aria-labelledby="client-title"
			onClose={onClose}
			className="bg-card text-foreground m-auto w-full max-w-md rounded-lg p-6 shadow-xl backdrop:bg-black/40"
		>
			<h2 id="client-title" className="font-display text-xl font-semibold">
				{client ? 'Edit client' : 'Add a new client'}
			</h2>
			<p className="text-muted-foreground mt-1 text-sm">Client details are available when exporting diagrams with a title block.</p>
			<form className="mt-4 flex flex-col gap-3" onSubmit={(event) => void save(event)}>
				{field('clientName', 'Client name', 'Client name or company')}
				{field('projectName', 'Project name', 'Van conversion project')}
				{field('projectInfo', 'Project info', 'Brief description of the project')}
				{field('jobReference', 'Job or reference ID', '')}
				<div className="mt-2 flex justify-end gap-2">
					<Button onClick={() => dialogRef.current?.close()}>Cancel</Button>
					<Button type="submit" variant="primary">
						{client ? 'Update client' : 'Create client'}
					</Button>
				</div>
			</form>
		</dialog>
	);
}

/** Saved clients, to add to exported diagrams. */
export function ClientsSection() {
	const { clients, isLoading, refresh } = useClients();
	const [editing, setEditing] = React.useState<Client | 'new' | null>(null);

	const remove = async (client: Client) => {
		if (!window.confirm(`Delete "${clientLabel(client)}"? This can't be undone.`)) return;
		await deleteClient(client.id);
		refresh();
	};

	return (
		<section aria-labelledby="clients-title">
			<div className="mb-4 flex items-start justify-between gap-3">
				<div>
					<h2 id="clients-title" className="font-display text-lg font-semibold">
						Clients
					</h2>
					<p className="text-muted-foreground text-sm">Save client details to quickly add them to exported diagrams.</p>
				</div>
				<Button onClick={() => setEditing('new')}>Add client</Button>
			</div>
			{!isLoading && clients.length === 0 ? (
				<div className="border-border rounded-md border border-dashed py-8 text-center">
					<p className="text-sm font-medium">No clients yet</p>
					<p className="text-muted-foreground text-sm">Add clients to include their details in exported diagrams.</p>
				</div>
			) : null}
			<ul className="flex flex-col gap-2">
				{clients.map((client) => (
					<li key={client.id} className="border-border flex items-start justify-between gap-3 rounded-md border p-3">
						<div className="min-w-0 text-sm">
							<p className="truncate font-medium">{clientLabel(client)}</p>
							{client.projectName ? <p className="text-muted-foreground truncate">Project: {client.projectName}</p> : null}
							{client.projectInfo ? <p className="text-muted-foreground truncate">Info: {client.projectInfo}</p> : null}
							{client.jobReference ? <p className="text-muted-foreground truncate">Ref: {client.jobReference}</p> : null}
						</div>
						<div className="flex shrink-0 gap-1.5">
							<Button onClick={() => setEditing(client)}>Edit</Button>
							<Button variant="danger" onClick={() => void remove(client)}>
								Delete
							</Button>
						</div>
					</li>
				))}
			</ul>
			{editing ? <ClientDialog client={editing === 'new' ? null : editing} onSaved={refresh} onClose={() => setEditing(null)} /> : null}
		</section>
	);
}
