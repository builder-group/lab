import React from 'react';
import { Button } from '@/components/ui';
import { cn } from '@/lib';
import type { DiagramDoc, TitleBlock } from '@/modules/diagram';
import { RegionStep } from './RegionStep';
import { loadCompany, type DrawingFormat } from './render';
import { ScheduleStep } from './ScheduleStep';
import { SpecStep } from './SpecStep';
import type { TitleBlockCompany } from './title-block';
import { TitleBlockStep } from './TitleBlockStep';

const FORMATS: { id: DrawingFormat; label: string; blurb: string }[] = [
	{ id: 'pdf', label: 'PDF', blurb: 'Print-ready, sized to a paper sheet' },
	{ id: 'png', label: 'PNG', blurb: 'High-resolution image' },
	{ id: 'svg', label: 'SVG', blurb: 'Vector drawing for Illustrator, Inkscape and the web' },
	{ id: 'dxf', label: 'DXF', blurb: 'Vector drawing for AutoCAD and other CAD tools' }
];

type Step = 'format' | 'title' | 'region' | 'schedules' | 'spec';

/** Everything that leaves the editor: drawings, schedules and the handover document. */
export function ExportDialog(props: {
	doc: DiagramDoc;
	name: string;
	diagramId?: string;
	/** The schedules open straight on their CSV step. */
	initialStep?: 'schedules';
	/** Which documents the CSV step offers: the drawer it was opened from says. */
	offered?: ('cables' | 'protection' | 'materials')[];
	onSaveTitleBlock: (titleBlock: TitleBlock) => void;
	onNotice: (message: string) => void;
	onClose: () => void;
}) {
	const { doc, name, diagramId, onSaveTitleBlock, onNotice, onClose } = props;
	const dialogRef = React.useRef<HTMLDialogElement>(null);
	const [step, setStep] = React.useState<Step>(props.initialStep ?? 'format');
	const [format, setFormat] = React.useState<DrawingFormat>('pdf');
	const [titleBlock, setTitleBlock] = React.useState<TitleBlock>(doc.titleBlock ?? {});
	const [useTitleBlock, setUseTitleBlock] = React.useState(true);
	const [company, setCompany] = React.useState<TitleBlockCompany | null>(null);

	React.useEffect(() => {
		dialogRef.current?.showModal();
		void loadCompany().then(setCompany);
	}, []);

	// Browsers can hold a dialog's close event until the next frame, which never comes in a
	// background tab, so don't wait for it.
	const close = () => {
		dialogRef.current?.close();
		onClose();
	};

	const finish = (summary: string) => {
		if (JSON.stringify(titleBlock) !== JSON.stringify(doc.titleBlock ?? {})) onSaveTitleBlock(titleBlock);
		onNotice(summary);
		close();
	};

	const isWide = step === 'region';

	return (
		<dialog
			ref={dialogRef}
			aria-labelledby="export-title"
			onClose={onClose}
			className={cn(
				'bg-card text-foreground m-auto rounded-lg shadow-xl backdrop:bg-black/40',
				isWide ? 'h-[94dvh] max-h-none w-[96vw] max-w-none overflow-hidden' : step === 'schedules' ? 'max-h-[90dvh] w-full max-w-2xl overflow-y-auto p-6' : 'max-h-[90dvh] w-full max-w-xl overflow-y-auto p-6'
			)}
		>
			{step === 'format' ? (
				<div>
					<h2 id="export-title" className="font-display text-xl font-semibold">
						Export diagram
					</h2>
					<p className="text-muted-foreground mt-1 text-sm">Choose a format</p>
					<div className="mt-4 grid gap-2 sm:grid-cols-2">
						{FORMATS.map((option) => (
							<button
								key={option.id}
								type="button"
								className="border-border hover:bg-muted focus-visible:ring-primary rounded-md border p-3 text-left focus-visible:ring-2 focus-visible:outline-none"
								onClick={() => {
									setFormat(option.id);
									setStep('title');
								}}
							>
								<span className="block text-sm font-semibold">{option.label}</span>
								<span className="text-muted-foreground block text-xs">{option.blurb}</span>
							</button>
						))}
					</div>
					<h3 className="mt-5 text-sm font-medium">Documents</h3>
					<div className="mt-2 grid gap-2 sm:grid-cols-2">
						<button type="button" className="border-border hover:bg-muted rounded-md border p-3 text-left" onClick={() => setStep('schedules')}>
							<span className="block text-sm font-semibold">Schedules (CSV)</span>
							<span className="text-muted-foreground block text-xs">Cables, protection and bill of materials</span>
						</button>
						<button type="button" className="border-border hover:bg-muted rounded-md border p-3 text-left" onClick={() => setStep('spec')}>
							<span className="block text-sm font-semibold">System specification (PDF)</span>
							<span className="text-muted-foreground block text-xs">A technical handover document</span>
						</button>
					</div>
					<div className="mt-6 flex justify-end">
						<Button onClick={close}>Cancel</Button>
					</div>
				</div>
			) : null}
			{step === 'title' ? (
				<TitleBlockStep
					format={format}
					titleBlock={titleBlock}
					company={company}
					onChange={setTitleBlock}
					onBack={() => setStep('format')}
					onSkip={() => {
						setUseTitleBlock(false);
						setStep('region');
					}}
					onContinue={() => {
						setUseTitleBlock(true);
						setStep('region');
					}}
				/>
			) : null}
			{step === 'region' ? (
				<RegionStep
					doc={doc}
					name={name}
					format={format}
					titleBlock={useTitleBlock ? titleBlock : null}
					company={company}
					onTitleBlockChange={setTitleBlock}
					onEditTitleBlock={() => setStep('title')}
					onBack={() => setStep('title')}
					onDone={finish}
					onClose={close}
				/>
			) : null}
			{step === 'schedules' ? <ScheduleStep doc={doc} name={name} {...(props.offered ? { offered: props.offered } : {})} backLabel={props.initialStep ? 'Cancel' : 'Back'} onBack={props.initialStep ? close : () => setStep('format')} onDone={finish} /> : null}
			{step === 'spec' ? <SpecStep doc={doc} name={name} {...(diagramId ? { diagramId } : {})} company={company} onBack={() => setStep('format')} onDone={finish} /> : null}
		</dialog>
	);
}
