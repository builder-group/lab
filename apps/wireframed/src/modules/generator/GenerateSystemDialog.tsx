import React from 'react';
import { Button, Field, inputClass } from '@/components/ui';
import { STANDARD_IDS, tables, type StandardId } from '@/modules/electrical';
import { loadEngine, useEngineStatus } from '@/modules/engine';
import { listPartChoices, loadDesignBrands, type PartChoices } from './generate';
import type { SystemSpec } from './plan';
import { ComparePartsDialog } from './questions/ComparePartsDialog';
import { withPin } from './questions/design';

const LOAD_SETS: { value: SystemSpec['loads']; label: string }[] = [
	{ value: 'none', label: 'None, I will add my own' },
	{ value: 'light', label: 'Light: lights and USB' },
	{ value: 'typical', label: 'Typical: plus fridge and water pump' },
	{ value: 'heavy', label: 'Heavy: plus fan and extra lights' }
];

const titleCase = (value: string): string => value.replace(/^./, (letter) => letter.toUpperCase());

/** Lets someone swap the parts the engine would pick. Each list only offers what suits this system. */
function PartChoicesButton(props: { spec: SystemSpec; pins: SystemSpec['pins']; onChange: (pins: SystemSpec['pins']) => void }) {
	const { spec, pins, onChange } = props;
	const [choices, setChoices] = React.useState<PartChoices | null>(null);
	const [error, setError] = React.useState<string | null>(null);
	const [isOpen, setIsOpen] = React.useState(false);
	const specKey = JSON.stringify({ ...spec, pins: undefined });

	React.useEffect(() => {
		let isCurrent = true;
		setChoices(null);
		listPartChoices(JSON.parse(specKey) as SystemSpec)
			.then((found) => {
				if (isCurrent) {
					setError(null);
					setChoices(found);
				}
			})
			.catch((cause: Error) => {
				if (isCurrent) setError(cause.message);
			});
		return () => {
			isCurrent = false;
		};
	}, [specKey]);

	if (error) return <p className="text-muted-foreground text-xs">{error}</p>;
	if (!choices) return <p className="text-muted-foreground text-xs">Working out what fits…</p>;
	const count = Object.keys(pins ?? {}).length;
	return (
		<div className="flex items-center gap-2">
			<Button onClick={() => setIsOpen(true)}>Compare all parts</Button>
			{count > 0 ? <span className="text-muted-foreground text-xs">{count === 1 ? '1 part chosen' : `${count} parts chosen`}</span> : null}
			{isOpen ? (
				<ComparePartsDialog
					brand={spec.brand}
					pins={pins ?? {}}
					fitted={choices.fitted}
					entries={choices.entries}
					catalogue={choices.catalogue}
					design={null}
					doneLabel="Use these parts"
					onPin={(role, part, combo) => onChange(withPin(pins ?? {}, role, part, combo))}
					onClearPins={() => onChange({})}
					onClose={() => setIsOpen(false)}
				/>
			) : null}
		</div>
	);
}

export function GenerateSystemDialog(props: {
	onGenerate: (spec: SystemSpec) => Promise<void>;
	onClose: () => void;
	/** In the editor: what's on the canvas gets replaced, and the diagram's own standard is the starting point. */
	canvasHasContent?: boolean;
	defaultStandard?: StandardId;
	defaultVoltage?: number;
}) {
	const { onGenerate, onClose, canvasHasContent = false, defaultStandard = 'iec', defaultVoltage = 12 } = props;
	const engine = useEngineStatus();
	const dialogRef = React.useRef<HTMLDialogElement>(null);
	const [brands, setBrands] = React.useState<string[]>(['generic']);
	const [voltage, setVoltage] = React.useState<SystemSpec['systemVoltage']>(defaultVoltage === 24 || defaultVoltage === 48 ? defaultVoltage : 12);
	const [chemistry, setChemistry] = React.useState<SystemSpec['chemistry']>('lithium');
	const [capacity, setCapacity] = React.useState('200');
	const [inverter, setInverter] = React.useState('2000');
	const [solar, setSolar] = React.useState('400');
	const [alternator, setAlternator] = React.useState(true);
	const [shore, setShore] = React.useState(true);
	const [monitoring, setMonitoring] = React.useState(true);
	const [loads, setLoads] = React.useState<SystemSpec['loads']>('typical');
	const [brand, setBrand] = React.useState('generic');
	const [standard, setStandard] = React.useState<StandardId>(defaultStandard);
	const [mains, setMains] = React.useState<230 | 120>(tables.standards[defaultStandard].defaultAcVoltage === 120 ? 120 : 230);
	const [pins, setPins] = React.useState<SystemSpec['pins']>({});
	const [showParts, setShowParts] = React.useState(false);
	const [isBuilding, setIsBuilding] = React.useState(false);
	const [error, setError] = React.useState<string | null>(null);

	React.useEffect(() => {
		dialogRef.current?.showModal();
		void loadEngine().catch(() => undefined);
		loadDesignBrands()
			.then(setBrands)
			.catch(() => setBrands(['generic']));
	}, []);

	const capacityAh = Number(capacity);
	const inverterW = inverter.trim() === '' ? 0 : Number(inverter);
	const solarW = solar.trim() === '' ? 0 : Number(solar);
	const isValid = Number.isFinite(capacityAh) && capacityAh > 0 && Number.isFinite(inverterW) && inverterW >= 0 && Number.isFinite(solarW) && solarW >= 0;
	const needsMains = inverterW > 0 || shore;
	const canBuild = engine.state === 'ready' && isValid && !isBuilding;

	const spec: SystemSpec = {
		systemVoltage: voltage,
		chemistry,
		capacityAh,
		...(inverterW > 0 ? { inverterW } : {}),
		...(solarW > 0 ? { solarW } : {}),
		alternator,
		shore,
		loads,
		brand,
		standard,
		monitoring,
		...(needsMains ? { acVoltage: mains } : {})
	};

	const submit = async (event: React.FormEvent) => {
		event.preventDefault();
		if (!canBuild) return;
		setError(null);
		setIsBuilding(true);
		try {
			await onGenerate({ ...spec, ...(pins && Object.keys(pins).length > 0 ? { pins } : {}) });
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : String(cause));
			setIsBuilding(false);
		}
	};

	return (
		<dialog
			ref={dialogRef}
			aria-labelledby="generate-title"
			onClose={onClose}
			className="bg-card text-foreground m-auto max-h-[92dvh] w-full max-w-xl overflow-y-auto rounded-lg p-6 shadow-xl backdrop:bg-black/40"
		>
			<form onSubmit={(event) => void submit(event)}>
				<h2 id="generate-title" className="font-display text-xl font-semibold">
					Build entire system
				</h2>
				<p className="text-muted-foreground mt-1 mb-5 text-sm">
					Pick the essentials and Wireframed builds the whole system: parts, wiring, fuses and cable sizes. You can change anything afterwards.
				</p>

				<div className="grid gap-3 sm:grid-cols-2">
					<Field label="System voltage">
						<select className={inputClass} value={voltage} onChange={(event) => setVoltage(Number(event.target.value) as SystemSpec['systemVoltage'])}>
							<option value={12}>12 V</option>
							<option value={24}>24 V</option>
							<option value={48}>48 V</option>
						</select>
					</Field>
					<Field label="Brand" hint="Parts it doesn't make come out generic">
						<select className={`${inputClass} capitalize`} value={brand} onChange={(event) => setBrand(event.target.value)}>
							{brands.map((option) => (
								<option key={option} value={option}>
									{titleCase(option)}
								</option>
							))}
						</select>
					</Field>
					<Field label="Battery">
						<select
							className={inputClass}
							value={chemistry}
							onChange={(event) => {
								const next = event.target.value as SystemSpec['chemistry'];
								setChemistry(next);
								setMonitoring(next === 'lithium');
							}}
						>
							<option value="lithium">Lithium (LiFePO₄)</option>
							<option value="agm">AGM</option>
						</select>
					</Field>
					<Field label="Bank capacity (Ah)">
						<input type="number" min="1" required className={inputClass} value={capacity} onChange={(event) => setCapacity(event.target.value)} />
					</Field>
					<Field label="Inverter (W, blank for none)">
						<input type="number" min="0" className={inputClass} value={inverter} onChange={(event) => setInverter(event.target.value)} />
					</Field>
					<Field label="Solar (W, blank for none)">
						<input type="number" min="0" className={inputClass} value={solar} onChange={(event) => setSolar(event.target.value)} />
					</Field>
					<Field label="DC loads">
						<select className={inputClass} value={loads} onChange={(event) => setLoads(event.target.value as SystemSpec['loads'])}>
							{LOAD_SETS.map((option) => (
								<option key={option.value} value={option.value}>
									{option.label}
								</option>
							))}
						</select>
					</Field>
					<Field label="Standard">
						<select
							className={inputClass}
							value={standard}
							onChange={(event) => {
								const next = event.target.value as StandardId;
								setStandard(next);
								setMains(tables.standards[next].defaultAcVoltage === 120 ? 120 : 230);
							}}
						>
							{STANDARD_IDS.map((id) => (
								<option key={id} value={id}>
									{tables.standards[id].label}
								</option>
							))}
						</select>
					</Field>
					{needsMains ? (
						<Field label="Mains voltage">
							<select className={inputClass} value={mains} onChange={(event) => setMains(Number(event.target.value) as 230 | 120)}>
								<option value={230}>230 V</option>
								<option value={120}>120 V</option>
							</select>
						</Field>
					) : null}
				</div>

				<fieldset className="mt-4 space-y-2 text-sm">
					<label className="flex items-center justify-between gap-2">
						Alternator charging (DC-DC charger)
						<input type="checkbox" checked={alternator} onChange={(event) => setAlternator(event.target.checked)} />
					</label>
					<label className="flex items-center justify-between gap-2">
						Shore power
						<input type="checkbox" checked={shore} onChange={(event) => setShore(event.target.checked)} />
					</label>
					<label className="flex items-center justify-between gap-2">
						Battery monitor (shunt and display)
						<input type="checkbox" checked={monitoring} onChange={(event) => setMonitoring(event.target.checked)} />
					</label>
				</fieldset>

				<details className="mt-4 text-sm" open={showParts} onToggle={(event) => setShowParts(event.currentTarget.open)}>
					<summary className="cursor-pointer font-medium">Choose parts</summary>
					<p className="text-muted-foreground mt-1 mb-2 text-xs">Wireframed picks what fits best. Pick your own here, and it's used if it suits this system.</p>
					{showParts && isValid && engine.state === 'ready' ? <PartChoicesButton spec={spec} pins={pins} onChange={setPins} /> : null}
				</details>

				{engine.state === 'error' ? (
					<p role="alert" className="text-destructive mt-4 text-sm">
						The engine couldn't start: {engine.message}
					</p>
				) : null}
				{error ? (
					<p role="alert" className="text-destructive mt-4 text-sm">
						{error}
					</p>
				) : null}

				<div className="mt-6 flex items-center justify-end gap-2">
					{canvasHasContent ? <p className="text-muted-foreground mr-auto text-xs">This replaces what is on the canvas.</p> : null}
					<Button onClick={() => dialogRef.current?.close()}>Cancel</Button>
					<Button type="submit" variant="primary" disabled={!canBuild}>
						{isBuilding ? 'Building…' : 'Build'}
					</Button>
				</div>
			</form>
		</dialog>
	);
}
