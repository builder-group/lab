import React from 'react';
import { Button, CommitInput, Field, inputClass } from '@/components/ui';
import { customPortUsage, deleteCustomPortType, listCustomPortTypes, listDiagrams, refreshCustomPortType, saveCustomPortType, saveDiagram, type CustomPortType, type DiagramRecord } from '@/modules/diagram';

const count = (amount: number, word: string): string => `${amount} ${word}${amount === 1 ? '' : 's'}`;

function usageText(records: DiagramRecord[] | null, id: string): string {
	if (records === null) return 'Checking where this is used…';
	const { ports, diagrams } = customPortUsage(records, id);
	return ports === 0 ? 'Not used on any diagram.' : `Used on ${count(ports, 'port')} across ${count(diagrams, 'diagram')}.`;
}

/** Your own port types: create, rename, recolour and delete, with where each is used. */
export function CustomPortTypesSection() {
	const [types, setTypes] = React.useState<CustomPortType[]>([]);
	const [records, setRecords] = React.useState<DiagramRecord[] | null>(null);
	const [loadFailed, setLoadFailed] = React.useState(false);
	const [name, setName] = React.useState('');
	const [color, setColor] = React.useState('#d97706');
	const [deleting, setDeleting] = React.useState<CustomPortType | null>(null);
	const dialogRef = React.useRef<HTMLDialogElement>(null);

	const reload = React.useCallback(async () => {
		setTypes(await listCustomPortTypes());
		try {
			setRecords(await listDiagrams());
		} catch {
			setLoadFailed(true);
		}
	}, []);
	React.useEffect(() => {
		// The list comes from the browser's database, so it lands after the first render.
		void reload();
	}, [reload]);
	React.useEffect(() => {
		if (deleting) dialogRef.current?.showModal();
	}, [deleting]);

	/** The ports keep a copy of the type, so an edit is written to the diagrams that use it, and only those. */
	const change = async (type: CustomPortType) => {
		await saveCustomPortType(type);
		const stored = await listDiagrams();
		await Promise.all(
			stored.flatMap((record) => {
				const next = refreshCustomPortType(record.doc, type);
				return next === record.doc ? [] : [saveDiagram({ ...record, doc: next })];
			})
		);
		await reload();
	};
	const add = async (event: React.FormEvent) => {
		event.preventDefault();
		if (!name.trim()) return;
		await saveCustomPortType({ id: crypto.randomUUID(), name: name.trim(), color });
		setName('');
		await reload();
	};
	const confirmDelete = async () => {
		if (!deleting) return;
		await deleteCustomPortType(deleting.id);
		dialogRef.current?.close();
		await reload();
	};

	return (
		<section aria-labelledby="port-types-title">
			<h2 id="port-types-title" className="font-display text-lg font-semibold">
				Custom port types
			</h2>
			<p className="text-muted-foreground mb-4 text-sm">Name a terminal your hardware actually has, like a control lead or a sense wire, then reuse it on any component. Wires to a custom port aren't auto-sized.</p>
			<form className="mb-4 flex flex-wrap items-end gap-2" onSubmit={(event) => void add(event)}>
				<div className="min-w-48 flex-1">
					<Field label="Name">
						<input className={inputClass} placeholder="e.g. Ign. control" value={name} onChange={(event) => setName(event.target.value)} />
					</Field>
				</div>
				<Field label="Colour">
					<input type="color" aria-label="Port colour" className="border-border h-8 w-12 cursor-pointer rounded border bg-transparent" value={color} onChange={(event) => setColor(event.target.value)} />
				</Field>
				<Button type="submit" variant="primary" disabled={!name.trim()}>
					Add
				</Button>
			</form>
			{types.length === 0 ? <p className="text-muted-foreground border-border rounded-md border border-dashed py-8 text-center text-sm">No port types yet. Add one above and it'll appear in the port picker on every diagram.</p> : null}
			<ul className="space-y-2">
				{types.map((type) => (
					<li key={type.id} className="border-border flex flex-wrap items-center gap-2 rounded-md border p-2 text-sm">
						<input type="color" aria-label={`${type.name} colour`} title="Recolours every port already using this type" className="border-border h-7 w-9 shrink-0 cursor-pointer rounded border bg-transparent" value={type.color} onChange={(event) => void change({ ...type, color: event.target.value })} />
						<div className="min-w-40 flex-1">
							<CommitInput aria-label={`${type.name} name`} value={type.name} onCommit={(next) => (next.trim() ? void change({ ...type, name: next.trim() }) : undefined)} />
						</div>
						<span className="text-muted-foreground text-xs">{loadFailed ? "Couldn't check where this is used." : usageText(records, type.id)}</span>
						<Button variant="ghost" aria-label={`Delete ${type.name}`} onClick={() => setDeleting(type)}>
							Delete
						</Button>
					</li>
				))}
			</ul>
			{deleting ? (
				<dialog ref={dialogRef} onClose={() => setDeleting(null)} className="bg-card text-foreground m-auto w-full max-w-md rounded-lg p-5 shadow-xl backdrop:bg-black/40">
					<h3 className="font-display text-base font-semibold">Delete “{deleting.name}”?</h3>
					<p className="text-muted-foreground mt-2 text-sm">Diagrams are unaffected either way. Ports already using this type keep their name and colour. They just stop updating when you edit the type. It disappears from the port picker.</p>
					<p className="text-muted-foreground mt-2 text-sm">{loadFailed ? "Couldn't check where this is used." : usageText(records, deleting.id)}</p>
					<div className="mt-5 flex justify-end gap-2">
						<Button onClick={() => dialogRef.current?.close()}>Cancel</Button>
						<Button variant="danger" onClick={() => void confirmDelete()}>
							Delete
						</Button>
					</div>
				</dialog>
			) : null}
		</section>
	);
}
