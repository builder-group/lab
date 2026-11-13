import { Link, useNavigate } from '@tanstack/react-router';
import React from 'react';
import { AppHeader, Button, buttonClass, inputClass } from '@/components/ui';
import {
	createDiagram,
	deleteDiagram,
	duplicateDiagram,
	importDiagramFile,
	listDiagrams,
	listFolders,
	nextUntitledName,
	updateDiagramDetails,
	type DiagramFolder,
	type DiagramRecord
} from '@/modules/diagram';
import { loadEngine } from '@/modules/engine';
import type { SystemSpec } from '@/modules/generator/plan';
import { saveDiagramJson } from '@/modules/exports/save';
import { offerTourOnFirstDiagram } from '@/modules/tour/progress';
import { clientLabel, useClients } from '@/modules/organisation';
import { DetailsDialog } from './DetailsDialog';
import { DiagramThumbnail } from './DiagramThumbnail';
import { FolderRail } from './FolderRail';
import { ALL_DIAGRAMS, filterByFolder, relativeTime, searchDiagrams, type FolderFilter } from './folders';

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

const CardCost = React.lazy(() => import('./CardCost').then((module) => ({ default: module.CardCost })));
const CardHighlights = React.lazy(() => import('./CardHighlights').then((module) => ({ default: module.CardHighlights })));
const TemplatesDialog = React.lazy(() => import('@/modules/templates/TemplatesDialog').then((module) => ({ default: module.TemplatesDialog })));
const GenerateSystemDialog = React.lazy(() => import('@/modules/generator/GenerateSystemDialog').then((module) => ({ default: module.GenerateSystemDialog })));

function plural(count: number, one: string, many: string): string {
	return `${count} ${count === 1 ? one : many}`;
}

function DiagramCard(props: {
	record: DiagramRecord;
	folderName: string | null;
	clientName: string | null;
	folders: DiagramFolder[];
	onMove: (record: DiagramRecord, folderId: string | null) => void;
	onDetails: (record: DiagramRecord) => void;
	onDuplicate: (record: DiagramRecord) => void;
	onDelete: (record: DiagramRecord) => void;
}) {
	const { record, folderName, clientName, folders, onMove, onDetails, onDuplicate, onDelete } = props;
	return (
		<li className="border-border bg-card flex min-w-0 flex-col overflow-hidden rounded-lg border">
			<Link to="/editor/$diagramId" params={{ diagramId: record.id }} aria-label={`Open ${record.name}`} tabIndex={-1}>
				<DiagramThumbnail doc={record.doc} title={`Preview of ${record.name}`} className="h-32 w-full" />
			</Link>
			<div className="flex flex-1 flex-col p-4">
				<Link to="/editor/$diagramId" params={{ diagramId: record.id }} className="block truncate font-medium hover:underline">
					{record.name}
				</Link>
				{record.description ? <p className="text-muted-foreground mt-1 line-clamp-2 text-sm">{record.description}</p> : null}
				<p className="text-muted-foreground mt-1 flex flex-wrap gap-x-2 text-xs">
					<span>
						{plural(record.doc.nodes.length, 'component', 'components')} · {plural(record.doc.wires.length, 'wire', 'wires')}
					</span>
					<React.Suspense fallback={null}><CardCost record={record} /></React.Suspense>
				</p>
				<React.Suspense fallback={null}><CardHighlights record={record} /></React.Suspense>
				<p className="text-muted-foreground text-xs" title={dateFormat.format(record.updatedAt)}>
					Edited {relativeTime(record.updatedAt)}
				</p>
				{clientName || folderName ? (
					<div className="mt-2 flex flex-wrap gap-1">
						{clientName ? <span className="bg-secondary truncate rounded px-1.5 py-0.5 text-xs">{clientName}</span> : null}
						{folderName ? <span className="bg-muted text-muted-foreground truncate rounded px-1.5 py-0.5 text-xs">{folderName}</span> : null}
					</div>
				) : null}
				<div className="mt-auto flex flex-wrap items-center gap-1.5 pt-3">
					<Link to="/editor/$diagramId" params={{ diagramId: record.id }} className={buttonClass('secondary')}>
						Open
					</Link>
					<Button onClick={() => onDetails(record)}>Details</Button>
					<Button onClick={() => onDuplicate(record)}>Duplicate</Button>
					<Button onClick={() => void saveDiagramJson(record)}>Export</Button>
					<Button variant="danger" onClick={() => onDelete(record)}>
						Delete
					</Button>
					<select
						aria-label={`Folder for ${record.name}`}
						className={`${inputClass} mt-1`}
						value={record.folderId ?? ''}
						onChange={(event) => onMove(record, event.target.value || null)}
					>
						<option value="">No folder</option>
						{folders.map((folder) => (
							<option key={folder.id} value={folder.id}>
								{folder.name}
							</option>
						))}
					</select>
				</div>
			</div>
		</li>
	);
}

export function DashboardPage() {
	const navigate = useNavigate();
	const [diagrams, setDiagrams] = React.useState<DiagramRecord[] | null>(null);
	const [folders, setFolders] = React.useState<DiagramFolder[]>([]);
	const { clients, refresh: refreshClients } = useClients();
	const [error, setError] = React.useState<string | null>(null);
	const [search, setSearch] = React.useState('');
	const [filter, setFilter] = React.useState<FolderFilter>(ALL_DIAGRAMS);
	const [editing, setEditing] = React.useState<DiagramRecord | null>(null);
	const fileInputRef = React.useRef<HTMLInputElement>(null);
	const [isGenerating, setIsGenerating] = React.useState(false);
	const [isBrowsingTemplates, setIsBrowsingTemplates] = React.useState(false);

	const refresh = React.useCallback(() => {
		Promise.all([listDiagrams(), listFolders()])
			.then(([records, storedFolders]) => {
				setDiagrams(records);
				setFolders(storedFolders);
			})
			.catch((cause: unknown) => setError(`Couldn't read your diagrams: ${String(cause)}`));
	}, []);
	React.useEffect(refresh, [refresh]);

	const open = (id: string) => navigate({ to: '/editor/$diagramId', params: { diagramId: id } });

	const folderOf = (record: DiagramRecord) => folders.find((folder) => folder.id === record.folderId) ?? null;
	const clientOf = (record: DiagramRecord) => clients.find((client) => client.id === record.clientId) ?? null;

	const visible = React.useMemo(() => searchDiagrams(filterByFolder(diagrams ?? [], filter), search), [diagrams, filter, search]);

	const create = async () => {
		const record = await createDiagram(nextUntitledName(diagrams ?? []), undefined, filter.kind === 'folder' ? { folderId: filter.id } : {});
		await open(record.id);
	};

	const generate = async (spec: SystemSpec) => {
		await loadEngine();
		const { generateSystem } = await import('@/modules/generator/generate');
		const { doc, headline, advisories } = await generateSystem(spec);
		const record = await createDiagram(headline, advisories.length > 0 ? { ...doc, notes: advisories } : doc);
		offerTourOnFirstDiagram(record.id, await listDiagrams());
		await open(record.id);
	};

	const duplicate = async (record: DiagramRecord) => {
		await duplicateDiagram(record);
		refresh();
	};

	const remove = async (record: DiagramRecord) => {
		if (!window.confirm(`Delete "${record.name}"? This can't be undone.`)) return;
		await deleteDiagram(record.id);
		refresh();
	};

	const moveToFolder = async (record: DiagramRecord, folderId: string | null) => {
		await updateDiagramDetails(record.id, { folderId });
		refresh();
	};

	const importFile = async (file: File) => {
		setError(null);
		try {
			await loadEngine();
			const parsed = await importDiagramFile(await file.text());
			// A file from another browser can name a folder or client this one doesn't have.
			const { description, folderId, clientId } = parsed.details ?? {};
			const record = await createDiagram(parsed.name ?? file.name.replace(/\.json$/, ''), parsed.doc, {
				...(description ? { description } : {}),
				...(folderId && folders.some((folder) => folder.id === folderId) ? { folderId } : {}),
				...(clientId && clients.some((client) => client.id === clientId) ? { clientId } : {})
			});
			await open(record.id);
		} catch (cause) {
			setError(cause instanceof SyntaxError ? "This file isn't valid JSON." : (cause as Error).message);
		}
	};

	const filterHasNothing = diagrams !== null && visible.length === 0;

	return (
		<div className="min-h-full">
			<AppHeader current="dashboard" />
			<main className="mx-auto max-w-5xl px-4 py-8">
				<div className="mb-6 flex flex-wrap items-center justify-between gap-3">
					<div>
						<h1 className="font-display text-2xl font-semibold">Your diagrams</h1>
						<p className="text-muted-foreground text-sm">Saved in this browser only. Export a file to back one up.</p>
					</div>
					<div className="flex flex-wrap gap-2">
						<Button onClick={() => fileInputRef.current?.click()}>Import</Button>
						<Button onClick={() => void create()}>New diagram</Button>
						<Button onClick={() => setIsBrowsingTemplates(true)}>Browse templates</Button>
						<Button variant="primary" onClick={() => setIsGenerating(true)}>
							Generate a system
						</Button>
					</div>
					<input
						ref={fileInputRef}
						type="file"
						accept=".json,application/json"
						className="hidden"
						aria-label="Diagram file to import"
						onChange={(event) => {
							const file = event.target.files?.[0];
							event.target.value = '';
							if (file) void importFile(file);
						}}
					/>
				</div>

				{error ? (
					<p role="alert" className="text-destructive mb-4 text-sm">
						{error}
					</p>
				) : null}

				{diagrams?.length === 0 && folders.length === 0 ? (
					<div className="border-border rounded-lg border border-dashed py-16 text-center">
						<p className="font-medium">No diagrams yet</p>
						<p className="text-muted-foreground mb-4 text-sm">
							Describe your system and have it built for you, or start from a blank canvas.
						</p>
						<div className="flex justify-center gap-2">
							<Button onClick={() => void create()}>New diagram</Button>
							<Button onClick={() => setIsBrowsingTemplates(true)}>Browse templates</Button>
							<Button variant="primary" onClick={() => setIsGenerating(true)}>
								Generate a system
							</Button>
						</div>
					</div>
				) : (
					<div className="flex flex-col gap-6 md:flex-row">
						<FolderRail folders={folders} diagrams={diagrams ?? []} filter={filter} onFilter={setFilter} onChanged={refresh} />
						<div className="min-w-0 flex-1">
							<input
								type="search"
								aria-label="Search diagrams"
								placeholder="Search diagrams..."
								className={`${inputClass} mb-4 max-w-sm`}
								value={search}
								onChange={(event) => setSearch(event.target.value)}
							/>
							{filterHasNothing ? (
								<p className="text-muted-foreground py-8 text-center text-sm">{search ? 'No diagrams match your search.' : 'No diagrams here yet.'}</p>
							) : null}
							<ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
								{visible.map((record) => {
									const client = clientOf(record);
									return (
										<DiagramCard
											key={record.id}
											record={record}
											folderName={folderOf(record)?.name ?? null}
											clientName={client ? clientLabel(client) : null}
											folders={folders}
											onMove={(target, folderId) => void moveToFolder(target, folderId)}
											onDetails={setEditing}
											onDuplicate={(target) => void duplicate(target)}
											onDelete={(target) => void remove(target)}
										/>
									);
								})}
							</ul>
						</div>
					</div>
				)}
			</main>
			<React.Suspense fallback={null}>
				{isBrowsingTemplates ? <TemplatesDialog onClose={() => setIsBrowsingTemplates(false)} onOpenDiagram={(id) => void open(id)} /> : null}
				{isGenerating ? <GenerateSystemDialog onGenerate={generate} onClose={() => setIsGenerating(false)} /> : null}
			</React.Suspense>
			{editing ? (
				<DetailsDialog
					record={editing}
					diagrams={diagrams ?? []}
					folders={folders}
					onSaved={() => {
						refresh();
						refreshClients();
					}}
					onClose={() => setEditing(null)}
				/>
			) : null}
		</div>
	);
}
