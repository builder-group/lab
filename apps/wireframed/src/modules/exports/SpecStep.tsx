import React from 'react';
import { Button, Field, inputClass } from '@/components/ui';
import { fileBaseName } from '@/modules/diagram/export';
import type { DiagramDoc } from '@/modules/diagram';
import { clientLabel, getDiagramClient, useClients, type Client } from '@/modules/organisation';
import { isAnnotation } from './annotations';
import { chooseSaveTarget, FILE_KINDS } from './save';
import type { TitleBlockCompany } from './title-block';

const today = (): string => new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

export function SpecStep(props: {
	doc: DiagramDoc;
	name: string;
	diagramId?: string;
	company: TitleBlockCompany | null;
	onBack: () => void;
	onDone: (summary: string) => void;
}) {
	const { doc, name, diagramId, company, onBack, onDone } = props;
	const { clients } = useClients();
	const parts = doc.nodes.filter((node) => !isAnnotation(node)).length;
	const [fields, setFields] = React.useState({
		documentTitle: `${name} system specification`,
		clientName: doc.titleBlock?.client ?? '',
		projectName: doc.titleBlock?.project ?? name,
		jobReference: doc.titleBlock?.jobReference ?? '',
		revision: doc.titleBlock?.revision ?? '',
		projectInfo: doc.titleBlock?.projectInfo ?? '',
		preparedBy: doc.titleBlock?.drawnBy ?? '',
		designerNotes: ''
	});
	const [isBuilding, setIsBuilding] = React.useState(false);
	const [error, setError] = React.useState<string | null>(null);
	const set = (key: keyof typeof fields) => (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
		setFields((current) => ({ ...current, [key]: event.target.value }));

	const applyClient = (client: Client | null | undefined) => {
		if (!client) return;
		setFields((current) => ({
			...current,
			clientName: client.clientName,
			projectName: client.projectName || current.projectName,
			projectInfo: client.projectInfo,
			jobReference: client.jobReference
		}));
	};

	React.useEffect(() => {
		if (!diagramId) return;
		void getDiagramClient(diagramId).then(applyClient).catch(() => undefined);
	}, [diagramId]);

	const build = async () => {
		setError(null);
		setIsBuilding(true);
		const kind = FILE_KINDS.pdf;
		const save = chooseSaveTarget(`${fileBaseName(name)}-specification${kind.extension}`, kind);
		try {
			const [{ buildSpecification }, { buildSpecPdf }] = await Promise.all([import('./spec'), import('./spec-pdf')]);
			const blob = await buildSpecPdf(buildSpecification(doc), {
				...fields,
				date: today(),
				organisationName: company?.name ?? '',
				contactName: company?.contactName ?? '',
				email: company?.email ?? '',
				phone: company?.phone ?? '',
				website: company?.website ?? '',
				...(company?.logo ? { logo: company.logo } : {})
			});
			const result = await save(blob);
			if (result !== 'cancelled') onDone('System specification exported.');
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : String(cause));
		} finally {
			setIsBuilding(false);
		}
	};

	return (
		<form
			onSubmit={(event) => {
				event.preventDefault();
				void build();
			}}
		>
			<h2 id="export-title" className="font-display text-xl font-semibold">
				Export system specification
			</h2>
			<p className="text-muted-foreground mt-1 text-sm">A multi-page technical PDF that sums up this system, branded with your organisation's details and ready for handover.</p>
			<p className="bg-muted mt-3 rounded-md p-2 text-xs">
				From your diagram: {parts} {parts === 1 ? 'component' : 'components'}, {doc.wires.length} {doc.wires.length === 1 ? 'connection' : 'connections'}. 8 sections will be generated.
			</p>
			{company?.name ? (
				<p className="text-muted-foreground mt-2 flex items-center gap-2 text-xs">
					{company.logo ? <img src={company.logo} alt="" className="h-6 w-6 object-contain" /> : null}
					Branded as {company.name}
				</p>
			) : (
				<p className="text-muted-foreground mt-2 text-xs">No organisation details yet, so the PDF header will be blank. Add them in Settings.</p>
			)}

			<div className="mt-4 grid gap-3 sm:grid-cols-2">
				{clients.length > 0 ? (
					<div className="sm:col-span-2">
						<Field label="Saved client">
							<select aria-label="Saved client" className={inputClass} value="" onChange={(event) => applyClient(clients.find((client) => client.id === event.target.value))}>
								<option value="">No client, or fill in below</option>
								{clients.map((client) => (
									<option key={client.id} value={client.id}>
										{clientLabel(client)}
									</option>
								))}
							</select>
						</Field>
					</div>
				) : null}
				<div className="sm:col-span-2">
					<Field label="Document title">
						<input className={inputClass} value={fields.documentTitle} onChange={set('documentTitle')} />
					</Field>
				</div>
				<Field label="Client">
					<input className={inputClass} value={fields.clientName} onChange={set('clientName')} />
				</Field>
				<Field label="Project">
					<input className={inputClass} value={fields.projectName} onChange={set('projectName')} />
				</Field>
				<Field label="Job reference">
					<input className={inputClass} value={fields.jobReference} onChange={set('jobReference')} />
				</Field>
				<Field label="Revision">
					<input className={inputClass} value={fields.revision} onChange={set('revision')} />
				</Field>
				<div className="sm:col-span-2">
					<Field label="Prepared by">
						<input className={inputClass} value={fields.preparedBy} onChange={set('preparedBy')} />
					</Field>
				</div>
				<div className="sm:col-span-2">
					<Field label="Project notes (cover page)">
						<textarea className={`${inputClass} h-16 py-1`} value={fields.projectInfo} onChange={set('projectInfo')} />
					</Field>
				</div>
				<div className="sm:col-span-2">
					<Field label="Designer notes (appendix)">
						<textarea
							className={`${inputClass} h-20 py-1`}
							placeholder="Optional: assumptions, derating decisions, future expansion notes"
							value={fields.designerNotes}
							onChange={set('designerNotes')}
						/>
					</Field>
				</div>
			</div>

			{error ? (
				<p role="alert" className="text-destructive mt-4 text-sm">
					{error}
				</p>
			) : null}
			<div className="mt-6 flex justify-end gap-2">
				<Button className="mr-auto" onClick={onBack}>
					Back
				</Button>
				<Button type="submit" variant="primary" disabled={isBuilding || parts === 0}>
					{isBuilding ? 'Generating PDF…' : 'Export PDF'}
				</Button>
			</div>
		</form>
	);
}
