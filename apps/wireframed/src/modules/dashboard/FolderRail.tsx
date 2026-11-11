import React from 'react';
import { Button, inputClass } from '@/components/ui';
import { cn } from '@/lib';
import { deleteFolder, saveFolder, type DiagramFolder, type DiagramRecord } from '@/modules/diagram';
import { checkFolderName, folderCounts, MAX_FOLDER_NAME, type FolderFilter } from './folders';

function RailButton(props: { label: string; count: number; isActive: boolean; onClick: () => void }) {
	const { label, count, isActive, onClick } = props;
	return (
		<button
			type="button"
			aria-current={isActive ? 'true' : undefined}
			onClick={onClick}
			className={cn(
				'flex min-w-0 flex-1 items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-sm',
				isActive ? 'bg-secondary font-medium' : 'hover:bg-muted'
			)}
		>
			<span className="truncate">{label}</span>
			<span className="text-muted-foreground text-xs">{count}</span>
		</button>
	);
}

function NameForm(props: { initial: string; submitLabel: string; validate: (name: string) => string | null; onSubmit: (name: string) => Promise<void>; onCancel: () => void }) {
	const { initial, submitLabel, validate, onSubmit, onCancel } = props;
	const [name, setName] = React.useState(initial);
	const [error, setError] = React.useState<string | null>(null);
	return (
		<form
			className="flex flex-col gap-1.5 px-1 py-1"
			onSubmit={(event) => {
				event.preventDefault();
				const problem = validate(name);
				setError(problem);
				if (!problem) void onSubmit(name);
			}}
		>
			<input
				aria-label="Folder name"
				placeholder="Folder name"
				maxLength={MAX_FOLDER_NAME}
				autoFocus
				className={inputClass}
				value={name}
				onChange={(event) => setName(event.target.value)}
				onKeyDown={(event) => {
					if (event.key === 'Escape') onCancel();
				}}
			/>
			{error ? <p className="text-destructive text-xs">{error}</p> : null}
			<div className="flex gap-1">
				<Button type="submit" variant="primary">
					{submitLabel}
				</Button>
				<Button onClick={onCancel}>Cancel</Button>
			</div>
		</form>
	);
}

/** Sorts diagrams into folders. Deleting a folder keeps its diagrams, which go back to Unfiled. */
export function FolderRail(props: { folders: DiagramFolder[]; diagrams: DiagramRecord[]; filter: FolderFilter; onFilter: (filter: FolderFilter) => void; onChanged: () => void }) {
	const { folders, diagrams, filter, onFilter, onChanged } = props;
	const counts = folderCounts(diagrams);
	const [isCreating, setIsCreating] = React.useState(false);
	const [renamingId, setRenamingId] = React.useState<string | null>(null);
	const [deleting, setDeleting] = React.useState<DiagramFolder | null>(null);
	const deleteRef = React.useRef<HTMLDialogElement>(null);
	const sorted = [...folders].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));

	React.useEffect(() => {
		if (deleting) deleteRef.current?.showModal();
	}, [deleting]);

	const create = async (name: string) => {
		const checked = checkFolderName(folders, name);
		if (!checked.name) return;
		const folder: DiagramFolder = { id: crypto.randomUUID(), name: checked.name, createdAt: Date.now() };
		await saveFolder(folder);
		setIsCreating(false);
		onChanged();
		onFilter({ kind: 'folder', id: folder.id });
	};

	const rename = async (folder: DiagramFolder, name: string) => {
		const checked = checkFolderName(folders, name, folder.id);
		if (!checked.name) return;
		await saveFolder({ ...folder, name: checked.name });
		setRenamingId(null);
		onChanged();
	};

	const confirmDelete = async () => {
		if (!deleting) return;
		await deleteFolder(deleting.id);
		if (filter.kind === 'folder' && filter.id === deleting.id) onFilter({ kind: 'all' });
		deleteRef.current?.close();
		onChanged();
	};

	const deletingCount = deleting ? (counts.byFolder.get(deleting.id) ?? 0) : 0;

	return (
		<nav aria-label="Folders" className="w-full shrink-0 md:w-56">
			<div className="flex flex-col gap-0.5">
				<RailButton label="All diagrams" count={counts.total} isActive={filter.kind === 'all'} onClick={() => onFilter({ kind: 'all' })} />
				<RailButton label="Unfiled" count={counts.unfiled} isActive={filter.kind === 'unfiled'} onClick={() => onFilter({ kind: 'unfiled' })} />
			</div>
			<div className="mt-4 mb-1 flex items-center justify-between px-2">
				<h2 className="text-muted-foreground text-xs font-medium">Folders</h2>
				<button type="button" className="text-primary text-xs font-medium hover:underline" onClick={() => setIsCreating(true)}>
					New folder
				</button>
			</div>
			{isCreating ? (
				<NameForm
					initial=""
					submitLabel="Create"
					validate={(name) => checkFolderName(folders, name).error}
					onSubmit={create}
					onCancel={() => setIsCreating(false)}
				/>
			) : null}
			{sorted.length === 0 && !isCreating ? (
				<p className="text-muted-foreground px-2 text-xs">Group your diagrams into folders to find them faster.</p>
			) : null}
			<ul className="flex flex-col gap-0.5">
				{sorted.map((folder) =>
					renamingId === folder.id ? (
						<li key={folder.id}>
							<NameForm
								initial={folder.name}
								submitLabel="Rename"
								validate={(name) => checkFolderName(folders, name, folder.id).error}
								onSubmit={(name) => rename(folder, name)}
								onCancel={() => setRenamingId(null)}
							/>
						</li>
					) : (
						<li key={folder.id} className="group flex items-center gap-1">
							<RailButton
								label={folder.name}
								count={counts.byFolder.get(folder.id) ?? 0}
								isActive={filter.kind === 'folder' && filter.id === folder.id}
								onClick={() => onFilter({ kind: 'folder', id: folder.id })}
							/>
							<button
								type="button"
								aria-label={`Rename ${folder.name}`}
								className="text-muted-foreground hover:text-foreground rounded px-1 text-xs focus-visible:opacity-100 md:opacity-0 md:group-hover:opacity-100"
								onClick={() => setRenamingId(folder.id)}
							>
								Rename
							</button>
							<button
								type="button"
								aria-label={`Delete ${folder.name}`}
								className="text-muted-foreground hover:text-destructive rounded px-1 text-xs focus-visible:opacity-100 md:opacity-0 md:group-hover:opacity-100"
								onClick={() => setDeleting(folder)}
							>
								Delete
							</button>
						</li>
					)
				)}
			</ul>
			{deleting ? (
				<dialog
					ref={deleteRef}
					aria-labelledby="delete-folder-title"
					onClose={() => setDeleting(null)}
					className="bg-card text-foreground m-auto w-full max-w-sm rounded-lg p-6 shadow-xl backdrop:bg-black/40"
				>
					<h2 id="delete-folder-title" className="font-display text-lg font-semibold">
						Delete the folder "{deleting.name}"?
					</h2>
					<p className="text-muted-foreground mt-2 text-sm">
						{deletingCount === 0
							? 'The folder is empty. Nothing else changes.'
							: deletingCount === 1
								? 'The 1 diagram in it is not deleted. It moves back to Unfiled.'
								: `The ${deletingCount} diagrams in it are not deleted. They move back to Unfiled.`}
					</p>
					<div className="mt-5 flex justify-end gap-2">
						<Button onClick={() => deleteRef.current?.close()}>Cancel</Button>
						<Button variant="danger" onClick={() => void confirmDelete()}>
							Delete folder
						</Button>
					</div>
				</dialog>
			) : null}
		</nav>
	);
}
