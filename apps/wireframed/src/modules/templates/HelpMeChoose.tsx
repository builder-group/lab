import React from 'react';
import { Button } from '@/components/ui';
import { cn } from '@/lib';
import { TEMPLATES, WIZARD_COPY, type ChargingSource, type StarterTemplate } from './catalog';
import { recommendTemplates, type WizardAnswers } from './wizard';

const text = (key: string): string => WIZARD_COPY[key] ?? key;
const NO_ANSWERS: WizardAnswers = { usage: null, budget: null, charging: [], acPower: null };

interface Step {
	field: 'usage' | 'budget' | 'charging' | 'acPower';
	prefix: string;
	options: string[];
}

const STEPS: Step[] = [
	{ field: 'usage', prefix: 'wizard.usage', options: ['weekend', 'extended', 'fulltime'] },
	{ field: 'budget', prefix: 'wizard.budget', options: ['cheap', 'value', 'premium'] },
	{ field: 'charging', prefix: 'wizard.charging', options: ['solar', 'alternator', 'shore'] },
	{ field: 'acPower', prefix: 'wizard.ac', options: ['yes', 'no', 'unsure'] }
];

function Option(props: { label: string; detail: string; selected: boolean; onClick: () => void }) {
	const { label, detail, selected, onClick } = props;
	return (
		<button
			type="button"
			aria-pressed={selected}
			onClick={onClick}
			className={cn('flex w-full items-center gap-4 rounded-md border p-3 text-left', selected ? 'border-primary bg-secondary' : 'border-border hover:bg-muted')}
		>
			<span className="min-w-0 flex-1">
				<span className="block text-sm font-medium">{label}</span>
				<span className="text-muted-foreground block text-xs">{detail}</span>
			</span>
			{selected ? <span className="text-primary shrink-0 text-xs font-medium">{text('wizard.selected')}</span> : null}
		</button>
	);
}

function Results(props: { answers: WizardAnswers; onUse: (template: StarterTemplate, brand: string | null) => void; onStartOver: () => void }) {
	const { answers, onUse, onStartOver } = props;
	const results = React.useMemo(() => recommendTemplates(answers, TEMPLATES), [answers]);
	const [brands, setBrands] = React.useState<Record<string, string>>({});
	return (
		<div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
			<div className="text-center">
				<h3 className="font-display text-lg font-semibold">{text('wizard.results.title')}</h3>
				<p className="text-muted-foreground text-sm">{text('wizard.results.subtitle')}</p>
			</div>
			<ol className="grid gap-3 md:grid-cols-3">
				{results.map(({ template, matchReasons }, index) => {
					const brand = brands[template.id] ?? template.variants[0]?.brand ?? null;
					return (
						<li key={template.id} className="border-border flex flex-col rounded-md border p-3">
							{index === 0 ? <p className="text-primary mb-1 text-xs font-medium">{text('wizard.bestMatch')}</p> : null}
							<h4 className="text-sm font-medium">{template.name}</h4>
							<p className="text-muted-foreground mb-2 text-xs">{template.shortDescription}</p>
							<p className="text-primary mb-3 text-xs">{matchReasons.map(text).join(' · ')}</p>
							<div className="mt-auto">
								{template.variants.length > 0 ? (
									<div role="group" aria-label={`Version of ${template.name}`} className="mb-3 flex flex-wrap gap-1.5">
										{template.variants.map((variant) => (
											<button
												key={variant.brand}
												type="button"
												aria-pressed={brand === variant.brand}
												onClick={() => setBrands((current) => ({ ...current, [template.id]: variant.brand }))}
												className={cn('rounded-md border px-2 py-0.5 text-xs', brand === variant.brand ? 'border-primary bg-primary text-primary-foreground' : 'border-border hover:bg-muted')}
											>
												{variant.brandDisplayName}
											</button>
										))}
									</div>
								) : null}
								<Button variant="primary" className="w-full" onClick={() => onUse(template, brand)}>
									{text('wizard.useTemplate')}
								</Button>
							</div>
						</li>
					);
				})}
			</ol>
			<div className="text-center">
				<Button variant="ghost" onClick={onStartOver}>
					{text('wizard.startOver')}
				</Button>
			</div>
		</div>
	);
}

export function HelpMeChoose(props: { onUse: (template: StarterTemplate, brand: string | null) => void }) {
	const { onUse } = props;
	const [stepIndex, setStepIndex] = React.useState(0);
	const [answers, setAnswers] = React.useState<WizardAnswers>(NO_ANSWERS);
	const [showResults, setShowResults] = React.useState(false);

	if (showResults) {
		return (
			<Results
				answers={answers}
				onUse={onUse}
				onStartOver={() => {
					setAnswers(NO_ANSWERS);
					setStepIndex(0);
					setShowResults(false);
				}}
			/>
		);
	}

	const step = STEPS[stepIndex] as Step;
	const canProceed = step.field === 'charging' || answers[step.field] !== null;
	const isLast = stepIndex === STEPS.length - 1;
	const isSelected = (option: string): boolean =>
		step.field === 'charging' ? answers.charging.includes(option as ChargingSource) : answers[step.field] === option;
	const choose = (option: string) => {
		if (step.field === 'charging') {
			const source = option as ChargingSource;
			setAnswers((current) => ({
				...current,
				charging: current.charging.includes(source) ? current.charging.filter((item) => item !== source) : [...current.charging, source]
			}));
		} else {
			setAnswers((current) => ({ ...current, [step.field]: option }));
		}
	};

	return (
		<div className="mx-auto flex min-h-0 w-full max-w-xl flex-1 flex-col p-4">
			<p className="text-muted-foreground mb-4 text-center text-xs">
				Step {stepIndex + 1} of {STEPS.length}
			</p>
			<div className="min-h-0 flex-1 space-y-4 overflow-y-auto">
				<div className="text-center">
					<h3 className="font-display text-lg font-semibold">{text(`${step.prefix}.title`)}</h3>
					<p className="text-muted-foreground text-sm">{text(`${step.prefix}.subtitle`)}</p>
				</div>
				<div className="grid gap-3">
					{step.options.map((option) => (
						<Option key={option} label={text(`${step.prefix}.${option}.title`)} detail={text(`${step.prefix}.${option}.description`)} selected={isSelected(option)} onClick={() => choose(option)} />
					))}
				</div>
				{step.field === 'charging' ? <p className="text-muted-foreground text-center text-xs">{text('wizard.charging.unsure')}</p> : null}
			</div>
			<div className="mt-4 flex justify-between gap-2">
				<Button disabled={stepIndex === 0} onClick={() => setStepIndex((current) => current - 1)}>
					Back
				</Button>
				<Button variant="primary" disabled={!canProceed} onClick={() => (isLast ? setShowResults(true) : setStepIndex((current) => current + 1))}>
					{isLast ? text('wizard.showResults') : 'Next'}
				</Button>
			</div>
		</div>
	);
}
