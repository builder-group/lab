import { Button, Field, inputClass } from '@/components/ui';
import type { TitleBlock, TitleBlockField, TitleBlockPosition } from '@/modules/diagram';
import { clientLabel, useClients, type Client } from '@/modules/organisation';
import { DEFAULT_POSITION, MAX_CUSTOM_FIELDS, type TitleBlockCompany } from './title-block';

export const POSITIONS: { id: TitleBlockPosition; label: string }[] = [
	{ id: 'strip', label: 'Strip across the bottom' },
	{ id: 'bottom-right', label: 'Bottom right (industry standard)' },
	{ id: 'bottom-center', label: 'Bottom centre' },
	{ id: 'top-center', label: 'Top centre' }
];

const TEXT_FIELDS: { key: keyof TitleBlock; label: string; placeholder?: string }[] = [
	{ key: 'drawnBy', label: 'Drawn by', placeholder: 'Your initials' },
	{ key: 'checkedBy', label: 'Checked by', placeholder: 'Reviewer initials' },
	{ key: 'approvedBy', label: 'Approved by', placeholder: 'Approver initials' },
	{ key: 'drawingNumber', label: 'Drawing no.' }
];

export function TitleBlockStep(props: {
	format: string;
	titleBlock: TitleBlock;
	company: TitleBlockCompany | null;
	onChange: (titleBlock: TitleBlock) => void;
	onSkip: () => void;
	onContinue: () => void;
	onBack: () => void;
}) {
	const { format, titleBlock, company, onChange, onSkip, onContinue, onBack } = props;
	const { clients } = useClients();
	const set = (patch: Partial<TitleBlock>) => onChange({ ...titleBlock, ...patch });
	const fields = titleBlock.customFields ?? [];
	const setFields = (customFields: TitleBlockField[]) => set({ customFields });

	const chooseClient = (client: Client | undefined) => {
		if (!client) return;
		set({
			client: client.clientName,
			project: client.projectName,
			projectInfo: client.projectInfo,
			jobReference: client.jobReference
		});
	};

	return (
		<form
			onSubmit={(event) => {
				event.preventDefault();
				onContinue();
			}}
		>
			<h2 id="export-title" className="font-display text-xl font-semibold">
				Set up the title block
			</h2>
			<p className="text-muted-foreground mt-1 text-sm">For your {format.toUpperCase()} export. Your details stay with this diagram.</p>
			{company?.name ? null : (
				<p className="text-muted-foreground bg-muted mt-3 rounded-md p-2 text-xs">
					No organisation details yet, so the company part of the block will be blank. Add them in Settings.
				</p>
			)}

			<div className="mt-4 grid gap-3 sm:grid-cols-2">
				{clients.length > 0 ? (
					<div className="sm:col-span-2">
						<Field label="Saved client">
							<select
								aria-label="Saved client"
								className={inputClass}
								value=""
								onChange={(event) => chooseClient(clients.find((client) => client.id === event.target.value))}
							>
								<option value="">Choose to fill in the fields below</option>
								{clients.map((client) => (
									<option key={client.id} value={client.id}>
										{clientLabel(client)}
									</option>
								))}
							</select>
						</Field>
					</div>
				) : null}
				<Field label="Client">
					<input className={inputClass} value={titleBlock.client ?? ''} onChange={(event) => set({ client: event.target.value })} />
				</Field>
				<Field label="Project">
					<input className={inputClass} value={titleBlock.project ?? ''} onChange={(event) => set({ project: event.target.value })} />
				</Field>
				<Field label="Job reference">
					<input className={inputClass} value={titleBlock.jobReference ?? ''} onChange={(event) => set({ jobReference: event.target.value })} />
				</Field>
				<Field label="Revision">
					<input className={inputClass} value={titleBlock.revision ?? ''} onChange={(event) => set({ revision: event.target.value })} />
				</Field>
				<div className="sm:col-span-2">
					<Field label="Project info">
						<input
							className={inputClass}
							placeholder="Brief project description"
							value={titleBlock.projectInfo ?? ''}
							onChange={(event) => set({ projectInfo: event.target.value })}
						/>
					</Field>
				</div>
				<div className="sm:col-span-2">
					<Field label="Drawing title" hint="Leave blank to use the diagram's name.">
						<input className={inputClass} value={titleBlock.diagramTitle ?? ''} onChange={(event) => set({ diagramTitle: event.target.value })} />
					</Field>
				</div>
				<div className="sm:col-span-2">
					<Field label="Notes or system info">
						<input
							className={inputClass}
							placeholder="System highlights: battery, solar and so on"
							value={titleBlock.notes ?? ''}
							onChange={(event) => set({ notes: event.target.value })}
						/>
					</Field>
				</div>
			</div>

			<h3 className="mt-5 text-sm font-medium">Drawing control</h3>
			<p className="text-muted-foreground text-xs">Sign-off and reference fields. Leave any blank to leave it out.</p>
			<div className="mt-2 grid gap-3 sm:grid-cols-2">
				{TEXT_FIELDS.map(({ key, label, placeholder }) => (
					<Field key={key} label={label}>
						<input
							className={inputClass}
							{...(placeholder ? { placeholder } : {})}
							value={String(titleBlock[key] ?? '')}
							onChange={(event) => set({ [key]: event.target.value })}
						/>
					</Field>
				))}
			</div>

			<div className="mt-5 flex items-center justify-between">
				<div>
					<h3 className="text-sm font-medium">Custom fields</h3>
					<p className="text-muted-foreground text-xs">Your own labelled cells, such as Standard, Voltage or Site. Up to {MAX_CUSTOM_FIELDS}.</p>
				</div>
				<Button disabled={fields.length >= MAX_CUSTOM_FIELDS} onClick={() => setFields([...fields, { label: '', value: '' }])}>
					Add field
				</Button>
			</div>
			{fields.length === 0 ? <p className="text-muted-foreground mt-2 text-xs">No custom fields yet.</p> : null}
			<div className="mt-2 space-y-2">
				{fields.map((field, index) => (
					// eslint-disable-next-line @eslint-react/no-array-index-key -- fields have no identity, and focus only needs to survive typing
					<div key={index} className="flex items-center gap-2">
						<input
							aria-label={`Custom field ${index + 1} label`}
							placeholder="Label"
							className={inputClass}
							value={field.label}
							onChange={(event) => setFields(fields.map((other, at) => (at === index ? { ...other, label: event.target.value } : other)))}
						/>
						<input
							aria-label={`Custom field ${index + 1} value`}
							placeholder="Value"
							className={inputClass}
							value={field.value}
							onChange={(event) => setFields(fields.map((other, at) => (at === index ? { ...other, value: event.target.value } : other)))}
						/>
						<Button aria-label={`Remove custom field ${index + 1}`} onClick={() => setFields(fields.filter((_, at) => at !== index))}>
							Remove
						</Button>
					</div>
				))}
			</div>

			<div className="mt-5">
				<Field label="Title block position" hint="You can fine-tune its size on the next step.">
					<select
						className={inputClass}
						value={titleBlock.position ?? DEFAULT_POSITION}
						onChange={(event) => set({ position: event.target.value as TitleBlockPosition })}
					>
						{POSITIONS.map((position) => (
							<option key={position.id} value={position.id}>
								{position.label}
							</option>
						))}
					</select>
				</Field>
			</div>
			<label className="mt-3 flex items-center gap-2 text-sm">
				<input type="checkbox" checked={!!titleBlock.showWatermark} onChange={(event) => set({ showWatermark: event.target.checked })} />
				Show Wireframed watermark
			</label>
			<label className="mt-3 flex items-start gap-2 text-sm">
				<input
					type="checkbox"
					className="mt-0.5"
					disabled={!company?.logo}
					checked={!!titleBlock.logoWatermark && !!company?.logo}
					onChange={(event) => set({ logoWatermark: event.target.checked })}
				/>
				<span>
					Show company logo as background watermark
					<span className="text-muted-foreground block text-xs">
						{company?.logo ? 'Your logo, large and faded, behind the diagram.' : 'Add a logo in Settings to use this.'}
					</span>
				</span>
			</label>

			<div className="mt-6 flex flex-wrap justify-end gap-2">
				<Button className="mr-auto" onClick={onBack}>
					Back
				</Button>
				<Button onClick={onSkip}>Skip title block</Button>
				<Button type="submit" variant="primary">
					Continue to region selection
				</Button>
			</div>
		</form>
	);
}
