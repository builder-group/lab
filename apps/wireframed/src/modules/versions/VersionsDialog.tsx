import { useNavigate } from '@tanstack/react-router';
import React from 'react';
import { Button, Field, inputClass } from '@/components/ui';
import { DiagramThumbnail } from '@/modules/dashboard/DiagramThumbnail';
import { createDiagram, deleteVersion, listVersions, saveVersion, type DiagramDoc, type DiagramVersion } from '@/modules/diagram';

const dateFormat = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' });

const versionTag = (version: Pick<DiagramVersion, 'number'>): string => `v${version.number}`;
const versionLabel = (version: DiagramVersion): string => version.name ?? versionTag(version);

function plural(count: number, one: string, many: string): string {
	return `${count} ${count === 1 ? one : many}`;
}

type Pending = { kind: 'preview' | 'restore' | 'fork' | 'delete'; version: DiagramVersion } | null;

function SubDialog(props: { title: string; onClose: () => void; wide?: boolean; children: React.ReactNode; dialogRef: React.RefObject<HTMLDialogElement | null> }) {
	const { title, onClose, wide, children, dialogRef } = props;
	React.useEffect(() => {
		dialogRef.current?.showModal();
	}, [dialogRef]);
	return (
		<dialog
			ref={dialogRef}
			aria-label={title}
			onClose={onClose}
			className={`bg-card text-foreground m-auto w-full rounded-lg p-6 shadow-xl backdrop:bg-black/40 ${wide ? 'max-w-4xl' : 'max-w-md'}`}
		>
			<h3 className="font-display text-lg font-semibold">{title}</h3>
			{children}
		</dialog>
	);
}

/** Named snapshots of a diagram. A version never changes, so it's always there to go back to. */
export function VersionsDialog(props: { diagramId: string; name: string; doc: DiagramDoc; onRestore: (doc: DiagramDoc) => void; onClose: () => void }) {
	const { diagramId, name, doc, onRestore, onClose } = props;
	const navigate = useNavigate();
	const dialogRef = React.useRef<HTMLDialogElement>(null);
	const subDialogRef = React.useRef<HTMLDialogElement>(null);
	const [versions, setVersions] = React.useState<DiagramVersion[] | null>(null);
	const [newName, setNewName] = React.useState('');
	const [note, setNote] = React.useState('');
	const [error, setError] = React.useState<string | null>(null);
	const [notice, setNotice] = React.useState<string | null>(null);
	const [pending, setPending] = React.useState<Pending>(null);
	const [keepCurrent, setKeepCurrent] = React.useState(true);
	const [forkName, setForkName] = React.useState('');

	const refresh = React.useCallback(() => {
		listVersions(diagramId)
			.then(setVersions)
			.catch((cause: Error) => setError(`Couldn't load versions: ${cause.message}`));
	}, [diagramId]);

	React.useEffect(() => {
		dialogRef.current?.showModal();
		refresh();
	}, [refresh]);

	const closeSub = () => subDialogRef.current?.close();

	const save = async (event: React.FormEvent) => {
		event.preventDefault();
		setError(null);
		try {
			const version = await saveVersion({ diagramId, doc, name: newName, note });
			setNewName('');
			setNote('');
			setNotice(version.name ? `Saved version "${version.name}".` : `Saved ${versionTag(version)}.`);
			refresh();
		} catch (cause) {
			setError(`Couldn't save the version: ${(cause as Error).message}`);
		}
	};

	const restore = async (version: DiagramVersion) => {
		setError(null);
		try {
			if (keepCurrent) await saveVersion({ diagramId, doc, name: `Before restoring ${versionLabel(version)}` });
			onRestore(version.doc);
			closeSub();
			dialogRef.current?.close();
		} catch (cause) {
			setError(`Couldn't restore this version: ${(cause as Error).message}`);
		}
	};

	const fork = async (version: DiagramVersion) => {
		setError(null);
		try {
			const record = await createDiagram(forkName.trim() || `${name} (${versionLabel(version)})`, version.doc);
			closeSub();
			dialogRef.current?.close();
			await navigate({ to: '/editor/$diagramId', params: { diagramId: record.id } });
		} catch (cause) {
			setError(`Couldn't open this version as a new diagram: ${(cause as Error).message}`);
		}
	};

	const remove = async (version: DiagramVersion) => {
		setError(null);
		try {
			await deleteVersion(version.id);
			setNotice(`Deleted ${versionLabel(version)}.`);
			closeSub();
			refresh();
		} catch (cause) {
			setError(`Couldn't delete this version: ${(cause as Error).message}`);
		}
	};

	return (
		<>
			<dialog
				ref={dialogRef}
				aria-labelledby="versions-title"
				onClose={onClose}
				className="bg-card text-foreground m-auto max-h-[90dvh] w-full max-w-2xl overflow-y-auto rounded-lg p-6 shadow-xl backdrop:bg-black/40"
			>
				<h2 id="versions-title" className="font-display text-xl font-semibold">
					Version history
				</h2>
				<p className="text-muted-foreground mt-1 text-sm">
					Named snapshots of "{name}". A version never changes: restore it or open it as a new diagram.
				</p>

				<form className="border-border mt-4 flex flex-col gap-2 rounded-md border p-3" onSubmit={(event) => void save(event)}>
					<Field label="Name (optional)">
						<input
							className={inputClass}
							placeholder={`Leave blank to call it v${(versions?.[0]?.number ?? 0) + 1}`}
							value={newName}
							onChange={(event) => setNewName(event.target.value)}
						/>
					</Field>
					<input aria-label="Note" className={inputClass} placeholder="What changed? (optional)" value={note} onChange={(event) => setNote(event.target.value)} />
					<div className="flex items-center justify-between gap-2">
						<p className="text-muted-foreground text-xs">Freezes a copy of the diagram as it is now.</p>
						<Button type="submit" variant="primary">
							Save version
						</Button>
					</div>
				</form>

				{error ? (
					<p role="alert" className="text-destructive mt-3 text-sm">
						{error}
					</p>
				) : null}
				{notice ? (
					<p role="status" className="mt-3 text-sm">
						{notice}
					</p>
				) : null}

				{versions?.length === 0 ? (
					<div className="mt-4 py-6 text-center">
						<p className="text-sm font-medium">No versions yet</p>
						<p className="text-muted-foreground text-sm">Save one before a round of changes, and you can always get back to exactly this.</p>
					</div>
				) : null}

				<ul className="mt-4 flex flex-col gap-2">
					{versions?.map((version) => (
						<li key={version.id} className="border-border flex flex-wrap items-start justify-between gap-2 rounded-md border p-3">
							<div className="min-w-0">
								<p className="font-medium">
									{versionLabel(version)}
									{version.name ? <span className="text-muted-foreground ml-2 text-xs">{versionTag(version)}</span> : null}
								</p>
								<p className="text-muted-foreground text-xs">
									{dateFormat.format(version.createdAt)} · {plural(version.doc.nodes.length, 'component', 'components')},{' '}
									{plural(version.doc.wires.length, 'wire', 'wires')}
								</p>
								{version.note ? <p className="mt-1 text-sm">{version.note}</p> : null}
							</div>
							<div className="flex flex-wrap gap-1.5">
								<Button onClick={() => setPending({ kind: 'preview', version })}>Preview</Button>
								<Button onClick={() => setPending({ kind: 'restore', version })}>Restore</Button>
								<Button
									onClick={() => {
										setForkName(`${name} (${versionLabel(version)})`);
										setPending({ kind: 'fork', version });
									}}
								>
									Open as new
								</Button>
								<Button variant="danger" onClick={() => setPending({ kind: 'delete', version })}>
									Delete
								</Button>
							</div>
						</li>
					))}
				</ul>

				<div className="mt-6 flex justify-end">
					<Button onClick={() => dialogRef.current?.close()}>Close</Button>
				</div>
			</dialog>

			{/* Beside the main dialog, as a close event inside it would also close it. */}
			{pending?.kind === 'preview' ? (
				<SubDialog title={`Preview of ${versionLabel(pending.version)}`} wide dialogRef={subDialogRef} onClose={() => setPending(null)}>
					<p className="text-muted-foreground mt-1 text-sm">Read-only. Nothing here changes your diagram.</p>
					<DiagramThumbnail doc={pending.version.doc} title={`Preview of ${versionLabel(pending.version)}`} className="mt-3 h-[60dvh] w-full rounded-md" />
					<div className="mt-4 flex justify-end">
						<Button onClick={closeSub}>Close preview</Button>
					</div>
				</SubDialog>
			) : null}

			{pending?.kind === 'restore' ? (
				<SubDialog title={`Restore ${versionLabel(pending.version)}?`} dialogRef={subDialogRef} onClose={() => setPending(null)}>
					<p className="text-muted-foreground mt-2 text-sm">
						The components and wires of "{name}" are replaced with this version's. Its name, client and folder stay as they are.
					</p>
					<p className="text-muted-foreground mt-2 text-sm">Close any other tab with this diagram open first, as it can write its own copy back over the restore.</p>
					<label className="mt-3 flex items-center gap-2 text-sm">
						<input type="checkbox" checked={keepCurrent} onChange={(event) => setKeepCurrent(event.target.checked)} />
						Keep the current state as a version first
					</label>
					<div className="mt-5 flex justify-end gap-2">
						<Button onClick={closeSub}>Cancel</Button>
						<Button variant="primary" onClick={() => void restore(pending.version)}>
							Restore
						</Button>
					</div>
				</SubDialog>
			) : null}

			{pending?.kind === 'fork' ? (
				<SubDialog title="Open as a new diagram" dialogRef={subDialogRef} onClose={() => setPending(null)}>
					<p className="text-muted-foreground mt-2 text-sm">
						{versionLabel(pending.version)} is copied into a new diagram. The original and this version are both left as they are.
					</p>
					<div className="mt-3">
						<Field label="New diagram name">
							<input className={inputClass} value={forkName} onChange={(event) => setForkName(event.target.value)} />
						</Field>
					</div>
					<div className="mt-5 flex justify-end gap-2">
						<Button onClick={closeSub}>Cancel</Button>
						<Button variant="primary" onClick={() => void fork(pending.version)}>
							Create diagram
						</Button>
					</div>
				</SubDialog>
			) : null}

			{pending?.kind === 'delete' ? (
				<SubDialog title={`Delete ${versionLabel(pending.version)}?`} dialogRef={subDialogRef} onClose={() => setPending(null)}>
					<p className="text-muted-foreground mt-2 text-sm">This version is deleted for good. "{name}" itself is not affected.</p>
					<div className="mt-5 flex justify-end gap-2">
						<Button onClick={closeSub}>Cancel</Button>
						<Button variant="danger" onClick={() => void remove(pending.version)}>
							Delete version
						</Button>
					</div>
				</SubDialog>
			) : null}
		</>
	);
}
