import React from 'react';
import { Button, Field, inputClass } from '@/components/ui';
import { findNameClash, updateDiagramDetails, type DiagramFolder, type DiagramRecord } from '@/modules/diagram';
import { clientLabel, createClient, useClients } from '@/modules/organisation';

const NEW_CLIENT = '__new__';

/** A diagram's name, description, folder and client. */
export function DetailsDialog(props: { record: DiagramRecord; diagrams: DiagramRecord[]; folders: DiagramFolder[]; onSaved: () => void; onClose: () => void }) {
	const { record, diagrams, folders, onSaved, onClose } = props;
	const dialogRef = React.useRef<HTMLDialogElement>(null);
	const { clients } = useClients();
	const [name, setName] = React.useState(record.name);
	const [description, setDescription] = React.useState(record.description ?? '');
	const [folderId, setFolderId] = React.useState(record.folderId ?? '');
	const [clientId, setClientId] = React.useState(record.clientId ?? '');
	const [newClientName, setNewClientName] = React.useState('');
	const [newProjectName, setNewProjectName] = React.useState('');
	const [error, setError] = React.useState<string | null>(null);

	React.useEffect(() => {
		dialogRef.current?.showModal();
	}, []);

	const save = async (event: React.FormEvent) => {
		event.preventDefault();
		const trimmed = name.trim();
		if (!trimmed) {
			setError('Give the diagram a name.');
			return;
		}
		if (findNameClash(diagrams, trimmed, record.id)) {
			setError(`You already have a diagram called "${trimmed}". Choose a different name.`);
			return;
		}
		try {
			const chosenClient =
				clientId === NEW_CLIENT ? (await createClient({ clientName: newClientName.trim(), projectName: newProjectName.trim() })).id : clientId;
			await updateDiagramDetails(record.id, {
				name: trimmed,
				description: description.trim() || null,
				folderId: folderId || null,
				clientId: chosenClient || null
			});
			onSaved();
			dialogRef.current?.close();
		} catch (cause) {
			setError(`Couldn't save: ${(cause as Error).message}`);
		}
	};

	return (
		<dialog
			ref={dialogRef}
			aria-labelledby="details-title"
			onClose={onClose}
			className="bg-card text-foreground m-auto w-full max-w-md rounded-lg p-6 shadow-xl backdrop:bg-black/40"
		>
			<h2 id="details-title" className="font-display text-xl font-semibold">
				Diagram details
			</h2>
			<form className="mt-4 flex flex-col gap-3" onSubmit={(event) => void save(event)}>
				<Field label="Name">
					<input className={inputClass} value={name} onChange={(event) => setName(event.target.value)} />
				</Field>
				<Field label="Description (optional)">
					<textarea
						className={`${inputClass} h-20 py-1`}
						placeholder="200Ah LiFePO4 with 400W solar..."
						value={description}
						onChange={(event) => setDescription(event.target.value)}
					/>
				</Field>
				<Field label="Folder (optional)">
					<select className={inputClass} value={folderId} onChange={(event) => setFolderId(event.target.value)}>
						<option value="">No folder</option>
						{folders.map((folder) => (
							<option key={folder.id} value={folder.id}>
								{folder.name}
							</option>
						))}
					</select>
				</Field>
				<Field label="Client (optional)">
					<select className={inputClass} value={clientId} onChange={(event) => setClientId(event.target.value)}>
						<option value="">No client</option>
						{clients.map((client) => (
							<option key={client.id} value={client.id}>
								{clientLabel(client)}
							</option>
						))}
						<option value={NEW_CLIENT}>Add a new client…</option>
					</select>
				</Field>
				{clientId === NEW_CLIENT ? (
					<div className="grid grid-cols-2 gap-2">
						<Field label="Client name">
							<input
								className={inputClass}
								placeholder="Client name or company"
								value={newClientName}
								onChange={(event) => setNewClientName(event.target.value)}
							/>
						</Field>
						<Field label="Project name">
							<input
								className={inputClass}
								placeholder="Van conversion project"
								value={newProjectName}
								onChange={(event) => setNewProjectName(event.target.value)}
							/>
						</Field>
					</div>
				) : null}
				{error ? (
					<p role="alert" className="text-destructive text-sm">
						{error}
					</p>
				) : null}
				<div className="mt-2 flex justify-end gap-2">
					<Button onClick={() => dialogRef.current?.close()}>Cancel</Button>
					<Button type="submit" variant="primary">
						Save
					</Button>
				</div>
			</form>
		</dialog>
	);
}
